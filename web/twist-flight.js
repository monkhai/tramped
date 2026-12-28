import {MathUtils} from 'three'
import {blendTime,releaseDefaults} from './release-flight.js'
import {TimedFlight,impulseRate} from './timed-flight.js'

// Times are in simulation seconds. Each successive full layout twist
// takes 10 ms longer. Pike and tuck exits share a shorter first wrap.
const layoutCurve={freeTurns:0,slowdown:.005}
const foldedCurve={freeTurns:1.5,slowdown:.08}
const layoutRate=552*Math.PI/180
const extraTime=(turns,{freeTurns,slowdown})=>slowdown*Math.max(0,turns-freeTurns)**2
const twistArmTime=.15,twistArmGap=.175
const flipCarry=.0125,brakeTime=.15,shapeFraction=.8
const smooth=x=>MathUtils.smoothstep(x,0,1)
const folded=shape=>shape==='pike'||shape==='tuck'

// Most of the slowdown happens in the first half of the brake.
function easeOpening(t){
  return MathUtils.lerp(MathUtils.smoothstep(t,0,.5),smooth(t),.15)
}

// Both games share the same airborne motion. The apparatus supplies
// the takeoff strength and the contact on either side of the flight.
export class TwistFlight extends TimedFlight {
  resetShapes(){
    super.resetShapes()
    this.flipCost=null
    this.wrapStart=null
    this.wrapGain=1
    this.wrapOpened=false
    this.openTime=0
    this.bedTapTimes=[]
    this.straightLead=0
    this.brake=null
    this.foldWrap=false
    this.wrapExit=null
  }
  get twistCurve(){
    // A fold still opening when the player taps counts as a folded exit.
    const {activeShape,nextShape}=this.spinBlend
    return folded(activeShape)||folded(nextShape)||folded(this.heldShape)?foldedCurve:layoutCurve
  }
  twistTap(last,tap=this.t+this.buffer){
    // Use the actual input times. Two rounded ticks can move the 175 ms
    // boundary by almost 7 ms at the normal game speed.
    return {tap,gap:last?(tap-last.tap)/releaseDefaults.speed:Infinity}
  }
  planTwistArms(turn,last,{tap,gap}){
    turn.tap=tap
    turn.cadenceFold=gap+1e-9<twistArmGap?1:0
    const fold=turn.cadenceFold,start=Math.max(this.t,turn.start)
    // Keep an ongoing reach unless the target changes or release began.
    // Short turns need enough time to get both in and back out.
    turn.armTime=Math.min(twistArmTime,(turn.end-start)/2)
    // A queued turn starts after the previous reach has fully released.
    const from=start>this.t&&this.turns.length&&!last?0:this.armFold
    turn.armReach=last&&last.end-this.t>=last.armTime&&last.armReach.to===fold?
      last.armReach:{start,from,to:fold,duration:turn.armTime}
  }
  armReachAt({start,from,to,duration}){
    return from+(to-from)*smooth((this.t-start)/duration)
  }
  poseTwistArms(){
    const turn=this.turns[0]
    if(!turn){this.armFold=0;return}
    // Ease both ends of the reach and release before the last degree of yaw.
    const {armTime,end,armReach}=turn
    const hold=smooth((end-this.t)/armTime)
    const pull=this.armFold=this.armReachAt(armReach)*hold
    if(!pull)return
    this.wrapArms(pull,0,0)
  }
  planTwist(amount,last){
    const plan=super.planTwist(amount,last)
    const {turn,chain}=plan
    if(!chain){
      turn.curve=this.twistCurve
      if(turn.curve===layoutCurve){
        // Sample before the wrap adds its temporary flip boost. Reopening
        // the arms or releasing F can't buy a faster clock on this bounce.
        this.flipCost??=.14*Math.min(1,Math.abs(impulseRate(this))/layoutRate)**2
        turn.cruise+=this.flipCost/2
        turn.end+=this.flipCost*amount
      }
    }
    // The controller already added the tap at cruise speed.
    turn.end+=extraTime(this.twistGoal+amount,turn.curve)-extraTime(this.twistGoal,turn.curve)
    const queued=this.bedTapTimes[0]
    if(queued!==undefined)this.bedTapTimes=this.bedTapTimes.slice(1)
    const timing=this.twistTap(last,queued===undefined?undefined:queued-this.total)
    this.planTwistArms(turn,chain?last:null,timing)
    return plan
  }
  advanceYaw(){
    super.advanceYaw()
    if(!this.twisting)return
    const {cruise,from,curve}=this.turns[0]
    const {freeTurns,slowdown}=curve
    if(this.twist<=freeTurns)return
    // Invert the same clock used to schedule the end of the turn.
    // Include previous wraps on this flight, excluding pauses between them.
    const period=2*cruise
    const seconds=(this.twist-freeTurns)*period+extraTime(from,curve)
    this.twist=freeTurns+2*seconds/(period+Math.sqrt(period**2+4*slowdown*seconds))
    this.yaw=this.startYaw+2*Math.PI*this.twist
  }
  updateShape(dt){
    const before=this.spinBlend
    if(this.impulseShape!=='pike')this.straightLead=0
    else if(this.flipped&&before.activeShape==='open'&&before.nextShape==='straight'&&
        Math.abs(this.t-dt-before.blendElapsed)<1e-9){
      // The first sampled tick belongs to toe-off itself.
      this.straightLead=MathUtils.smoothstep(before.blendElapsed,dt,blendTime)
    }
    super.updateShape(dt)
    if(this.straightLead&&this.activeShape==='pike'){
      // Only the completed part of the straight setup gets a second
      // impulse. Spend the same fraction of the remaining shape budget.
      const {spin,pendingSpin,kicks}=this
      const folded={spin,pendingSpin,kicks}
      super.changeSpin('straight','pike',folded)
      this.pendingSpin=MathUtils.lerp(pendingSpin,folded.pendingSpin,this.straightLead)
      this.kicks=MathUtils.lerp(kicks,folded.kicks,this.straightLead)
      this.straightLead=0
    }
  }
  changeWrap(from,to){
    if(this.flipped&&from==='straight'&&to==='twist'&&this.turns[0]?.shape==='straight'){
      // One short boost per completed wrap, regardless of taps in the queue.
      this.wrapStart=this.t
      this.wrapOpened=false
      return
    }
    if(from==='twist'&&this.wrapStart!==null){
      this.spin/=this.wrapGain
      this.wrapGain=1
      this.wrapStart=null
      // Returning to layout simply removes the temporary boost.
      if(to==='straight'||(to==='open'&&this.wrapOpened))return
    }
    super.changeSpin(from,to)
  }
  openWrap(){
    if(this.wrapExit==='open')return
    // A return from pike or tuck already spent part of the wrapped
    // speed on the way to layout. Brake each opening only once.
    const keep=(this.wrapExit==='fold'?flipCarry/shapeFraction:flipCarry)/this.wrapGain
    this.brake={start:this.t,duration:brakeTime,keep,opening:true}
    this.wrapExit='open'
  }
  changeSpin(from,to){
    const leavingFold=this.foldWrap
    this.foldWrap=false
    if(this.flipped&&to==='twist'&&this.turns[0]?.curve){
      // Rewrapping from an open position neither buys a kick nor
      // spends more of the flip when the arms open again.
      if(this.wrapExit==='open'&&(from==='open'||from==='straight'))return
      if(from==='pike'||from==='tuck'){
        this.foldWrap=true
        this.brake={start:this.t,duration:blendTime,keep:shapeFraction}
        return
      }
    }
    if(this.flipped&&from==='twist'&&(this.twistShape==='straight'||leavingFold)){
      if(to==='open'){
        this.openWrap()
        this.wrapStart=null
        this.wrapGain=1
        return
      }
      if(to==='straight'){
        if(this.wrapStart===null&&this.wrapExit!==null)return
        this.wrapExit??='straight'
        return this.changeWrap(from,to)
      }
    }
    if(from==='straight'&&to==='open'&&this.wrapExit!==null)return this.openWrap()
    this.wrapExit=null
    this.brake=null
    if(this.straightLead&&from==='open'&&to==='pike'){
      const {spin,pendingSpin,kicks}=this
      const layout={spin,pendingSpin,kicks}
      super.changeSpin(from,'straight',layout)
      super.changeSpin(from,to)
      this.pendingSpin=MathUtils.lerp(this.pendingSpin,layout.pendingSpin,this.straightLead)
      return
    }
    this.changeWrap(from,to)
  }
  rotationStep(dt){
    // Releasing layout starts the normal opening even while yaw continues.
    // Count only uninterrupted opening time, including during preparation.
    this.openTime=this.heldShape?0:this.openTime+dt
    if(this.wrapStart!==null&&!this.wrapOpened){
      const age=this.t-this.wrapStart
      const gain=1+.06*(1-MathUtils.smoothstep(age,.18,.33))
      if(this.openTime+1e-9>=blendTime){
        this.openWrap()
        this.wrapGain=1
        this.wrapOpened=true
      }else{
        this.spin*=gain/this.wrapGain
        this.wrapGain=gain
      }
    }
    super.rotationStep(dt)
    // Start the return from a folded shape as the arms unfold. Letting go
    // of F mid-transition must not restart it or skip a speed reduction.
    if(this.foldWrap&&this.wrapExit===null&&!this.turns.length&&
        (!this.heldShape||this.heldShape==='straight')){
      this.brake={start:this.t,duration:blendTime,keep:shapeFraction}
      this.wrapExit='fold'
    }
    if(this.brake){
      // Apply just this step's fraction so drag and direction survive.
      const {start,duration,keep,opening}=this.brake
      const age=this.t-start
      const scale=t=>MathUtils.lerp(1,keep,opening?easeOpening(t/duration):MathUtils.smoothstep(t,0,duration))
      this.spin*=scale(age)/scale(age-dt)
      if(age+1e-9>=duration)this.brake=null
    }
    return this.spin
  }
}
