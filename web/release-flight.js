// Tramped's release controls. See release-study.md for the input recordings,
// fit limits and why the bed is modelled separately from the flip impulses.
import {Flight, defaults, earlyRelease, signed} from './flight.js'
import {fps} from '../transition/motion.js'

// The stats in the recorded straight-back exercise. These are fractions of
// the athlete's training range, distinct from Hold assist's multipliers.
export const releaseDefaults=Object.freeze({...defaults,speed:.732026,strictness:.10,jump:.30,flip:.30,twist:.20})
export const releaseTick=1/200
export const blendTime=.1
const toRadians=Math.PI/180
export const rank=Object.freeze({open:0,straight:1,twist:2,pike:3,puck:4,tuck:4})
export const boost=Object.freeze({straight:.90,twist:.50,pike:1.22,puck:1.50,tuck:1.50})
const stat=x=>Math.max(.1,Math.min(1,x))
const arrow=k=>k==='ArrowLeft'||k==='ArrowRight'
const mix=(a,b,w)=>a+(b-a)*w
const progress=t=>t*t*(3-2*t)
function carryWeight(age){
  return age>=blendTime-1e-9?0:1-progress(age/blendTime)
}

// Fits to feet-first contacts. The two regression planes meet gradually at
// the high end of the power slider. Never load a trace in the game bundle.
export function bounceCycle(incoming,powered,jump){
  const root=Math.sqrt(incoming),p=stat(jump)
  if(!powered)return {
    peak:Math.max(0,.82776*incoming-.32423),
    duration:Math.max(.30,.61315-.14265*root),
    bottom:.47435+.29702*root
  }
  const high=Math.max(0,(p-.8)*5)
  return {
    peak:mix(.32325+.77159*incoming+.62411*p,.9504+.76157*incoming,high),
    duration:mix(.51627-.06604*root-.05336*p,.44889-.05307*root,high),
    bottom:mix(.62263+.27489*root+.01004*p,.66051+.25147*root,high)
  }
}

