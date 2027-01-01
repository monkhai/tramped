import {TwistFlight} from './twist-flight.js'
import {coastSpin,impulseRate} from './timed-flight.js'
import {releaseDefaults,releaseTick,blendTime} from './release-flight.js'
import {earlyRelease,poses,signed} from './flight.js'
import {drops} from './drops.js'
import {Fall} from './fall.js'
import {platformTop} from './arenas/platforms.js'
import {TRAMPOLINE} from '../studies/trampoline/dimensions.js'
import {SpringBed,standingPlane,matTop,loadFit,tuckPlane,stableValue} from './spring-bed.js'
import {noSomersaults,saltoName} from './skills.js'

export const springDefaults=Object.freeze({...releaseDefaults,strictness:.0980392})
export const maxStats=Object.freeze({jump:1,flip:1,twist:1})
export const trampolineSettings=Object.freeze({...springDefaults,...maxStats,
  unload:true,recover:true,progressive:true,auto:false,focus:false})
export const maxJumpHeight=6
// Post-takeoff grace for a flip charge carried off the bed, in simulation
// seconds (~137 ms wall time on Trampoline, ~118 ms on Double Mini).
export const releaseGrace=.10
export const lateRelease='Late release · release on the bed'
const rad=Math.PI/180
const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v))
const ease=x=>clamp(x)**2*(3-2*clamp(x))
const within=(value,target,width)=>target-width<value&&value<=target+width
const flatTolerance=28
// A feet approach can still miss. Beyond this range the controller
// tests a front or back drop instead, with a different contact surface.
export const feetApproachLimit=90-flatTolerance
const horizontal=a=>within(a,90,flatTolerance)||within(a,-90,flatTolerance)
const closed=s=>s==='straight'||s==='twist'||s==='tuck'
const seated=s=>s==='pike'||s==='seat'
const bend={...poses.straight,ankle:-21,hip:33,knee:55,lean:12,lumbar:6,neck:-16,shoulder:-40,spread:6,elbow:7}
const seat={...poses.straight,hip:93,knee:5,lean:5,shoulder:-18,spread:15,elbow:12}
export {seat as seatPose,bend as feetBend}
const seatBend={...seat,hip:101,knee:12,lean:11,elbow:28}
const mixPose=(a,b,k)=>Object.fromEntries(Object.keys(a).map(key=>[key,a[key]+(b[key]-a[key])*k]))
const impactPose=side=>side==='seat'?seat:drops[side]?.touch??poses.straight
const contactPose=side=>side==='seat'?seatBend:drops[side]?.bent??bend
const landingTarget=a=>horizontal(a)?Math.sign(a)*90:0
const supportScale={feet:1,back:.5,front:.35,seat:.35}
// A long, arms-up set adds a fifth of the arrow charge while held.
const setRate=1.2

// Screen right is +x. Positive roll (degrees) leans left, while positive
// rotation (rad/s) sweeps the feet right. Neither sign changes with yaw.
// The bed absorbs sideways travel and returns some of the foot sweep.
// Fit to observed feet landings at practice strictness in landing-travel.mjs.
const sweepSpeed=spin=>.18*Math.tanh(spin/1.5)
export function landingVelocity(tilt,offset,strictness,support='feet',incoming=0,spin=0){
  const level=clamp(strictness)
  if(support==='feet'){
    const lean=(.001+.276*level)*tilt
    const returnSpeed=(1-level)*(.266*offset+.61*incoming)
    return sweepSpeed(spin)-lean-returnSpeed
  }
  const flat=support==='back'||support==='front'
  const leanSpeed=(.001+.296*level)*(flat?.5:1)
  const bedSlope=(flat?.61:.70)*(1-level)
  return -leanSpeed*tilt-bedSlope*offset
}

export function pushSpeed(power,vy,support='feet'){
  return (2.4+1.5*clamp(power,.1,1))*clamp(1+vy/11.7)*supportScale[support]
}

// Experimental compensation for losses in a deeply compressed bed. Use
// measured work per kg, not an apex target or the number of bounces. The
// factor ramps up between 6.5 and 8 m/s of downward impact speed.
export function recoverLaunch(speed,entrySpeed,fallDistance,work,gravity){
  const fraction=.4*clamp((-entrySpeed-6.5)/1.5)
  if(!fraction||speed<=0||work<=0)return speed
  const lost=gravity*fallDistance+work-.5*speed*speed
  return lost>0?Math.sqrt(speed*speed+2*fraction*lost):speed
}

