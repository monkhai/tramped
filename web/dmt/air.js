import {SpringFlight} from '../spring-flight.js'
import {impulseRate} from '../timed-flight.js'
import {boost,blendTime,releaseTick} from '../release-flight.js'
import {smooth} from './course.js'

// The block scales the takeoff impulse and base twist rate once. The
// shared flight controller handles the wrap, recovery and landing brake.
export class MiniFlight extends SpringFlight {
  get bedStrength(){
    // Both the mount and spotter return to the bed. Reserve the stronger
    // block for the dismount. These are tuning factors, not spring constants.
    return this.leg==='Dismount'?.95:.91
  }
  get blockDrive(){return this.blockCharge*this.bedStrength}
  get settingMount(){return this.leg==='Mount'&&!this.twistGoal}
  get layoutSpeed(){
    return impulseRate({spin:0,pendingSpin:this.blockDrive*this.fullSpin*(1+boost.straight)})
  }
  resetShapes(){
    super.resetShapes()
    this.foldReserve=0
    this.spinRamp=null
  }
  twistTiming(shape){
    const timing=super.twistTiming(shape)
    return {...timing,cruise:timing.cruise/this.bedStrength,reach:timing.reach/this.bedStrength}
  }
  planTwist(amount,last){
    if(this.spinRamp?.opening){
      // Extension onto F has already reduced the flip speed. Wrap from
      // that rate instead of charging for a second exit from the fold.
      // The visible hip and arm blends still start at the current pose.
      this.spinRamp=null
      this.spinBlend={...this.spinBlend,activeShape:'straight',nextShape:'straight',blendElapsed:0}
    }
    return super.planTwist(amount,last)
  }
  twistPreparation(shape,goal){
    const delay=super.twistPreparation(shape,goal)
    // A fold or kick-out can finish during the arm reach. It can't pay
    // for the reach. Only a previous wrap can leave the arms in place.
    if(this.activeShape!=='twist'||this.spinBlend.activeShape!=='twist')return blendTime
    return Math.max(delay,this.blendElapsed,this.spinBlend.blendElapsed)
  }
  changeSpin(from,to){
    const layout=this.flipped&&!this.kicks&&from==='open'&&to==='straight'
    super.changeSpin(from,to)
    if(!this.twistGoal&&to==='straight'&&(from==='pike'||from==='tuck')){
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
      return step*blendTime/.30*this.bedStrength
    return step
  }
  updateShape(dt){
    if(this.flipped&&!this.twistGoal){
      const {activeShape:from,nextShape:to}=this.spinBlend
      const form=this.impulseShape
      const opening=form==='straight'&&(from==='pike'||from==='tuck')
      const setting=!this.kicks&&(form==='straight'||form==='pike')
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
    if(this.spinRamp){
      // Run the shared controller on its own rate, including any
      // braking or interruption on the tick a shape completes.
      this.previousSpin=this.spin
      this.spin=this.momentum
    }
    super.updateShape(dt)
  }
  rotationStep(dt){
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
    if(state.kicks)return this.blockDrive*super.shapeBoost(to)
    const rate=to==='straight'?unit*(1+boost.straight):rates[to]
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
