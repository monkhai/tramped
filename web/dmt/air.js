import {SpringFlight} from '../spring-flight.js'
import {withTrialFlight} from '../twist-trial.js'
import {impulseRate} from '../timed-flight.js'
import {boost,blendTime,releaseTick} from '../release-flight.js'
import {blendRate,shapeTime,openingTime,wrapTime,kickRate} from './rotation.js'
import {smooth} from './course.js'
import {flightLoad,projectSpin,trialCurve} from './flight-load.js'

// The original controller also plays archived and practice passes.
export class WorldsFlight extends SpringFlight{
  // Half-outs on Double Mini use the existing release window and timing.
  get usesCadenceTwist(){return false}
  get followsPuckKeyDuringTwist(){return false}
  get requestedTwistShape(){
    if(!this.legacyPuck)return 'straight'
    const held=this.heldShape
    return (held?held==='tuck':this.action==='puck'||(this.action==='tuck'&&!this.curve))?'puck':'straight'
  }
  // Once a turn is braking, link a new ramp instead of rewriting the
  // previous half turn at cruise speed. Preserve both taps on the bed.
  get extendThroughBraking(){return !this.worlds}
  twistTiming(){
    const timing=super.twistTiming()
    if(!this.worlds)return timing
    const cruise=timing.cruise*1.5
    return {cruise,ramp:cruise*.26,reach:cruise*.26}
  }
  twistPreparation(shape){
    if(!this.worlds)return super.twistPreparation(shape)
    // Opening the pike just before tapping Up already did some of the
    // preparation. Keep the hip travel and the twist on one clock.
    if(this.lineRate&&this.activeShape==='pike'&&this.nextShape==='open')
      return Math.max(releaseTick,wrapTime*(1-this.blendElapsed/blendTime))
    // One tick after a completed half, the athlete is still wrapped.
    // Only pay for the part of the recovery that has actually happened.
    if(this.activeShape==='twist'&&this.twistShape===shape){
      const travel=super.twistPreparation(shape)/blendTime
      const arms=shape==='straight'?1-this.armFold:0
      return Math.max(releaseTick,wrapTime*Math.max(travel,arms))
    }
    return wrapTime
  }
  shapeStep(dt){
    if(!this.worlds||this.turns.length)return dt
    // A short tap still finishes its fold before it opens. Letting go
    // mid-fold must not accelerate the remaining joint travel.
    const folding=this.activeShape!==this.nextShape&&this.activeShape!=='twist'
    const form=folding&&!this.heldShape?this.nextShape:this.impulseShape
    return dt*blendTime/shapeTime(form)
  }
  motionStep(dt){return super.motionStep(this.shapeStep(dt))}
  // Double Mini changes the rate of a single impulse instead of adding kicks.
  changeSpin(){}
  updateShape(dt){
    const desired=this.impulseShape
    if(desired!=='open'&&desired!=='twist')this.lineRate=0
    else if(this.activeShape===this.nextShape&&!this.lineRate){
      const line=kickRate(this)
      if(line){
        // Build the kick by holding the fold. A brief tap still opens
        // at the ordinary rate, even with a fully charged takeoff.
        const held=this.activeShape==='pike'?this.pikeTime:this.tuckTime
        if(held>.1)this.lineRate=this.rates.open+(line-this.rates.open)*smooth((held-.1)/.3)
      }
    }
    super.updateShape(this.shapeStep(dt))
    // An interrupted pike still gets its full joint path. In Worlds its
    // speed follows that path too. Keep the original timing for practice.
    const spin=this.worlds?this:this.spinBlend
    let form=spin.nextShape
    // An empty shape tap before the arrow release cannot brake a flip
    // that hasn't started. Neutral still gives the basic single.
    if(form==='open'&&(!this.flipped||this.spinForm==='neutral'))form='neutral'
    const turn=this.turns[0]
    if(form==='twist'&&turn?.shape==='puck')form='puck'
    if(form!==this.spinForm){
      this.gainFrom=this.gain
      this.spinForm=form
    }
    // A fresh tap can interrupt the recovery from a previous turn before
    // the shape name changes. Track the visible arm/hip preparation too.
    let u=1
    if(this.preparing)u=smooth(1+(this.t-turn.start)/turn.delay)
    else if(spin.activeShape!==spin.nextShape)u=smooth(1-(blendTime-spin.blendElapsed)/spin.motionDuration)
    const rate=this.lineRate||this.rates[form]
    this.gain=blendRate(this.gainFrom,rate,u,this.rates.inertiaBlend)
  }
  wrapArms(pull,lead){
    // The last few degrees of arm recovery overlap the reach for the
    // next bed. Keep that reach in the pose without baking it into the clip.
    super.wrapArms(pull,lead,18,this.worlds?this.pose:this.basePose)
  }
  rotationStep(dt){
    this.spin=this.momentum
    this.momentum=super.rotationStep(dt)
    // The legs are already straight on a kick-out. The final arm reach
    // only sheds part of the remaining speed before the feet meet support.
    if(this.lineRate)return this.momentum*(this.gain+(this.rates.open-this.gain)*this.prepared*this.rates.brake)
    return this.momentum*this.gain
  }
}