// High Bounce uses energy per kg. The measured takeoff still contributes
// to the result, but a noisy contact or a changing collision hull cannot
// by itself determine how much work the athlete puts into the next jump.
export function highBounceLaunch(speed,y,peak,work,opening,gravity){
  // This integrator applies gravity before moving. The half-step term
  // accounts for that loss. Limit launch speed, never position in flight.
  const halfStep=gravity*releaseTick/2
  const toSpeed=energy=>Math.sqrt(2*Math.max(0,energy-gravity*y))+halfStep
  const limit=toSpeed(gravity*maxJumpHeight)
  if(speed<=0||work<=0)return Math.min(speed,limit)
  const bedEnergy=.5*speed*speed+gravity*y
  const returned=.9125*(gravity*peak+work)
  const extension=.5*gravity*clamp(opening)
  return Math.min(limit,toSpeed(.9*returned+.1*bedEnergy+extension))
}

// Inputs are degrees. Test the last completed pose and the blend target
// independently so that starting to open before touchdown matters.
export function landingSurface(angle,yaw,current,target,remaining=0,feetLimit=23){
  if(remaining>15+1e-8)return {reason:'Twist unfinished'}
  if(closed(current)&&closed(target))return {reason:'Release the shape before landing'}
  const sitting=seated(current)||seated(target)
  if(within(angle,0,sitting?23:feetLimit))return {to:sitting?'seat':'feet'}
  if(!horizontal(angle))return {reason:'Rotation unfinished'}
  if(sitting)return {reason:'Open the pike before landing flat'}
  return {to:Math.sin(angle*rad)*Math.cos(yaw*rad)>=0?'back':'front'}
}

