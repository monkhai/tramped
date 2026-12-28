import {MathUtils} from 'three'
import {blendTime} from './release-flight.js'
import {impulseRate} from './timed-flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'

// Seconds of simulated time. The gentle curve adds 10 ms to each
// successive full twist. The earlier timing chart stays playable for A/B.
const gentle={freeTurns:0,slowdown:.005}
const chart={freeTurns:1.5,slowdown:.08}
const layoutRate=552*Math.PI/180
const extraTime=(turns,{freeTurns,slowdown})=>slowdown*Math.max(0,turns-freeTurns)**2

// Both apparatuses use the same flight rules. The base controller
// supplies takeoff strength and the contact on either side of the flight.
const withTwists=Base=>class extends Base {
  resetShapes(){
    super.resetShapes()
    this.flipCost=null
    this.wrapStart=null
    this.wrapGain=1
    this.wrapOpened=false
    this.openTime=0
    this.bedTapTimes=[]
  }
  get twistCurve(){
    // The controller calls an opening pike a straight twist as well.
    // Keep those exits on their existing timing.
    const {activeShape,nextShape}=this.spinBlend
    return activeShape==='pike'||nextShape==='pike'||this.heldShape==='pike'?chart:gentle
  }
  turnCurve(shape){return shape==='straight'?this.twistCurve:null}
  // Straight twists use tap spacing. Puck uses its own half and quarter poses.
  get usesCadenceTwist(){return false}
  get usesCadenceArms(){return true}
  armTarget(turn){
    return turn.shape==='puck'?Number(!turn.straightArms):turn.cadenceFold
  }
  planArmReach(turn,last){
    // Puck starts the reach during preparation. Keep the tap spacing
    // for a live return to layout without rescheduling the twist.
    const start=turn.shape==='puck'?turn.start-turn.delay:turn.start
    super.planArmReach(turn,last,this.armTarget(turn),Math.max(this.t,start))
  }
  posture(dt){
    const turn=this.turns[0]
    if(turn&&turn.shape!==this.requestedTwistShape){
      // The arm reach below already animates the switch. Blend only
      // the underlying body, so a late release cannot reapply bent arms.
      if(!this.twistPoseChange)this.pose=this.basePose
      this.puckWeight=0
    }
    super.posture(dt)
  }
  poseTwistArms(){
    const turn=this.turns[0]
    if(turn&&turn.armReach.to!==this.armTarget(turn)){
      // Change just the reach. The existing release still eases the
      // hands down if A changes in the last few ticks of the turn.
      const from=this.armReachAt(turn.armReach)
      turn.armReach={start:this.t,from,to:this.armTarget(turn),duration:blendTime}
    }
    super.poseTwistArms()
  }
  get bufferBedTwists(){return true}
  requestTwist(amount){
    // Bed taps all start at toe-off, but their spacing still sets the pose.
    if(this.phase==='bed')this.bedTapTimes=[...this.bedTapTimes,this.total+this.buffer]
    return super.requestTwist(amount)
  }
  planTwist(amount,last){
    const plan=super.planTwist(amount,last)
    const {turn,chain}=plan
    if(!chain){
      turn.curve=this.turnCurve(turn.shape)
      if(turn.curve===gentle){
        // Sample before the wrap adds its temporary flip boost. Reopening
        // the arms or releasing F can't buy a faster clock on this bounce.
        this.flipCost??=.14*Math.min(1,Math.abs(impulseRate(this))/layoutRate)**2
        turn.cruise+=this.flipCost/2
        turn.end+=this.flipCost*amount
      }
    }
    if(turn.curve){
      // The controller already added the tap at cruise speed.
      turn.end+=extraTime(this.twistGoal+amount,turn.curve)-extraTime(this.twistGoal,turn.curve)
    }
    const queued=this.bedTapTimes[0]
    if(queued!==undefined)this.bedTapTimes=this.bedTapTimes.slice(1)
    const timing=this.twistTap(last,queued===undefined?undefined:queued-this.total)
    this.planTwistArms(turn,chain?last:null,timing)
    return plan
  }
  advanceYaw(){
    super.advanceYaw()
    if(!this.twisting||!this.turns[0].curve)return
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
  changeSpin(from,to,state=this){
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
    super.changeSpin(from,to,state)
  }
  openWrap(){
    this.spin/=this.wrapGain
    super.changeSpin('twist','open')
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
    return super.rotationStep(dt)
  }
}

export const TwistTrial=withTwists(PlayableSpring)
export class ChartTwistTrial extends TwistTrial {
  get twistCurve(){return chart}
}

// Let a partially completed straight takeoff earn part of the advantage
// of going straight first. The visible fold still takes a full blend.
const withTakeoff=Base=>class extends Base {
  resetShapes(){
    super.resetShapes()
    this.straightLead=0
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
  changeSpin(from,to){
    if(this.straightLead&&from==='open'&&to==='pike'){
      const {spin,pendingSpin,kicks}=this
      const layout={spin,pendingSpin,kicks}
      super.changeSpin(from,'straight',layout)
      super.changeSpin(from,to)
      this.pendingSpin=MathUtils.lerp(this.pendingSpin,layout.pendingSpin,this.straightLead)
      return
    }
    super.changeSpin(from,to)
  }
}

// A straight twist and its exit share a single open-body speed. Changing
// the timing of the last tap must not repeatedly brake the same opening.
export const defaultFlipCarry=1.25,defaultBrakeMs=150
const shapeFraction=.8

// Most of the slowdown happens in the first half. The tail keeps the
// rate changing smoothly through the rest of the selected brake time.
function easeOpening(t){
  const main=MathUtils.smoothstep(t,0,.5)
  const tail=MathUtils.smoothstep(t,0,1)
  return MathUtils.lerp(main,tail,.15)
}

const withCoast=Base=>class extends Base {
  resetShapes(){
    super.resetShapes()
    this.brake=null
    this.foldWrap=false
    this.wrapExit=null
  }
  turnCurve(shape){
    const {activeShape,nextShape}=this.spinBlend
    // A tuck opens to a straight twist on the same clock as a pike.
    // An explicit puck keeps its own timing, even with F held underneath.
    if(shape==='straight'&&
        (activeShape==='tuck'||nextShape==='tuck'||this.heldShape==='tuck'))return chart
    return super.turnCurve(shape)
  }
  openWrap(){
    if(this.wrapExit==='open')return
    // Sample both sliders once per opening. A return from pike or tuck
    // has already spent part of the wrapped speed on the way to layout.
    const fraction=(this.settings.flipCarry??defaultFlipCarry)/100
    const keep=(this.wrapExit==='fold'?fraction/shapeFraction:fraction)/this.wrapGain
    const duration=(this.settings.brakeMs??defaultBrakeMs)/1000
    if(duration===0){
      // An immediate cut still waits for the opening pose to finish.
      this.brake=null
      this.spin*=keep
    }else this.brake={start:this.t,duration,keep,opening:true}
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
        return super.changeSpin(from,to)
      }
    }
    if(from==='straight'&&to==='open'&&this.wrapExit!==null)return this.openWrap()
    this.wrapExit=null
    this.brake=null
    super.changeSpin(from,to)
  }
  rotationStep(dt){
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

export const TakeoffTrial=withTakeoff(TwistTrial)
export const CoastTrial=withCoast(TakeoffTrial)
export const withTrialFlight=Base=>withCoast(withTakeoff(withTwists(Base)))
