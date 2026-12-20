import {ReleaseFlight,releaseDefaults} from './release-flight.js'
import {advanceShape} from './shape-motion.js'
import {fps} from '../../transition/motion.js'

// The trial shares the Release bounce, stats, clock and input timings.
// There is one launch spin. The current pose changes its effective inertia.
export const fastRates=Object.freeze({flip:1.25,twist:1.35,combined:1.20})
const tau=2*Math.PI
const degrees=360/tau
const pikeEntry=.26,pikeExit=.23,tuckExit=.18
// Calibrate the contribution per revolution at the default twist power.
// Faster twists add their contribution over a shorter interval.
const defaultYaw=(390+1010*releaseDefaults.twist)*fastRates.twist/360
const coupling=(fastRates.combined-1)/defaultYaw

export class FastFlight extends ReleaseFlight {
  get fullSpin(){return super.fullSpin*fastRates.flip}
  twistTiming(){
    const {ramp,cruise,reach}=super.twistTiming()
    return {ramp,cruise:cruise/fastRates.twist,reach:reach/fastRates.twist}
  }
  // A change from F to D or S changes how compact the athlete is. It
  // doesn't constitute a second push. Keep the original body-drop exits.
  get impulseShape(){
    if(this.support!=='feet')return this.heldShape||'open'
    return this.heldShape?'straight':'open'
  }
  get layoutCarry(){
    if(this.support==='feet'&&this.heldShape&&!this.kicks&&this.activeShape==='straight'&&
        this.nextShape==='straight')return 1
    return super.layoutCarry
  }
  resetShapes(){
    super.resetShapes()
    this.opening=0
    this.poseGain=1
  }
  takeoffAge(target,dt){
    // Give the rotation time to build even if D arrived after liftoff.
    return target==='pike'&&(this.spin||this.hand)?0:super.takeoffAge(target,dt)
  }
  motionStep(dt){
    const {clip,offset}=this.curve
    const span=(clip.frames-offset)/fps
    if(this.opening&&clip.id?.endsWith('-straight'))return dt*span/this.opening
    if((!this.spin&&!this.hand)||this.support!=='feet')return super.motionStep(dt)
    if(clip.id==='takeoff-tuck'||clip.id==='straight-tuck')return dt*span/.23
    if(clip.id!=='takeoff-pike'&&clip.id!=='straight-pike')return super.motionStep(dt)
    // Avoid an apparent reversal when the legs close faster than the
    // athlete turns. Limit motion along the clip, never the scored angle.
    const step=dt*span/pikeEntry
    const next=advanceShape({...this.curve},step).pose
    const bend=Math.abs(next.hip-this.basePose.hip)
    const limit=Math.max(310,Math.abs(this.spin)*this.poseGain*degrees*.94)*dt
    return bend>limit?step*limit/bend:step
  }
  get openingTime(){
    if(this.support!=='feet'||!this.spin||this.turns.length)return .1
    return this.action==='pike'?pikeExit:this.action==='tuck'?tuckExit:.1
  }
  posture(dt){
    if(this.impulseShape!=='open'||this.activeShape==='open')this.opening=0
    else if(!this.opening)this.opening=this.openingTime
    super.posture(dt)
  }
  finishShape(){
    if(this.opening&&this.blendElapsed+1e-9<this.opening)return
    super.finishShape()
  }
  // Measure the actual configuration about its center of mass. Sample
  // the sagittal plane so turning side-on alone can't change the result.
  // Blend in a fixed inertia to moderate the effect of a very tight fold.
  shapeGain(){
    const p=this.basePose
    if(this.support!=='feet'||!p||(!p.hip&&!p.knee))return 1
    if(p===this.measuredPose)return this.measuredGain
    const relative=this.inertia(p,0)
    this.measuredPose=p
    this.measuredGain=1/(.30+.70*Math.min(1,relative))
    return this.measuredGain
  }
  turnBody(){
    const previous=this.twist
    super.turnBody()
    this.turnDelta=this.twist-previous
  }
  rotationStep(dt){
    const rate=super.rotationStep(dt)
    this.poseGain=rate?this.shapeGain():1
    return rate*this.poseGain*(1+coupling*this.turnDelta/dt)
  }
  projectedSpinTime(seconds){
    let time=seconds
    for(const {start,end,cruise} of this.turns){
      const overlap=Math.max(0,Math.min(this.t+seconds,end)-Math.max(this.t,start))
      time+=coupling*overlap/(2*cruise)
    }
    return time
  }
  get openNow(){
    // Do not flash an early single-flip cue as the pike closes and the
    // second turn comes into reach. Wait for the athlete to settle.
    if(this.curve&&(this.action==='pike'||this.action==='tuck'))return false
    if(this.poseGain===1||this.support!=='feet')return super.openNow
    if(!this.spin||this.phase!=='air'||!this.heldShape||this.approach)return false
    // The prompt can anticipate a key release. It never steers the athlete.
    const left=this.duration-this.t
    const speed=Math.abs(this.spin),progress=this.angle*Math.sign(this.spin)
    const reaction=.14,opening=this.openingTime
    const max=progress+speed*this.poseGain*this.projectedSpinTime(left)*(1-.01*left)
    const goal=Math.max(1,Math.floor((max+.15)/tau))*tau
    const hold=Math.min(reaction,left)
    const end=Math.min(left,reaction+opening)
    const time=this.poseGain*this.projectedSpinTime(hold)+
      (1+this.poseGain)*.5*(this.projectedSpinTime(end)-this.projectedSpinTime(hold))+
      .2*(this.projectedSpinTime(left)-this.projectedSpinTime(end))
    // Keep room to get the hips below the landing limit even if the
    // athlete started the flip a little after takeoff.
    return left<reaction+opening*.78||progress+speed*time>=goal
  }
}
