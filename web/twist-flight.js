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
const shapeFraction=.8
const smooth=x=>MathUtils.smoothstep(x,0,1)
const folded=shape=>shape==='pike'||shape==='tuck'

// Both games share the same airborne motion. The apparatus supplies
// the takeoff strength and the contact on either side of the flight.
export class TwistFlight extends TimedFlight {
  resetShapes(){
    super.resetShapes()
    this.flipCost=null
    this.wrapStart=null
    this.wrapGain=1
    this.wrapWeight=1
    this.bedTapTimes=[]
    this.straightLead=0
    this.foldBrake=null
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
  // Set earns the straight impulse, but the arms are still overhead.
  // Starting a wrap used to discard the entire set until the last tick
  // of the blend. Keep the completed share on its original clock.
  pendingExit(){
    if(this.exitSpinReference==null||this.settings.exitCarry===false||!this.flipped||this.kicks)return
    const {activeShape,nextShape,blendElapsed}=this.spinBlend
    if(activeShape!=='open'||nextShape!=='straight')return
    const weight=MathUtils.smoothstep(blendElapsed,this.stepSize,blendTime)
    if(!weight)return
    return {weight,due:this.t+blendTime-blendElapsed,
      impulse:Math.sign(this.exitSpinReference)*this.shapeBoost('straight')*weight}
  }
  planTwist(amount,last){
    const plan=super.planTwist(amount,last)
    const {turn,chain}=plan
    if(!chain){
      turn.curve=this.twistCurve
      if(turn.curve===layoutCurve){
        // Sample before the wrap adds its temporary flip boost. Reopening
        // the arms or releasing F can't buy a faster clock on this bounce.
        // A set slows somersault rotation but shares the layout
        // clock for yaw, including the cost sampled before a wrap.
        const setup=!last&&this.pendingExit()
        if(setup)turn.exitSetup=setup
        const entry=setup?{pendingSpin:this.pendingSpin+setup.impulse}:this
        this.flipCost??=.14*Math.min(1,Math.abs(impulseRate(entry,this.exitSpinReference??this.spin))/layoutRate)**2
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
    const setup=this.turns[0]?.exitSetup
    if(setup&&!this.kicks&&this.t+1e-9>=setup.due){
      this.pendingSpin+=setup.impulse
      this.kicks=1
    }
    const before=this.spinBlend,desired=this.impulseShape
    // A partial Set has the same clock as the existing layout-to-pike
    // lead, including for tuck and for sets started after toe-off.
    const setting=this.exitSpinReference!=null&&this.settings.exitRate==null
    if(!folded(desired)||before.nextShape!==desired)this.straightLead=0
    if(this.flipped&&folded(desired)&&before.activeShape==='open'&&before.nextShape==='straight'&&
        (setting||desired==='pike'&&Math.abs(this.t-dt-before.blendElapsed)<1e-9)){
      // The first sampled tick belongs to toe-off itself.
      this.straightLead=MathUtils.smoothstep(before.blendElapsed,dt,blendTime)
    }
    super.updateShape(dt)
    if(this.straightLead&&this.activeShape===desired){
      // Only the completed part of the straight setup gets a second
      // impulse. Spend the same fraction of the remaining shape budget.
      const {spin,pendingSpin,kicks}=this
      const grip={spin,pendingSpin,kicks}
      super.changeSpin('straight',this.activeShape,grip)
      this.pendingSpin=MathUtils.lerp(pendingSpin,grip.pendingSpin,this.straightLead)
      this.kicks=MathUtils.lerp(kicks,grip.kicks,this.straightLead)
      this.straightLead=0
    }
  }
  changeWrap(from,to){
    const turn=this.turns[0]
    const setup=from==='open'&&turn?.exitSetup
    if(this.flipped&&(from==='straight'||setup)&&to==='twist'&&turn?.shape==='straight'){
      // The uncompleted share follows a direct twist. Together the
      // set and wrap spend exactly one kick, even with linked taps.
      this.wrapWeight=setup?.weight??1
      if(setup)this.pendingSpin+=Math.sign(setup.impulse)*this.shapeBoost('twist')*(1-setup.weight)
      // One short boost per completed wrap, regardless of taps in the queue.
      this.wrapStart=this.t
      return
    }
    if(from==='twist'&&this.wrapStart!==null){
      this.spin/=this.wrapGain
      this.wrapGain=1
      this.wrapStart=null
      // Only the direct-twist share brakes on a return to layout.
      if(to==='straight'){
        this.spin*=MathUtils.lerp(shapeFraction,1,this.wrapWeight)
        return
      }
    }
    super.changeSpin(from,to)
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
        this.foldBrake=this.t
        return
      }
    }
    if(this.flipped&&from==='twist'&&(this.twistShape==='straight'||leavingFold)){
      if(to==='open'){
        if(this.wrapExit==='open')return
        this.wrapExit='open'
        this.foldBrake=null
        return this.changeWrap(from,to)
      }
      if(to==='straight'){
        if(this.wrapStart===null&&this.wrapExit!==null)return
        this.wrapExit??='straight'
        return this.changeWrap(from,to)
      }
    }
    if(from==='straight'&&to==='open'&&this.wrapExit!==null){
      if(this.wrapExit==='open')return
      this.wrapExit='open'
      return super.changeSpin(from,to)
    }
    this.wrapExit=null
    this.foldBrake=null
    if(this.straightLead&&from==='open'&&folded(to)){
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
    // A held twist is still the active shape even after F is released.
    // Only the normal shape blend after the last turn can open the flip.
    if(this.wrapStart!==null){
      const age=this.t-this.wrapStart
      const gain=1+.06*this.wrapWeight*(1-MathUtils.smoothstep(age,.18,.33))
      this.spin*=gain/this.wrapGain
      this.wrapGain=gain
    }
    super.rotationStep(dt)
    // Start the return from a folded shape as the arms unfold. Letting go
    // of F mid-transition must not restart it or skip a speed reduction.
    if(this.foldWrap&&this.wrapExit===null&&!this.turns.length&&
        (!this.heldShape||this.heldShape==='straight')){
      this.foldBrake=this.t
      this.wrapExit='fold'
    }
    if(this.foldBrake!==null){
      // Apply just this step's fraction so drag and direction survive.
      const age=this.t-this.foldBrake
      const scale=t=>MathUtils.lerp(1,shapeFraction,MathUtils.smoothstep(t,0,blendTime))
      this.spin*=scale(age)/scale(age-dt)
      if(age+1e-9>=blendTime)this.foldBrake=null
    }
    return this.spin
  }
}