export class ReleaseFlight extends Flight {
  constructor(settings={},meter,clips){
    super({...releaseDefaults,...settings},meter,clips)
  }
  reset(){
    super.reset()
    this.focusScale=1
    this.resetShapes()
  }
  resetShapes(){
    this.activeShape=this.nextShape='open'
    this.blendElapsed=this.kicks=0
    this.layoutAt=null
    this.twistAt=null
    this.interrupted=null
    this.unspent=0
  }
  get releaseTiming(){return true}
  get gravity(){return 9.8}
  get stepSize(){return releaseTick}
  get timeScale(){return this.settings.speed*(this.settings.focus?this.focusScale:1)}
  get fullSpin(){return .35*(6.8+7.7*stat(this.settings.flip))}
  get heldShape(){
    if(this.legacyPuck&&this.keys.has('KeyA'))return 'puck'
    if(this.keys.has('KeyS'))return 'tuck'
    if(this.keys.has('KeyD'))return 'pike'
    if(this.keys.has('KeyF'))return 'straight'
  }
  get stage(){
    if(this.phase==='bed')return this.t<this.duration*.51?'compression':'rebound'
    if(this.phase==='air')return this.v>0?'rise':'fall'
    return this.phase
  }
  press(key,twist){
    if(!arrow(key))return super.press(key,twist)
    if(this.keys.has(key)||this.phase==='miss')return
    this.keys.add(key)
    this.readArrows()
  }
  release(key){
    if(!arrow(key))return super.release(key)
    if(this.keys.delete(key))this.readArrows()
  }
  // A neutral direction (neither or both arrows) commits the previous
  // direction. If one finger stays down it starts a fresh charge.
  readArrows(){
    const next=Number(this.keys.has('ArrowLeft'))-Number(this.keys.has('ArrowRight'))
    if(next===this.hand)return
    const request=this.hand*this.charge
    this.hand=next
    this.charge=0
    if(next){this.notice='';this.chargeStarted=this.total;return}
    this.commitFlip(request)
  }
  commitFlip(request){
    if(!request||this.phase==='miss')return
    if(this.phase==='bed')this.armed=request
    else if(this.stage==='rise'&&!this.spin)this.startSpin(request)
    else if(this.stage==='fall')this.notice=earlyRelease
    else if(this.phase==='ready')this.notice='Jump before releasing'
  }
  // A layout and a release can straddle the same 5 ms boundary. Carry
  // the unused first layout impulse for one blend, fading to zero. This
  // is Tramped input tuning, independent of the target landing angle.
  get layoutCarry(){
    if(this.layoutAt===null||this.kicks||this.impulseShape!=='straight'||
       this.activeShape!=='straight'||this.nextShape!=='straight')return 0
    return carryWeight(this.t-this.layoutAt)
  }
  startSpin(request){
    this.spin=request*this.fullSpin
    const carry=this.layoutCarry
    if(carry)this.addKick('straight',carry)
    // A twist completed just before the arrow release has not yet spent
    // its entry impulse. Only a real flip can collect it, once.
    if(!this.kicks&&this.twistAt!==null&&this.turns.length){
      const weight=carryWeight(this.t-this.twistAt)
      if(weight){
        this.addKick('twist',weight)
        this.unspent=1-weight
      }
    }
  }
  contact(starting=false){
    super.contact(starting)
    // A stationary start includes the energy of a short initial drop.
    // Later bounces enter with the actual previous peak.
    const height=starting?.482:this.incoming
    Object.assign(this,bounceCycle(height,this.powered,this.settings.jump))
    this.setRebound(this.peak)
    this.prepareDrop()
    this.resetShapes()
  }
  power(){
    if(this.powered||this.queuedJump)return
    super.power()
    if(!this.powered)return
    // A late Space press can add energy without jumping to a different
    // contact position halfway through a displayed bed stroke.
    this.setRebound(bounceCycle(this.incoming,true,this.settings.jump).peak,this.stage!=='compression')
  }
  launchRotation(){this.spin=this.armed*this.fullSpin}
  // Settle part of the error during compression. Carry the rest through
  // takeoff as orientation, without counting it as a new flip.
  get reboundLean(){return this.lean*.85}
  travel(center){
    // Positive Z tips the head left. The lean pushes in that direction,
    // while the slope of an off-center bed redirects the outgoing velocity.
    if(this.support!=='feet')return 0
    const a=this.settings.strictness
    return -this.lean/toRadians*(.001+.229*a)-center*(1-a)*.68/this.duration
  }
  twistPreparation(){return blendTime}
  // Release plays the whole opening in one blend. The tick finishing
  // the twist still displays puck, so reserve that tick as well.
  get puckRecovery(){return blendTime+this.stepSize}
  twistTiming(){
    const cruise=180/(390+1010*stat(this.settings.twist))
    return {ramp:0,cruise,reach:cruise*.28}
  }
  motionStep(dt){
    // Keep the authored joint paths but play them on the same clock as the
    // physics shape. Skipping an already spent overhead reach saves no kick.
    const {clip,offset}=this.curve
    return dt*(clip.frames-offset)/fps/blendTime
  }
  get impulseShape(){return this.turns.length?'twist':this.heldShape||'open'}
  posture(dt){
    this.updateShape(dt)
    super.posture(dt)
  }
  updateShape(dt){
    // The controller distinguishes a held layout from neutral, even though
    // both use the saved straight silhouette at full extension.
    const desired=this.impulseShape
    // The first shape and the turn have separate 100 ms preparations.
    // Keep the work done on a held shape, but never borrow its elapsed
    // time to start the twist early. Linked taps already target 'twist'.
    if(desired==='twist'&&this.activeShape==='open'&&!this.kicks&&
       this.nextShape!=='open'&&this.nextShape!=='twist'){
      if(this.heldShape===this.nextShape){
        this.interrupted={shape:this.nextShape,due:blendTime-this.blendElapsed,
          weight:progress(this.blendElapsed/blendTime)}
      }
      this.blendElapsed=0
    }
    if(desired!=='open'||this.activeShape===this.nextShape)this.nextShape=desired
    if(this.activeShape!==this.nextShape){
      this.blendElapsed+=dt
      const pending=this.interrupted
      if(pending&&!this.kicks&&this.blendElapsed+1e-9>=pending.due){
        if(this.spin){
          this.activeShape=pending.shape
          this.addKick(pending.shape,pending.weight)
        }else this.interrupted=null
      }
      if(this.blendElapsed+1e-9>=blendTime)this.finishShape()
    }else this.blendElapsed=0
  }
  finishShape(){
    const from=this.activeShape,to=this.nextShape
    const pending=this.interrupted
    this.interrupted=null
    this.activeShape=to
    this.blendElapsed=0
    this.layoutAt=!this.spin&&from==='open'&&to==='straight'?this.t:null
    this.twistAt=!this.spin&&from==='open'&&to==='twist'?this.t:null
    if(!this.spin)return
    const before=this.spin
    if(to==='open')this.spin*=.20
    else if(rank[from]>rank[to])this.spin*=.80
    else if(this.kicks<3)this.addKick(to,1)
    if(pending){
      // Blend direct twist entry into the normal held-shape transition.
      // A single tick of F/S/D should not buy the whole first impulse.
      const direct=before+Math.sign(before)*this.fullSpin*boost.twist
      this.spin=mix(direct,this.spin,pending.weight)
      if(from==='straight')this.unspent=1-pending.weight
    }
  }
  addKick(shape,weight){
    // Fading a twist entry to almost zero must not cost an entire boost
    // on return to a tuck or pike. Keep the three-transition limit.
    const strength=((3-this.kicks+this.unspent)/3)**2
    this.spin+=Math.sign(this.spin)*this.fullSpin*boost[shape]*strength*weight
    this.kicks++
  }
  rotationStep(dt){
    this.spin*=.9999**(dt/releaseTick)
    return this.spin
  }
  projectedSpinTime(seconds){return seconds}
  // Spring flights can keep whole revolutions across a landing. Discard
  // those revolutions for the cue while preserving the real takeoff lean.
  get openingProgress(){
    const tau=2*Math.PI
    return (this.angle-Math.round(this.startAngle/tau)*tau)*Math.sign(this.spin)
  }
  get openNow(){
    if(!this.spin||this.phase!=='air'||!this.heldShape||this.impulseShape==='twist'||this.approach)return false
    // Visual cue only. Project through the opening blend, with a short
    // allowance for reaction time. Never steer or snap the actual angle.
    const remaining=this.duration-this.t
    const beforeBrake=this.projectedSpinTime(Math.min(remaining,blendTime+.085))
    const time=this.projectedSpinTime(remaining)
    const progress=this.openingProgress
    const projected=progress+Math.abs(this.spin)*(beforeBrake+.2*(time-beforeBrake))
    // Suggest the last whole turn still reachable in this flight. Rounding
    // up midway through a turn would withhold the cue until it was too late.
    const maxAngle=progress+Math.abs(this.spin)*time*(1-.01*remaining)
    const goal=Math.max(1,Math.floor((maxAngle+10*toRadians)/(Math.PI*2)))
    return remaining<.16||projected>=goal*Math.PI*2
  }
  landingFault(){
    // Posture runs before yaw. A straight turn can finish on the contact
    // tick with no key held and no subsequent posture tick to mark it open.
    const justFinished=this.activeShape==='twist'&&this.twistShape==='straight'&&
      !this.turns.length&&!this.heldShape
    if(!justFinished&&this.activeShape!=='open'&&this.nextShape!=='open')return 'Release the shape before landing'
    const lean=signed(this.angle)/toRadians
    if(lean<=-23||lean>23)return 'Rotation unfinished'
    return this.pose.hip>30?'Open earlier':''
  }
  advanceCharge(dt){this.charge=Math.min(1,this.charge+2*dt)}
  step(dt=releaseTick){
    this.total+=dt
    if(this.phase==='miss')return this.fall?.advance(dt)
    if(this.hand)this.advanceCharge(dt)
    if(this.phase==='ready'&&this.settings.auto)this.contact(true)
    if(this.settings.focus){
      const change=5*dt/this.focusScale
      this.focusScale=this.phase==='bed'?Math.max(.2,this.focusScale-change):Math.min(1,this.focusScale+change)
    }else this.focusScale=1
    if(this.phase==='bed')this.bed(dt)
    else if(this.phase==='air')this.air(dt)
  }
}
