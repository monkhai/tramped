import {ReleaseFlight, blendTime, boost, rank} from './release-flight.js'
import {earlyRelease,poses} from './flight.js'

// Pose timing is a separate Free Play controller. It shares the Release
// trampoline, saved poses and landing rules. See ../studies/decomp/docs/rotation-audit.md.
// Measured in 12_04, 19_02 and 26_02. A free airborne impulse delivers
// 99.86% of the requested angular change, followed by slow per-second drag.
// Apply this once at the joint, never on the 0.8 or 0.2 speed reductions.
const impulseResponse=.9986
const dragPerSecond=.0003

export class TimedFlight extends ReleaseFlight {
  resetShapes(){
    super.resetShapes()
    this.queuedFlip=false
    this.flipped=false
    this.pendingSpin=0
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
  // A late tap can cause an unfinished twist on landing. Extend an active
  // turn all the way to its final tick without a second pose transition.
  get twistDeadline(){return Infinity}
  twistPreparation(shape){
    // A fresh tap can reverse a fold, including a recovery from the last
    // twist. Budget enough time to travel back from the pose on screen.
    // A full knee fold sets the reference joint travel for one blend.
    const goal=poses[shape],from=this.basePose
    let distance=0
    for(const key in goal)distance=Math.max(distance,Math.abs(goal[key]-from[key]))
    const travel=blendTime*Math.min(1,distance/(poses.tuck.knee-poses.straight.knee))
    const remaining=this.activeShape==='twist'?0:blendTime-this.blendElapsed
    return Math.max(remaining,travel)
  }
  requestTwist(){
    const turn=this.turns[0]
    if(!turn)return super.requestTwist()
    turn.halves++
    turn.end+=turn.cruise
    this.twistGoal+=.5
    return true
  }
  poseTwistArms(){
    // Draw the arms in during preparation, keep them wrapped through the
    // last degree, then unwind over one pose transition. A new tap reverses
    // the same continuous motion. A puck has its own authored arm pose.
    const closing=this.turns[0]?.shape==='straight'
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
    const desired=this.impulseShape
    if(desired!==this.nextShape){
      const blending=this.activeShape!==this.nextShape
      // Let go while returning from a turn and open from the pose on
      // screen. Finishing the old fold first would re-tuck with no key
      // held and could apply another unwanted flip impulse.
      const cancelFold=this.activeShape==='twist'&&desired==='open'
      if(!blending||cancelFold||desired==='twist'||(desired!=='open'&&desired!==this.activeShape)){
        // A pike requested 95 ms into layout still has the entire fold
        // ahead. Give a redirect out of that fold the same full blend.
        if(cancelFold||desired==='pike'||this.nextShape==='pike')this.blendElapsed=0
        // A twist can credit time already spent opening (19_02).
        if(desired==='twist'&&desired!==this.activeShape)this.blendElapsed=blendTime-this.turns[0].delay
        this.motionDuration=blendTime-this.blendElapsed
        this.nextShape=desired
        if(desired===this.activeShape)this.blendElapsed=0
      }
    }
    if(this.nextShape===this.activeShape)return
    this.blendElapsed+=dt
    if(this.blendElapsed+1e-9>=blendTime)this.finishShape()
  }
  finishShape(){
    const from=this.activeShape,to=this.nextShape
    this.activeShape=to
    this.blendElapsed=0
    if(to==='open'){
      this.spin*=.2
    }else if(this.flipped){
      if(rank[to]<rank[from]){
        this.spin*=.8
      }else{
        // The arrow can be released on the exact tick a pose finishes.
        // Its impulse has a direction even while the body is stationary.
        const direction=Math.sign(this.pendingSpin||this.spin)
        if(!direction)return
        const remaining=3-this.kicks
        this.pendingSpin+=direction*this.fullSpin*boost[to]*(remaining/3)**2
        if(remaining)this.kicks++
      }
    }
  }
  rotationStep(dt){
    this.spin=(this.spin+this.pendingSpin*impulseResponse)*Math.exp(-dragPerSecond*dt)
    this.pendingSpin=0
    return this.spin
  }
}