// Time, initial charge and angular changes come from Pose timing. All
// translations and contact transitions come from the live spring system.
export class SpringFlight extends TwistFlight {
  constructor(settings={},meter,clips){
    super({...springDefaults,...settings},meter,clips)
  }
  createDynamics(options){
    return new SpringBed(options)
  }
  reset(){
    super.reset()
    this.bedTwists=null
    this.dynamics=this.createDynamics(this.settings.progressive?{...loadFit,progressive:true}:
      this.settings.unload?loadFit:undefined)
    this.status='ready'
    this.candidate=null
    this.observations=0
    this.reversals=0
    this.touching=false
    this.chargeFromBed=false
    this.jointAngle=0
    this.pendingLanding=null
    this.takeoffSpeed=0
    this.push=0
    this.pushWork=0
    this.tuckExtension=0
    this.balancing=false
    this.contactTilt=0
    this.contactLow=Infinity
    this.stroke=null
    this.contactX=this.x
    this.contactHeight=0
    this.incomingVX=0
    this.incomingSpin=0
    this.sideLoad=false
    this.quietContact=false
    this.entrySpeed=0
    this.airY=this.bodyHeight-matTop
    const {low,clearance}=this.dynamics.gap
    this.hullY=low-matTop
    this.clearance=clearance
    this.h=this.bodyHeight-standingPlane
    this.depth=0
    this.formName='open'
    this.formTime=0
    this.formDirection=1
    this.support='feet'
    this.liftoffSupport='feet'
    this.action='takeoff'
    this.pose=this.basePose=poses.straight
    this.duration=.32
  }
  get stage(){return this.phase==='miss'?'miss':this.status}
  get bodyHeight(){return this.dynamics.athlete.pos[1]}
  get surface(){return this.dynamics.surface}
  get x(){return this.freeX}
  set x(value){this.freeX=value}
  press(key,twist){
    if(key!=='Shift')return super.press(key,twist)
    if(this.settings.controlledTravel&&this.phase!=='miss')this.keys.add(key)
  }
  get exitHeld(){
    if(!this.settings.controlledTravel||!this.keys.has('Shift'))return false
    let selected
    for(const key of this.keys){
      if(key==='Shift'||key==='KeyF'||key==='KeyS'||key==='KeyD')selected=key
    }
    return selected==='Shift'
  }
  // Set keeps the open silhouette. The impulse clock follows a layout
  // so closing into a grip can use exactly the same earned rotation.
  get heldShape(){return this.exitHeld?undefined:super.heldShape}
  get impulseShape(){
    if(this.exitHeld&&!this.turns.length&&(this.flipped||this.settings.exitRate!=null))return 'straight'
    return super.impulseShape
  }
  resetShapes(){
    super.resetShapes()
    this.exitSpinReference=null
    this.setCharge=null
    this.setBlend=0
  }
  changeSpin(from,to){
    // Opening a Set brakes the actual turn. Braking the reserved layout
    // rate instead could accelerate a lightly charged flip on release.
    if(this.setBlend&&from==='straight'&&to==='open')this.spin=this.rotation
    super.changeSpin(from,to)
  }
  // Keep the layout kick in reserve while the arms are up. On a pull,
  // blend into that same layout clock, without making up any lost angle.
  setScale(spin,dt){
    const {activeShape,nextShape}=this.spinBlend
    const opening=this.exitSpinReference!==null&&!this.heldShape&&
      (activeShape!=='open'||nextShape!=='open')
    // Previous recordings applied a fixed multiplier, even during a twist.
    if(this.settings.exitRate!=null)return this.exitHeld||opening?this.settings.exitRate:1
    if(!this.flipped)return 1
    // Keep the long position moving until its first impulse is ready.
    // Even a pull one tick early mustn't slow down before it accelerates.
    if(!this.turns.length&&(this.exitHeld||opening))this.setBlend=clamp(this.setBlend+dt/blendTime)
    else if(!this.heldShape&&!this.turns.length)this.setBlend=0
    else if(this.kicks)this.setBlend=clamp(this.setBlend-dt/blendTime)
    if(!this.setBlend||!spin)return 1
    const scale=setRate*Math.min(1,Math.abs(this.setCharge/spin))
    return 1+(scale-1)*ease(this.setBlend)
  }
  get openNow(){
    if(!this.flipped)return false
    if(!this.settings.unload||this.activeShape!=='tuck'||this.impulseShape!=='tuck'||!this.spin)
      return super.openNow
    // A tucked athlete passes the standing plane before contact. Allow
    // for the shorter body and the four observations that confirm a hit.
    // This guides the opening cue only. It cannot turn or brake the body.
    const speed=Math.abs(this.spin),progress=this.openingProgress
    const remaining=Math.max(0,(this.v+Math.sqrt(Math.max(0,this.v**2+
      2*this.gravity*(this.bodyHeight-tuckPlane))))/this.gravity)+4*releaseTick
    const goal=Math.max(1,Math.floor((progress+speed*remaining+10*rad)/(2*Math.PI)))
    const until=(goal*2*Math.PI-progress)/speed
    // A late opening can land partway through the blend. Earlier ones
    // finish the blend, then coast at 20% of the previous angular speed.
    const reaction=.085
    if(remaining-until<.06)return until<=reaction+.055
    const openTime=Math.min(remaining,reaction+blendTime)
    return until<=openTime+.2*(remaining-openTime)
  }
  contact(){
    // First Space releases the practice drop. No energy goes into the
    // gymnast until the bed has actually made contact.
    if(this.phase!=='ready')return
    this.phase='air'
    this.status='fall'
    this.t=0
    this.starting=true
    this.touching=false
  }
  clearKeys(){
    this.chargeFromBed=false
    super.clearKeys()
  }
  readArrows(){
    const had=this.hand
    super.readArrows()
    if(this.hand!==had&&(this.phase!=='bed'||!this.hand))this.chargeFromBed=false
  }
  get inReleaseGrace(){
    return this.phase==='air'&&this.stage==='rise'&&!this.flipped&&!this.queuedFlip&&
      this.chargeFromBed&&this.t<=releaseGrace+1e-9
  }
  get canRelease(){
    if(this.phase==='miss'||this.flipped||this.queuedFlip)return false
    return this.phase==='bed'||this.inReleaseGrace
  }
  commitFlip(request){
    if(!request||this.flipped||this.queuedFlip||this.phase==='miss')return
    if(this.phase==='bed'){
      this.armed=request
      this.queuedFlip=true
    }else if(this.inReleaseGrace){
      this.startSpin(request)
    }else this.notice=this.stage==='fall'?earlyRelease:this.phase==='air'?lateRelease:'Jump before releasing'
  }
  // Airborne twists start after the first takeoff, once the practice drop ends.
  get canStartTwist(){return this.count>0&&super.canStartTwist}
  // Each tap starts at toe-off. Keep the original spacing for the arms
  // and the recorded amounts for historical inputs.
  get canQueueTwist(){return this.phase==='bed'}
  get twistQueued(){return this.bedTwists?.length??super.twistQueued}
  requestTwist(amount=.5){
    if(this.phase==='bed'){
      this.bedTwists=[...(this.bedTwists??[]),amount]
      this.bedTapTimes=[...this.bedTapTimes,this.total+this.buffer]
      return true
    }
    return super.requestTwist(amount)
  }
  power(){
    if(this.phase!=='bed'||this.powered)return
    this.powered=true
    this.push=pushSpeed(this.settings.jump,this.v,this.support)
    if(this.settings.progressive&&this.support==='feet'){
      // More leg drive on low bounces, including after losing height.
      // Based on the incoming flight, independent of the jump counter.
      this.push*=1+.70*clamp(1-this.peak/4.2)
    }
    this.pushWork=this.push*(.5*this.push-this.v)
    this.v-=this.push
    this.dynamics.athlete.vel[1]=this.v
  }
  // A contact computed by this tick's solver becomes input to the next
  // tick. Normally require four consecutive samples to filter brief
  // changes of support between individual nodes.
  observe(samples=4){
    const next=this.touching?(this.v>0?'rebound':'compression'):(this.v>0?'rise':'fall')
    // A recovering node can brush the soles from below just after
    // separation. Only a new compression can start another bounce.
    if(next==='rebound'&&this.phase==='air'){this.candidate=null;return}
    if(next===this.status){this.candidate=null;return}
    if(this.candidate!==next){
      this.candidate=next
      this.observations=0
    }
    if(++this.observations<samples)return
    const old=this.status
    this.status=next
    this.candidate=null
    if(next==='compression'){
      if(old==='rebound'&&this.powered&&++this.reversals>=4)return this.crash('Rebound stalled')
      this.touchdown()
    }else if(next==='rebound'){
      this.bottom=this.bodyHeight
      this.turnaround=this.total
      if(this.pendingLanding){
        this.lastLanding=this.pendingLanding
        this.pendingLanding=null
      }
    }else if(this.phase==='bed'&&next==='rise'){
      this.takeoff()
    }
  }
  result(to,reason=''){
    const turns=(this.angle-this.startAngle)/(2*Math.PI)
    const direction=Math.abs(turns)<.01?'':(turns>0)===(this.facing==='right')?'back':'front'
    const shape=this.landingShape
    const landing={jump:this.count,from:this.liftoffSupport,to,ok:!reason,reason,peak:this.peak,
      flip:Math.abs(turns),direction,twist:this.twist,shape,twistShape:this.twistShape,
      facing:Math.cos(this.yaw)>0?'right':'left'}
    return Object.freeze({...landing,skill:saltoName(landing,this.somersaultTwists)})
  }
  crash(reason){
    this.lastLanding=this.result('feet',reason)
    this.notice=reason
    this.phase='miss'
    // A preview can hand the supported pose to the fall solver once
    // the verdict is final. A forecast must never start another one.
    this.fall=(!this.predicting&&this.entryFall?.(this))||new Fall(this)
    this.turns.length=0
  }
  touchdown(){
    const a=signed(this.jointAngle)/rad
    const orientation=Math.round(this.yaw/(90*rad))%4*90
    const remaining=this.twistRemainingAtLanding()
    // A tap can finish closing on the contact tick after Shift has
    // taken over. Yaw can also finish one tick ahead of the posture.
    const opening=(this.exitHeld&&closed(this.nextShape))||
      (this.activeShape==='twist'&&this.nextShape==='twist'&&
        this.twistShape==='straight'&&!this.heldShape)
    const arrived=this.phase==='air'
    // Touchdown resets the airborne shapes. If the feet briefly lose
    // contact during a late fold, the same seat drop is still in progress.
    const current=!arrived&&this.stroke?.foldStart!=null?this.stroke.support:this.activeShape
    // Only the unranked Studio preview can vary a visible feet landing.
    // A half twist swaps visible and blind, even on the same flip.
    const visible=arrived&&this.flipped&&orientation%180===0&&
      (this.angle-this.startAngle)*Math.cos(orientation*rad)>=Math.PI
    const limit=this.settings.controlledTravel&&visible?this.settings.entryLimit:undefined
    const verdict=landingSurface(a,orientation,current,opening?'open':this.nextShape,remaining,limit)
    if(verdict.reason)return this.crash(verdict.reason)
    if(arrived&&this.count){
      this.lastTurn=(this.angle-this.startAngle)/(2*Math.PI)
      this.pendingLanding=this.result(verdict.to)
    }
    this.support=verdict.to
    // A completed tuck opening through touchdown can add extension work.
    // Full credit halfway through opening, fading to zero at either end.
    const extending=arrived&&this.support==='feet'&&this.tuckTime>=.04&&
      this.activeShape==='tuck'&&this.nextShape==='open'
    const opened=extending?clamp(this.blendElapsed/blendTime):0
    this.tuckExtension=4*opened*(1-opened)
    this.contactTilt=a-landingTarget(a)
    this.contactLow=this.contactHeight=this.bodyHeight
    // A light contact can briefly lose a node and re-enter compression.
    // Keep one visual stroke until the athlete actually leaves the bed.
    if(arrived){
      const folding=this.nextShape==='pike'&&this.activeShape!=='pike'
      this.stroke={support:this.support,touch:this.pose,entry:this.bodyHeight,
        low:this.bodyHeight,time:this.total,foldStart:folding?this.total-releaseTick-this.blendElapsed:null}
    }
    this.contactX=this.x
    this.quietContact=!this.flipped&&Math.abs(this.contactTilt)<.5
    this.sideLoad=this.support==='feet'&&
      (!this.quietContact||Math.abs(this.x)>=.05||Math.abs(this.incomingVX)>=.03)
    this.balancing=!this.flipped&&this.support==='feet'&&
      (this.settings.recover||!this.quietContact)
    this.yaw=this.startYaw=orientation*rad
    this.facing=Math.cos(this.yaw)>0?'right':'left'
    this.turns.length=0
    this.twistGoal=this.twist=0
    this.twistShape=''
    this.touch=this.pose
    this.t=0
    this.phase='bed'
    this.angle=this.jointAngle
    this.entrySpeed=this.v
    this.powered=false
    this.push=0
    this.pushWork=0
    this.spin=this.rotation=0
    this.curve=null
    this.plantX=this.x
    this.starting=false
    this.armed=0
    this.chargeFromBed=false
    this.resetShapes()
    this.notice=''
  }
  travelSpeed(){
    if(this.settings.controlledTravel&&this.support==='feet'){
      // Contact study only. Absorb most of the foot sweep instead of
      // reflecting the previous jump's horizontal speed. A tilted
      // landing can still travel, but repeated jumps don't ping-pong.
      const lean=this.quietContact?0:this.contactTilt
      const vx=.1*sweepSpeed(this.incomingSpin)-.008*lean-.18*this.contactX+.12*this.incomingVX
      return .23*Math.tanh(vx/.23)
    }
    return landingVelocity(this.quietContact?0:this.contactTilt,this.contactX,
      this.settings.strictness,this.support,this.incomingVX,this.incomingSpin)
  }
  bedTravel(){
    // As the feet engage, the mat first resists their sweep. The return
    // starts near maximum compression, before the feet leave the mat.
    const incoming=this.incomingVX,sweep=sweepSpeed(this.incomingSpin)
    const low=-.33*incoming+.15*this.contactX-.4*sweep+.004*this.contactTilt
    if(this.v<0){
      const load=clamp(1+this.v/Math.max(.01,this.push-this.entrySpeed))
      if(this.settings.controlledTravel)return incoming*(1-ease(load))
      return incoming+(low-incoming)*load-2*sweep*load*(1-load)
    }
    const travel=Math.max(.01,this.contactHeight-this.contactLow)
    const rise=clamp((this.bodyHeight-this.contactLow)/travel)
    if(this.settings.controlledTravel)return this.travelSpeed()*ease(rise)
    const level=this.settings.strictness
    const flat=landingVelocity(0,this.contactX,level,'feet',incoming,this.incomingSpin)
    return low+(flat-low)*ease(2*rise)+(this.travelSpeed()-flat)*ease((rise-.35)/.6)
  }
  takeoff(){
    if(this.settings.progressive){
      const work=this.powered&&this.support==='feet'?this.pushWork:0
      this.v=highBounceLaunch(this.v,this.bodyHeight-standingPlane,this.peak,work,
        this.tuckExtension,this.gravity)
      this.dynamics.athlete.vel[1]=this.v
    }else if(this.settings.recover&&this.powered&&this.support==='feet'){
      const fall=this.peak-(this.bodyHeight-standingPlane)
      this.v=recoverLaunch(this.v,this.entrySpeed,fall,this.pushWork,this.gravity)
      this.dynamics.athlete.vel[1]=this.v
    }
    const level=this.settings.strictness
    // Preserve the solver's millimetres of slip on a quiet central jump.
    if(!this.sideLoad&&this.quietContact&&Math.abs(this.contactX)<.05&&Math.abs(this.vx)<.03){
      const a=signed(this.angle)/rad
      this.vx=clamp(this.vx+(.001+.229*level)*(a-landingTarget(a)),-.03,.03)
    }else{
      this.vx=this.travelSpeed()
    }
    this.dynamics.athlete.vel[0]=this.vx
    this.liftoffSupport=this.support
    this.phase='air'
    this.count++
    this.somersaultTwists=noSomersaults
    this.t=0
    this.startAngle=this.angle
    this.takeoffSpeed=this.v
    this.reversals=0
    this.peak=0
    this.tuckTime=this.pikeTime=0
    this.action=this.support==='feet'?'takeoff':'drop'
    this.basePose=this.pose=this.support==='feet'?poses.takeoff:impactPose(this.support)
    this.curve=null
    this.launchRotation()
    this.armed=0
    this.chargeFromBed=this.hand!==0&&!this.flipped
    // A forecast is used only for rendering and the opening cue.
    const dy=this.bodyHeight-standingPlane
    this.duration=Math.max(releaseTick,(this.v+Math.sqrt(Math.max(0,this.v*this.v+2*this.gravity*dy)))/this.gravity)
    if(this.bedTwists){
      const taps=this.bedTwists
      this.bedTwists=null
      for(const amount of taps)this.requestTwist(amount)
    }
    this.notice=''
  }
  bedPose(){
    const target=contactPose(this.support)
    // A late pike can lift the feet clear while still falling. Continue
    // the fold until rebound instead of using the previous turnaround.
    if(this.stage!=='rebound'){
      this.pose=mixPose(this.touch,target,ease(this.t/.16))
    }else{
      const top=this.support==='feet'?poses.takeoff:impactPose(this.support)
      this.pose=mixPose(target,top,ease((this.total-this.turnaround)/.14))
    }
    this.basePose=this.pose
  }
  collisionForm(){
    if(this.phase==='bed'){
      if(this.support==='seat')return 'seat'
      if(this.support==='feet')return this.powered||this.stage==='rebound'?'lift':'open'
      return this.support+(this.powered?'Push':this.stage==='compression'?'Load':'')
    }
    if(this.nextShape!=='open')return this.nextShape
    if(this.stage==='rise'&&this.powered){
      if(this.liftoffSupport==='seat')return 'seat'
      return this.liftoffSupport==='feet'?'lift':this.liftoffSupport+'Push'
    }
    const a=signed(this.angle)/rad
    if(horizontal(a)&&Math.abs(this.spin)<3)return Math.sin(this.angle)*Math.cos(this.yaw)>=0?'back':'front'
    return this.stage==='fall'?'open':'lift'
  }
  updateForm(dt){
    const name=this.collisionForm()
    if(this.formName!==name){
      // Match the full pike blend in either direction, keeping the bed
      // contact and twist clocks independent of airborne shape changes.
      const pikeChange=name==='pike'||(this.formName==='pike'&&name===this.motionShape)
      this.formName=name
      this.formDirection=Math.cos(this.yaw)>=0?1:-1
      if(this.formTime<=0||pikeChange||this.activeShape==='twist'&&this.nextShape==='open')
        this.formTime=blendTime
      if(name==='twist')this.formTime=Math.max(this.formTime,this.turns[0]?.delay??0)
    }
    if(this.formTime>0){
      this.dynamics.morph(name,this.formDirection,Math.min(1,dt/this.formTime))
      this.formTime=Math.max(0,this.formTime-dt)
    }
  }
  integrate(dt,previousTwist){
    this.updateForm(dt)
    const bed=this.phase==='bed'
    // Small off-axis impulses accumulate during contact confirmation.
    // Settle a neutral landing over the compression and rebound. Keep
    // existing horizontal position, travel and deliberate flip landings.
    if(bed&&this.balancing){
      const tilt=signed(this.angle)
      if(Math.abs(tilt)>.1*rad)this.angle-=5*dt*tilt
    }
    this.jointAngle=this.angle
    // The solver starts braking the rotation several samples before
    // observe() confirms a landing. Keep the last free-flight rates.
    if(!bed&&!this.touching&&this.v<0){
      this.incomingVX=this.vx
      this.incomingSpin=this.spin
    }
    if(bed&&this.sideLoad)this.dynamics.athlete.vel[0]=this.bedTravel()
    this.touching=this.dynamics.advance(dt,this.angle,this.spin,bed,
      this.stage==='rebound'&&this.support==='feet')
    const b=this.dynamics.athlete
    this.x=b.pos[0]
    if(bed&&this.bodyHeight<this.contactLow){
      this.contactLow=this.bodyHeight
      this.contactX=this.x
    }
    if(bed&&this.stroke&&this.bodyHeight<this.stroke.low){
      // Input replay checkpoints share immutable values with earlier ticks.
      this.stroke={...this.stroke,low:this.bodyHeight,time:this.total}
    }
    this.v=b.vel[1]
    this.vx=b.vel[0]
    this.rotation=this.spin=b.omega[2]
    if(bed)this.angle+=this.rotation*dt
    else this.advanceRotation(dt,previousTwist)
    this.airY=this.bodyHeight-matTop
    const {low,x,clearance}=this.dynamics.gap
    // Publish the bottom of the collision shape separately from the gap.
    // The latter already includes the motion of individual solver nodes.
    this.hullY=low-matTop
    this.clearance=clearance
    this.depth=Math.max(0,-Math.min(...this.surface.heights))
    this.h=Math.max(0,this.bodyHeight-standingPlane)
    if(!bed)this.peak=Math.max(this.peak,this.h)
    if(low<0)return this.crash('Off center')
    // On front and back drops the head or feet can reach a pad before
    // the low point leaves the bed. Hand off before compression, while
    // the articulated body can still land on the top of the cushion.
    if(horizontal(signed(this.jointAngle)/rad)){
      const facing=Math.cos(this.yaw)>=0?1:-1
      const side=Math.sin(this.jointAngle)*facing>=0?'back':'front'
      const span=this.dynamics.flatSpan(side,this.jointAngle,facing)
      if(Math.abs(span.x)+span.radius>=TRAMPOLINE.bedLength/2){
        const wing=this.safetyPlatforms?platformTop(span.x,span.radius):0
        // The leading end can descend more than 4 cm in one tick.
        const margin=Math.max(.04,dt*(Math.abs(this.spin)*span.radius-this.v))
        if(this.hullY<=Math.max(TRAMPOLINE.endPadTop,wing)+margin)return this.crash('Off center')
      }
    }
    if(Math.abs(x)>TRAMPOLINE.endJoint){
      const support=this.safetyPlatforms?Math.max(0,platformTop(x)):0
      if(this.hullY<=.04+support)this.crash('Off center')
    }
  }
  step(dt=releaseTick){
    this.total+=dt
    if(this.phase==='miss')return this.fall?.advance(dt)
    if(this.hand)this.advanceCharge(dt)
    if(this.phase==='ready'&&this.settings.auto)this.contact()
    if(this.phase==='ready')return
    if(this.settings.focus){
      const delta=5*dt/this.focusScale
      this.focusScale=clamp(this.focusScale+(this.phase==='bed'?-delta:delta),.2,1)
    }else this.focusScale=1
    if(this.phase==='bed'&&(this.keys.has('Space')||this.settings.auto))this.power()
    this.observe()
    if(this.phase==='miss')return
    this.t+=dt
    const previousTwist=this.twist
    let rate=1
    if(this.phase==='bed')this.bedPose()
    else if(this.count){
      this.spin=this.exitSpinReference??this.spin
      if(this.settings.controlledTravel&&this.flipped&&this.settings.exitRate==null){
        this.setCharge=stableValue(coastSpin(this.setCharge??impulseRate(this),dt))
      }
      this.posture(dt)
      this.turnBody()
      const spin=this.rotationStep(dt)
      if(this.settings.controlledTravel)rate=this.setScale(spin,dt)
      this.exitSpinReference=rate===1?null:spin
      this.spin=rate*spin
    }
    this.integrate(dt,previousTwist)
    if(this.exitSpinReference!==null){
      // Mirror the solver's rounding in free flight so the yaw clock sees
      // exactly the same reference spin. Feed back any physical contact.
      this.exitSpinReference=this.touching?this.spin/rate:stableValue(this.exitSpinReference)
    }
  }
}
