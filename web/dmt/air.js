import {SpringFlight} from '../spring-flight.js'
import {withTrialFlight} from '../twist-trial.js'
import {boost,blendTime,releaseTick} from '../release-flight.js'
import {blendRate,shapeTime,wrapTime,kickRate} from './rotation.js'
import {smooth} from './course.js'

// The original controller also plays archived and practice passes.
export class WorldsFlight extends SpringFlight{
  // Half-outs on Double Mini use the existing release window and timing.
  get usesCadenceTwist(){return false}
  get followsPuckKeyDuringTwist(){return false}
  get requestedTwistShape(){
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
  launchRotation(){
    this.blockCharge=Math.abs(this.armed)
    super.launchRotation()
    this.spin*=this.rates.neutral
  }
  startSpin(request){
    this.blockCharge=Math.abs(request)
    super.startSpin(request*this.rates.neutral)
    // On a late arrow release the 100 ms shape transition can already
    // be complete. Apply its first impulse here, once, at the actual
    // release strength. A pending fold will still apply at completion.
    const {activeShape}=this.spinBlend
    if(activeShape!=='open')this.changeSpin('open',activeShape)
  }
  shapeBoost(to,state){
    const rates=this.rates
    const unit=rates.pike/(1+boost.pike)
    // Scale the layout and subsequent shape changes together so a
    // partial straight lead earns the same advantage on both apparatuses.
    if(state.kicks)return this.blockCharge*unit*super.shapeBoost(to)
    const form=to==='twist'&&this.turns[0]?.shape==='puck'?'puck':to
    const rate=form==='straight'?unit*(1+boost.straight):rates[form]
    return this.blockCharge*this.fullSpin*(rate-rates.neutral)
  }
  twistTap(last,tap=this.t){
    // DMT records whole simulation ticks. Keep arm selection identical
    // in live play and when replaying taps either side of toe-off.
    tap=Math.floor((tap+1e-9)/releaseTick)*releaseTick
    return {tap,gap:last?(tap-last.tap)/this.settings.speed:Infinity}
  }
}
