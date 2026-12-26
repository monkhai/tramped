import {ReleaseFlight, blendTime, boost, rank} from './release-flight.js'
import {earlyRelease,poses} from './flight.js'

// Pose timing is a separate Free Play controller. It shares the Release
// trampoline, saved poses and landing rules. See ../studies/decomp/docs/rotation-audit.md.
// Measured in 12_04, 19_02 and 26_02. A free airborne impulse delivers
// 99.86% of the requested angular change, followed by slow per-second drag.
// Apply this once at the joint, never on the 0.8 or 0.2 speed reductions.
const impulseResponse=.9986
const dragPerSecond=.0003

export function impulseRate({spin,pendingSpin}){
  return spin+pendingSpin*impulseResponse
}

function advanceBlend(state,desired,turn,dt,fullPikeMotion){
  const {activeShape:from,nextShape:to}=state
  if(desired!==to){
    // Letting go on the way out of a turn must not re-tuck the athlete
    // or spend another impulse on a shape the player no longer holds.
    const cancelFold=from==='twist'&&desired==='open'
    if(from===to||cancelFold||desired==='twist'||(desired!=='open'&&desired!==from)){
      if(cancelFold||(fullPikeMotion&&(desired==='pike'||to==='pike')))state.blendElapsed=0
      // A twist can credit time already spent opening (19_02).
      if(desired==='twist'&&desired!==from)state.blendElapsed=blendTime-turn.delay
      state.motionDuration=blendTime-state.blendElapsed
      state.nextShape=desired
      if(desired===from)state.blendElapsed=0
    }
  }
  if(state.nextShape===from)return
  state.blendElapsed+=dt
  if(state.blendElapsed+1e-9>=blendTime){
    state.activeShape=state.nextShape
    state.blendElapsed=0
  }
}

export class TimedFlight extends ReleaseFlight {
  resetShapes(){
    super.resetShapes()
    this.queuedFlip=false
    this.flipped=false
    this.pendingSpin=0
    this.spinBlend={activeShape:'open',nextShape:'open',blendElapsed:0,motionDuration:blendTime}
    this.motionDuration=blendTime
    this.armFold=0
    this.armLead=0
  }
  get layoutCarry(){return 0}
  advanceCharge(dt){
    // The first sampled tick arms the arrow. Count subsequent held ticks.
    if(this.total-this.chargeStarted>dt+1e-9)super.advanceCharge(dt)
  }
  commitFlip(request){
    if(!request||this.flipped||this.queuedFlip||this.phase==='miss')return
    if(this.phase==='bed'){
      this.armed=request
      this.queuedFlip=true
    }else if(this.stage==='rise'){
      this.startSpin(request)
    }else this.notice=this.stage==='fall'?earlyRelease:'Jump before releasing'
  }
  launchRotation(){
    this.flipped=this.queuedFlip
    this.queuedFlip=false
    super.launchRotation()
    this.spin*=impulseResponse
  }
  startSpin(request){
    this.flipped=true
    this.pendingSpin=request*this.fullSpin
  }
  // A twist that starts late can be unfinished on landing. Extend an active
  // turn with the same arm position all the way to its final tick.
  get twistDeadline(){return Infinity}
  get extendThroughBraking(){return true}
  get twistArmRecovery(){return Math.max(super.twistArmRecovery,blendTime*this.armFold)}
  twistPreparation(shape,goal=poses[shape]){
    // A fresh tap can reverse a fold, including a recovery from the last
    // twist. Budget enough time to travel back from the pose on screen.
    // A full knee fold sets the reference joint travel for one blend.
    const from=this.basePose
    let distance=0
    for(const key in goal)distance=Math.max(distance,Math.abs(goal[key]-from[key]))
    const travel=blendTime*Math.min(1,distance/(poses.tuck.knee-poses.straight.knee))
    const remaining=this.activeShape==='twist'?0:blendTime-this.blendElapsed
    return Math.max(remaining,travel)
  }
  canLinkTwist(turn){return this.extendThroughBraking||super.canLinkTwist(turn)}
  poseTwistArms(){
    // Draw the arms in during preparation, keep them wrapped through the
    // last degree, then unwind over one pose transition. A new tap reverses
    // the same continuous motion. A puck has its own authored arm pose.
    const turn=this.turns[0]
    const closing=turn?.shape==='straight'&&!turn.straightArms
    const delta=this.stepSize/(closing?.12:blendTime)
    this.armFold=closing?Math.min(1,this.armFold+delta):Math.max(0,this.armFold-delta)
    const pull=this.armFold**2*(3-2*this.armFold)
    const target=(closing?4:-4)*pull*(1-pull)
    this.armLead+=Math.max(-.16,Math.min(.16,target-this.armLead))
    this.wrapArms(pull,this.armLead)
  }
  get motionShape(){
    // A short tap still finishes its shape before the automatic opening.
    return this.nextShape==='open'||this.nextShape==='twist'?undefined:this.nextShape
  }
  motionStep(dt){return super.motionStep(dt)*blendTime/this.motionDuration}
  updateShape(dt){
    const desired=this.impulseShape,turn=this.turns[0],spin=this.spinBlend
    // Keep the original impulse and braking times, even if a short tap
    // ends before the visible fold. Leave saved input checkpoints intact.
    if(spin.activeShape!==desired||spin.nextShape!==desired){
      const next={...spin}
      advanceBlend(next,desired,turn,dt,false)
      this.spinBlend=next
      if(spin.activeShape!==next.activeShape)this.changeSpin(spin.activeShape,next.activeShape)
    }
    // The pose and collision shape always get the full pike movement.
    advanceBlend(this,desired,turn,dt,true)
  }
  shapeBoost(to){return this.fullSpin*boost[to]}
  changeSpin(from,to,state=this){
    if(to==='open'){
      state.spin*=.2
    }else if(this.flipped){
      if(rank[to]<rank[from]){
        state.spin*=.8
      }else{
        // The arrow can be released on the exact tick a pose finishes.
        // Its impulse has a direction even while the body is stationary.
        const direction=Math.sign(state.pendingSpin||state.spin)
        if(!direction)return
        const remaining=3-state.kicks
        state.pendingSpin+=direction*this.shapeBoost(to,state)*(remaining/3)**2
        if(remaining)state.kicks=Math.min(3,state.kicks+1)
      }
    }
  }
  rotationStep(dt){
    this.spin=impulseRate(this)*Math.exp(-dragPerSecond*dt)
    this.pendingSpin=0
    return this.spin
  }
}