// Worlds supplies the signed impulse on each bed. The same charge and
// release window still decide how much the athlete can get out of a fold.
export class TrialFlight extends withTrialFlight(SpringFlight){
  get trial(){return true}
  get smoothSet(){return this.settings.rotationVersion>=4}
  // Versions 5–9 projected the requested spin onto a second, per-frame
  // limit. Keep that model for replays only. New passes scale the block
  // once and let Trampoline handle the entire wrap, recovery and brake.
  get usesFlightLoad(){return this.settings.rotationVersion>=5&&this.settings.rotationVersion<=9}
  get scaledBlock(){return this.settings.rotationVersion>=10}
  get bedStrength(){
    // Both the mount and spotter return to the bed. Reserve the stronger
    // block for the dismount. These are tuning factors, not spring constants.
    if(!this.scaledBlock)return 1
    return this.leg==='Dismount'?.95:.91
  }
  get blockDrive(){return this.blockCharge*this.bedStrength}
  get settingMount(){return this.smoothSet&&this.leg==='Mount'&&!this.twistGoal}
  get layoutSpeed(){
    return impulseRate({spin:0,pendingSpin:this.blockDrive*this.fullSpin*(1+boost.straight)})
  }
  resetShapes(){
    super.resetShapes()
    this.foldReserve=0
    this.spinRamp=null
    this.kickOut=null
    this.flightLoad=null
    this.driveSpin=null
    this.tiltLoad=0
    this.peakFoldSpeed=0
  }
  turnCurve(shape){
    if(!this.flightLoad||shape==='puck')return super.turnCurve(shape)
    return trialCurve
  }
  twistTiming(shape){
    const timing=super.twistTiming(shape)
    if(this.scaledBlock){
      // Trampoline still adds the flip-dependent cost at the first wrap.
      return {...timing,cruise:timing.cruise/this.bedStrength,reach:timing.reach/this.bedStrength}
    }
    if(!this.flightLoad)return timing
    const cruise=timing.cruise*(1+this.flightLoad.pace*this.blockCharge)
    return {...timing,cruise}
  }
  twistPreparation(shape,goal){
    const delay=super.twistPreparation(shape,goal)
    if(this.settings.rotationVersion<9||shape!=='straight')return delay
    // A fold or kick-out can finish during the arm reach. It can't pay
    // for the reach. Only a previous wrap can leave the arms in place.
    if(this.activeShape!=='twist'||this.spinBlend.activeShape!=='twist')return blendTime
    return Math.max(delay,this.blendElapsed,this.spinBlend.blendElapsed)
  }
  openWrap(){
    if(this.flightLoad&&this.wrapExit!=='open'){
      // Brake from the actual somersault speed. The projection already
      // includes the fold and wrap factors used by the shared brake.
      this.spin=this.priorSpin
      this.wrapExit=null
      this.wrapGain=1
    }
    super.openWrap()
    this.kickOut=null
  }
  changeSpin(from,to){
    // The kick-out has already paid for extending the hips. Keep the
    // same arm recovery as a wrap that started while still folded.
    if(this.kickOut&&from==='straight'&&to==='twist'&&this.turns[0]?.shape==='straight'){
      this.foldWrap=true
      return
    }
    if(to==='open'||from==='twist')this.kickOut=null
    const layout=this.smoothSet&&this.flipped&&!this.kicks&&from==='open'&&to==='straight'
    super.changeSpin(from,to)
    if(this.smoothSet&&!this.twistGoal&&to==='straight'&&(from==='pike'||from==='tuck')){
      // A short fold must not carry its higher rate into a held layout.
      this.spin=Math.sign(this.spin)*Math.min(this.layoutSpeed,Math.abs(this.spin))
    }
    // The extra loaded-bed impulse belongs to a fold after a straight
    // set. Holding layout or going straight into a wrap cannot spend it.
    if(layout){
      const unit=this.rates.pike/(1+boost.pike)
      this.foldReserve=Math.sign(this.pendingSpin)*this.blockDrive*this.fullSpin*
        (1+boost.straight)*Math.max(0,unit-1)
      this.pendingSpin-=this.foldReserve
    }else if(this.foldReserve){
      if(from==='straight'&&(to==='pike'||to==='tuck'))this.pendingSpin+=this.foldReserve
      this.foldReserve=0
    }
  }
  motionStep(dt){
    const step=super.motionStep(dt)
    // The incline's longer hip motion lets the flip advance with the
    // fold. At 100 ms the legs sweep backwards on an early pike.
    if(this.settingMount&&this.action==='pike')
      return step*blendTime/shapeTime('pike')*this.bedStrength
    return step
  }
  trackKickOut(dt){
    const from=this.spinBlend.activeShape,form=this.impulseShape
    const line=form==='straight'||(form==='twist'&&this.turns[0]?.shape==='straight')
    // One extension can carry into one straight wrap. Refolding or
    // choosing puck ends it. Sample the speed before restoring driveSpin.
    if(!line&&form!=='open')this.kickOut=null
    if(line&&!this.kickOut&&(from==='tuck'||from==='pike')){
      this.kickOut={start:this.t-dt,rate:Math.abs(this.spin),duration:shapeTime(from)}
    }
  }
  updateShape(dt){
    if(this.flightLoad){
      // Keep the shared controller's requested rate separate. Feeding
      // projected speed back into it would pay for the same twist twice.
      this.priorTwist=this.twist
      this.priorSpin=this.spin
      if(this.settings.rotationVersion>=9&&this.flipped)this.trackKickOut(dt)
      if(this.driveSpin!==null)this.spin=this.driveSpin
    }
    if(this.smoothSet&&this.flipped&&!this.twistGoal){
      const {activeShape:from,nextShape:to}=this.spinBlend
      const form=this.impulseShape
      const opening=form==='straight'&&(from==='pike'||from==='tuck')
      const setting=!this.kicks&&(form==='straight'||form==='pike'||(this.flightLoad&&form==='tuck'))
      const mount=this.leg==='Mount'&&(setting||this.foldReserve&&form==='pike')
      if(form!==to&&(mount||opening)){
        // Centre the rise on the original 100 ms impulse. A lead in
        // layout has done part of the work before the pike begins.
        const lead=from==='straight'?1:to==='straight'?smooth(this.blendElapsed/blendTime):0
        const duration=opening?blendTime:2*blendTime-releaseTick-.8*blendTime*lead
        if(!this.spinRamp)this.momentum=this.spin
        this.spinRamp={start:this.t-dt,duration,opening}
      }
    }
    // A twist can interrupt the extension onto F. Start it at the
    // current rate instead of restoring the momentum of the closed fold.
    if(this.scaledBlock&&this.spinRamp?.opening&&this.turns.length)this.spinRamp=null
    if(this.spinRamp){
      // Run the shared controller on its own rate, including any
      // braking or interruption on the tick a shape completes.
      this.previousSpin=this.spin
      this.spin=this.momentum
    }
    super.updateShape(dt)
  }
  rotationStep(dt){
    const requested=this.requestedSpin(dt)
    if(!this.flightLoad)return requested
    this.driveSpin=requested
    return projectSpin(this,requested,dt)
  }
  requestedSpin(dt){
    if(this.kickOut&&this.foldWrap&&this.wrapExit==='fold'&&this.spinBlend.nextShape==='open'){
      // Overlap up to 75 ms of the arm recovery with braking only
      // during the final reach, within about 32° of feet down.
      const near=smooth((.215-(this.duration-this.t))/openingTime)
      const feet=smooth((Math.cos(this.angle)-.85)/.15)
      if(this.spinBlend.blendElapsed>=blendTime*(1-.75*near*feet))this.openWrap()
    }
    const rate=super.rotationStep(dt)
    if(!this.spinRamp)return rate
    this.momentum=rate
    const {start,duration,opening}=this.spinRamp,elapsed=this.t-start
    if(elapsed+1e-9>=duration){
      this.spinRamp=null
      return rate
    }
    // Approach the requested rate until the impulse lands, then finish
    // at the exact speed earned by the player's set and charge.
    let goal=rate
    if(opening)goal=Math.sign(rate)*Math.min(this.layoutSpeed,Math.abs(rate)*.8)
    else if(!this.kicks||this.straightLead||this.foldReserve&&this.nextShape==='pike'){
      const gain=this.nextShape==='straight'?1+boost.straight:this.rates[this.nextShape]
      const request=Math.sign(rate)*this.blockDrive*this.fullSpin*gain
      goal=impulseRate({spin:0,pendingSpin:request})
    }
    // Apply only this tick's share of the remaining change. The target
    // can move when D interrupts F, without restarting at neutral.
    const before=smooth((elapsed-dt)/duration)
    const fraction=(smooth(elapsed/duration)-before)/(1-before)
    return this.previousSpin+(goal-this.previousSpin)*fraction
  }
  launchRotation(){
    this.blockCharge=Math.abs(this.armed)
    super.launchRotation()
    this.spin*=this.rates.neutral
    if(this.usesFlightLoad)this.flightLoad=flightLoad(this)
  }
  startSpin(request){
    this.blockCharge=Math.abs(request)
    super.startSpin(request*this.rates.neutral)
    // On a late arrow release the 100 ms shape transition can already
    // be complete. Apply its first impulse here, once, at the actual
    // release strength. A pending fold will still apply at completion.
    const {activeShape,nextShape,blendElapsed}=this.spinBlend
    if(activeShape!=='open')this.changeSpin('open',activeShape)
    if(this.settingMount&&(nextShape==='pike'||nextShape==='straight')){
      // The shape may have started before the arrow was released.
      // Begin at release and keep at least one blend to pick up speed.
      const left=activeShape===nextShape?0:blendTime-blendElapsed
      this.momentum=this.spin
      this.spinRamp={start:this.t,duration:Math.max(blendTime,2*left-releaseTick)}
    }
  }
  shapeBoost(to,state){
    const rates=this.rates
    const unit=rates.pike/(1+boost.pike)
    // Reserve the loaded bed's leverage for the initial set. Later
    // changes use Trampoline's diminishing impulses at the same strength.
    if(state.kicks){
      const drive=this.scaledBlock?this.blockDrive:this.blockCharge*unit
      return drive*super.shapeBoost(to)
    }
    const form=to==='twist'&&this.turns[0]?.shape==='puck'?'puck':to
    const rate=form==='straight'?unit*(1+boost.straight):rates[form]
    // The block already supplied the neutral turn before the first fold.
    return this.blockCharge*this.fullSpin*(rate*this.bedStrength-rates.neutral)
  }
  twistTap(last,tap=this.t){
    // DMT records whole simulation ticks. Keep arm selection identical
    // in live play and when replaying taps either side of toe-off.
    tap=Math.floor((tap+1e-9)/releaseTick)*releaseTick
    return {tap,gap:last?(tap-last.tap)/this.settings.speed:Infinity}
  }
}
