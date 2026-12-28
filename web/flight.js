import response from './response.json' with {type:'json'}
import straight from '../design/poses/straight.json' with {type:'json'}
import pike from '../design/poses/pike.json' with {type:'json'}
import tuck from '../design/poses/tuck.json' with {type:'json'}
import {makeClip,fps,takeoffPose,ids} from '../transition/motion.js'
import {startShape,advanceShape} from './shape-motion.js'
import {createAthlete} from '../pose/athlete.js'
import {measure} from './anatomy.js'
import {puck,puckWithStraightArms} from './puck.js'
import {Fall} from './fall.js'
import {platformTop} from './arenas/platforms.js'
import {approachDrop,drops,dropDistance,flatAngle,feetHeight} from './drops.js'
import {noSomersaults,sampleSomersaults,saltoName} from './skills.js'

export const poses={straight,pike,tuck,puck,takeoff:takeoffPose(straight)}
export const defaults={speed:.73,strictness:.09,auto:false,focus:false,jump:1,flip:1,twist:1}
const g=9.81,pi=Math.PI
// Gravity and airtime use simulated seconds. A sustained powered bounce
// lasts ~1.46 s, so a full charge in layout needs about 250°/s for one turn.
// The overhead reach costs some of that airtime in the longer body position.
const layoutRate=260*pi/180
// The measured inertia is normalized to 1 for the saved straight shape.
// Blend with a constant to moderate the advantage of a very compact tuck.
// The rig already includes the arms. Counting shoulder lift again was
// slowing an otherwise straight flip by more than half.
const effectiveInertia=relative=>(relative+2.8)/3.8
export const tick=1/120
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=t=>clamp(t)**2*(3-2*clamp(t))
const mix=(a,b,f)=>a+(b-a)*f
function blend(a,b,f){
  const p={}
  for(const k in a)p[k]=mix(a[k],b[k],f)
  return p
}

// A regression in peak-height space estimates the net work per kg of one
// complete contact. The impulse that leaves the bed follows from v² = 2gh.
export function rebound(h,powered,power=1){
  const {height:{slope,off,on},scale}=response
  return Math.max(0,slope*h+(off+(powered?power:0)*(on-off))/scale)
}
export function compression(h,powered){
  const {dip,scale}=response
  return Math.min(1.04,(dip.slope*Math.sqrt(h)+(powered?dip.on:dip.off))/scale)
}
const speed=h=>Math.sqrt(2*g*h)
const contactTime=(h,on)=>on?.467+.049*Math.exp(-h*1.9):.47+.155*Math.exp(-h*1.7)
// Match speed on entry and exit. At maximum compression the velocity is zero.
function hermite(u,from,to,slope){
  return mix(from,to,ease(u))+slope*u*(1-u)**2
}
export const standing={...straight,ankle:0,shoulder:12,spread:6}
const load={...straight,ankle:-21,hip:33,knee:55,lean:12,lumbar:6,neck:-16,shoulder:-40,spread:6,elbow:7}
const neutral={...straight,ankle:5,hip:5,knee:8,lean:4,shoulder:5,spread:4}
const compressionFraction=.51

// The measured dip includes both knee bend and bed travel. Use the same
// reference length on both sides of maximum compression so the change of
// pose cannot move the trampoline instantaneously. Lengths are in metres.
export function bedDeflection(state,leg,{rest,land,release}){
  if(state.phase==='ready')return state.depth
  const mid=state.duration*compressionFraction
  const ref=state.t<=mid
    ?mix(state.starting?rest:land,land,ease(state.t/mid))
    :mix(land,state.peak?(state.liftHeight??release):rest,ease((state.t-mid)/(state.duration-mid)))
  return Math.max(0,state.depth-Math.max(0,ref-leg))
}
const clips=Object.fromEntries(ids.map(id=>[id,makeClip(id,poses)]))
const shapeKey={KeyA:'puck',KeyS:'tuck',KeyD:'pike',KeyF:'straight'}
export const commands=['Space','ArrowLeft','ArrowRight','ArrowUp','KeyS','KeyD','KeyF']
const dir=k=>k==='ArrowLeft'?1:k==='ArrowRight'?-1:0
const tau=2*pi
const lateTwist='Twist earlier'
export const earlyRelease='Early release · wait for contact'
const puckOpenFrames=13
// Opening from puck clears the 30° landing limit after just over 57% of
// the clip. Reserve two thirds plus the physics tick that ends the turn.
const puckRecovery=puckOpenFrames/fps*2/3+tick
export const signed=a=>Math.atan2(Math.sin(a),Math.cos(a))

export function twistShortfall(twist,from,target){
  return twist-from<=1e-9?0:Math.max(0,(target-twist)*360)
}

// The dynamics rig has no renderer, parent transforms or GPU resources.
// Project the current shape onto the screen's flip axis, including yaw.
// Rotating the long axis onto Z gives a second measure for the twist.
export function bodyMeter(){
  const rig=createAthlete({contactsOnly:true})
  const read=(p,yaw=0,tilt=0)=>{
    rig.root.rotation.set(tilt,yaw,0,'XYZ')
    rig.applyPose(p,true)
    return measure(rig,'inertia')
  }
  const base=read(straight),axial=read(poses.takeoff,0,pi/2)
  const meter=(pose,yaw)=>read(pose,yaw)/base
  meter.axial=pose=>read(pose,0,pi/2)/axial
  // Find the low point of the rotated socks. Rotating the un-tilted
  // support point would keep using the toes as the foot rolls.
  meter.sole=(pose,yaw,angle,probe,legs=null)=>{
    rig.root.rotation.set(0,yaw,angle,'ZYX')
    rig.applyPose(pose,true,0,legs)
    const {footX,minY,center,inertia}=measure(rig)
    const sole={dx:footX-center.x,height:center.y-minY}
    return probe?probe(rig,center,sole,inertia):sole
  }
  return meter
}

// Headless replays may supply just a scalar inertia function. They still
// need the identical contact geometry, independent of display frame rate.
let fallback
function sole(meter,pose,yaw,angle){
  return (meter.sole??(fallback??=bodyMeter().sole))(pose,yaw,angle)
}

// The integral of smoothstep. Its derivative ramps between rest and cruise
// without an instantaneous jump in angular speed at either end.
export const rampArea=u=>u**3*(1-u/2)
const twistArms={shoulder:7,spread:4,shoulderTwist:-9,elbow:146,elbowSide:-14,
  elbowTwist:0,wrist:12,wristSide:0,wristTwist:40}
const armChangeTime=.1

export class Flight {
  constructor(options={},inertia=bodyMeter(),motion=clips){
    this.settings={...defaults,...options}
    this.inertia=inertia
    this.clips=motion
    this.safetyPlatforms=false
    this.reset()
  }
  setSafetyPlatforms(enabled){
    this.safetyPlatforms=enabled
    this.fall?.setSafetyPlatforms(enabled)
  }
  reset(){
    Object.assign(this,{phase:'ready',t:0,total:0,count:0,keys:new Set(),pose:standing,
      h:0,peak:0,incoming:0,depth:.07,v:0,freeX:0,plantX:0,vx:0,angle:0,spin:0,yaw:0,startYaw:0,
      turns:[],somersaultTwists:noSomersaults,twist:0,twistGoal:0,
      facing:'right',lastLanding:null,twistPoseChange:null,twistShape:'',puckWeight:0,
      basePose:standing,tuckTime:0,pikeTime:0,puckTime:0,fall:null,
      support:'feet',startAngle:0,liftHeight:null,approach:null,airY:null,visualAngle:null,
      charge:0,hand:0,armed:0,spentArrows:[],rotation:0,lean:0,buffer:0,action:'takeoff',curve:null,
      powered:false,starting:false,duration:0,notice:'',lastTurn:0,touch:standing,bottom:0})
  }
  get sole(){return sole(this.inertia,this.pose,this.yaw,this.visualAngle??this.angle)}
  // The flight path follows the center of mass. On the bed the feet stay
  // planted while the center follows the bending legs and straightening trunk.
  get x(){
    return this.phase==='bed'&&this.support==='feet'?this.plantX-this.sole.dx:this.freeX
  }
  set x(value){this.freeX=value}
  get legacyPuck(){return this.settings.legacyPuck===true}
  press(k,twist){
    if(k==='KeyR'){this.reset();return}
    if(this.keys.has(k)||(!commands.includes(k)&&!(this.legacyPuck&&k==='KeyA'))||this.phase==='miss')return
    this.keys.add(k)
    // The first held arrow owns the charge. An overlapping finger or key
    // must not steal it or restart the timer.
    if(dir(k)&&!this.hand){this.hand=dir(k);this.charge=0;this.notice=''}
    if(k==='ArrowUp')this.requestTwist(twist)
    if(k==='Space'&&this.phase==='ready')this.contact(true)
    if(k==='Space'&&this.phase==='bed')this.power()
  }
  release(k){
    if(!this.keys.delete(k))return
    if(this.spentArrows.includes(k)){
      this.spentArrows=this.spentArrows.filter(key=>key!==k)
      return
    }
    if(dir(k)&&dir(k)===this.hand){
      if(this.phase==='bed'){
        // The first charged release locks this launch, even if another
        // arrow is pressed and released before the feet leave the bed.
        if(!this.armed&&this.charge>0)this.armed=this.hand*this.charge
      }else if(this.phase!=='miss')this.notice=this.phase==='air'&&this.v<0?
        earlyRelease:'Release while the bed is bending'
      this.charge=0
      // A still-held opposite arrow starts its own charge from zero.
      this.hand=dir([...this.keys].find(key=>dir(key)&&!this.spentArrows.includes(key)))
    }
  }
  clearKeys(){
    this.keys.clear()
    this.spentArrows=[]
    this.hand=0
    this.charge=0
  }
  get yawGoal(){return this.startYaw+this.twistGoal*tau}
  get puckRecovery(){return puckRecovery}
  get gravity(){return g}
  get stepSize(){return tick}
  get timeScale(){return this.settings.speed*(this.phase==='bed'&&this.settings.focus?.55:1)}
  get preparing(){return this.turns.length>0&&this.t<this.turns[0].start-1e-9}
  get twisting(){return this.turns.length>0&&!this.preparing}
  get heldShape(){return [...this.keys].reverse().map(k=>shapeKey[k]).find(Boolean)}
  get motionShape(){return this.heldShape}
  get twistDeadline(){return this.duration}
  get twistArmRecovery(){
    const bend=(this.basePose.elbow-straight.elbow)/(twistArms.elbow-straight.elbow)
    return armChangeTime*clamp(bend)
  }
  get canStartTwist(){return this.phase==='air'&&!this.approach}
  get twistQueued(){
    let waiting=0
    for(const {targets} of this.turns){
      for(const target of targets)if(target-this.twist>1e-9)waiting++
    }
    return Math.max(0,waiting-Number(this.twisting))
  }
  twistPreparation(shape,goal=poses[shape]){
    const p=this.basePose
    if(shape==='puck'){
      if(p===goal)return 0
      // A short move into puck is possible once the arms reach horizontal
      // and the legs are halfway to tuck. The clips ease out of the overhead
      // hold quadratically, so use a square root to estimate time saved.
      const remaining=(pose,wrap)=>{
        const arms=clamp((poses.takeoff.shoulder-pose.shoulder)/90)
        const legs=clamp(pose.hip/tuck.hip+pose.knee/tuck.knee)
        return mix(.32,.17,Math.sqrt((arms+legs)/2))*(1-wrap)
      }
      const delay=Math.max(remaining(p,this.puckWeight),goal===puck?0:armChangeTime*this.puckWeight)
      if(this.action!=='tuck'||!this.curve)return delay
      // A late fold skips some lead-in. Spread its maximum time saving
      // over the first two thirds of the remaining motion, never crediting
      // more time than has actually passed since the tuck command.
      const {pose,wrap,time,offset,clip}=this.curve
      const initial=remaining(pose,wrap)
      const span=Math.max(initial-.17,(clip.frames-offset)/fps*2/3)
      const elapsed=time-offset/fps
      return Math.max(delay,mix(initial,.17,clamp(elapsed/span)))
    }
    // A full pike takes 240 ms to open. Scale partial folds by the joint
    // furthest from straight relative to its range in the saved shapes.
    const opening=this.action==='straight'&&this.curve
    const from=opening?opening.pose:p
    let bend=0
    for(const key of ['hip','knee','lean','lumbar','middle','chest']){
      const span=Math.max(1,Math.abs(pike[key]-straight[key]),Math.abs(tuck[key]-straight[key]))
      bend=Math.max(bend,Math.abs(from[key]-straight[key])/span)
    }
    const delay=.24*clamp(bend)
    if(!opening)return delay
    // Keep credit for each completed frame of the opening. The predicted
    // start of yaw cannot move earlier just because the tap came later.
    const duration=opening.clip.frames/fps
    return Math.min(duration,delay)*clamp(1-opening.time/duration)
  }
  twistTiming(shape){
    const axial=shape==='puck'?(this.inertia.axial?.(puck)??1):1
    const half=.46*(1+clamp((Math.sqrt(axial)-1)*.17,0,.2))/this.settings.twist
    return {ramp:half*.25,cruise:half*.75,reach:half*.39}
  }
  canLinkTwist(turn){return this.t<=turn.end-turn.reach}
  get requestedTwistShape(){return this.heldShape==='puck'?'puck':'straight'}
  requestTwist(amount=.5){
    if(!this.canStartTwist){
      if(this.approach)this.notice=lateTwist
      return false
    }
    const last=this.turns.at(-1)
    const {turn,chain}=this.planTwist(amount,last)
    const recovery=turn.shape==='puck'?this.puckRecovery:0
    if(!(turn.end+recovery<=this.twistDeadline+1e-9)){
      this.notice=lateTwist
      return false
    }
    if(chain)this.turns[this.turns.length-1]=turn
    else this.turns.push(turn)
    this.twistGoal+=amount
    turn.targets=[...turn.targets,this.twistGoal]
    if(this.notice===lateTwist)this.notice=''
    return true
  }
  planTwist(amount,last){
    const straightArms=amount===.25
    const changingArms=last&&last.straightArms!==straightArms
    const chain=last&&!changingArms&&this.canLinkTwist(last)
    let turn=last
    if(!chain){
      // Pick the destination once. The initial pose sets the timing.
      // Live puck changes leave that timing intact.
      const entry=this.basePose
      const shape=last?.shape??this.requestedTwistShape
      const goal=straightArms&&shape==='puck'?puckWithStraightArms:poses[shape]
      // No axial rotation during the shape change. Reserve the transition
      // as well as the turn before accepting a tap near the end of a jump.
      const delay=last?(changingArms?armChangeTime:0):
        Math.max(this.twistPreparation(shape,goal),straightArms?this.twistArmRecovery:0)
      const start=(last?.end??this.t)+delay
      const {ramp,cruise,reach}=this.twistTiming(shape)
      turn={start,end:start+ramp,from:this.twistGoal,targets:[],shape,straightArms,goal,entry,delay,
        wrap:this.puckWeight,ramp,cruise,reach}
    }
    // Each tap adds its rotation at the same cruise velocity. Once the arms
    // start opening the next turn needs its own acceleration and braking.
    const end=turn.cruise>0?turn.end+turn.cruise*(2*amount):NaN
    return {turn:{...turn,end},chain}
  }
  twistRemainingAtLanding(){
    // Judge only rotation already underway. Touchdown ends this skill.
    let remaining=0
    for(const turn of this.turns){
      let from=turn.from
      for(const target of turn.targets){
        remaining=Math.max(remaining,twistShortfall(this.twist,from,target))
        from=target
      }
    }
    return remaining
  }
  get followsPuckKeyDuringTwist(){return true}
  turnBody(){
    const turning=this.twisting
    this.advanceYaw()
    this.poseTwistArms()
    const change=this.twistPoseChange
    if(change){
      const progress=ease((this.t-change.start)/armChangeTime)
      this.pose=blend(change.pose,this.pose,progress)
      this.puckWeight=mix(change.wrap,this.puckWeight,progress)
      if(progress>=1)this.twistPoseChange=null
    }
    if(turning&&this.followsPuckKeyDuringTwist&&this.pose.hip>75)this.puckTime+=this.stepSize
  }
  advanceYaw(){
    while(this.twisting&&this.turns[0].end<=this.t+1e-9){
      const done=this.turns.shift()
      this.twist=done.targets.at(-1)
      this.yaw=this.startYaw+tau*this.twist
      const next=this.turns[0]
      if(next?.delay){
        // A mixed tap opens from the pose reached at the end of the first turn.
        next.entry=this.basePose
        next.wrap=this.puckWeight
      }
    }
    if(!this.twisting)return
    const turn=this.turns[0]
    this.twistShape=turn.shape
    this.twist=this.sampleTwist(turn)
    this.yaw=this.startYaw+tau*this.twist
  }
  sampleTwist({start,end,ramp,cruise,from,targets}){
    const elapsed=Math.max(0,this.t-start),left=end-this.t
    const totalArea=(targets.at(-1)-from)*2*cruise
    const area=elapsed<ramp?ramp*rampArea(elapsed/ramp):
      left<ramp?totalArea-ramp*rampArea(left/ramp):elapsed-ramp/2
    return from+area/(2*cruise)
  }
  poseTwistArms(){
    const turn=this.turns[0]
    if(!this.twisting||turn.straightArms||turn.shape==='puck')return
    const {start,end,reach}=turn
    const elapsed=this.t-start,left=end-this.t
    const pull=ease(Math.min(elapsed,left)/reach)
    this.wrapArms(pull,4*pull*(ease(left/reach)-ease(elapsed/reach)))
  }
  wrapArms(pull,lead,swing=18,p=this.basePose){
    if(!pull)return
    const arms=blend(twistArms,p,1-pull)
    arms.spread+=swing*Math.sin(pi*pull)
    this.pose={...p,...arms,chestTwist:p.chestTwist+6*lead,neckTwist:p.neckTwist+9*lead}
  }
  power(){
    if(this.powered||this.queuedJump)return
    const rising=this.t>this.duration*compressionFraction
    if(rising&&!this.peak){
      // Already standing up to stop. Finish this recovery, then give the
      // requested jump a full arm swing, even if Space has been released.
      this.queuedJump=true
      return
    }
    this.powered=true
    // Once the bed is rising, changing its curve would move the feet
    // abruptly. Apply the extra speed as an impulse at liftoff instead.
    this.setRebound(rebound(this.incoming,true,this.settings.jump),rising)
  }
  setRebound(peak,rising=false){
    // A flat contact returns less height and starts lower on the bed.
    // Keep peak referenced to the feet-first plane for every controller.
    this.peak=this.support==='feet'?peak:peak*.76
    if(this.peak<.002)this.peak=0
    if(!rising)this.recoverySpeed=this.peak?
      Math.sqrt(2*this.gravity*(this.peak+dropDistance(this.support))):0
  }
  prepareDrop(){
    const drop=drops[this.support]
    if(!drop)return
    this.duration=.34+.05*Math.exp(-this.incoming)
    this.bottom=clamp(.32+.22*Math.sqrt(this.incoming),.32,.87)
    this.bend=drop.bent
    this.touch=drop.touch
    this.angle=flatAngle(this.support,this.yaw)
    this.lean=0
  }
  get reboundLean(){return 0}
  contact(starting=false){
    this.phase='bed'
    this.starting=starting
    this.t=0
    this.h=0
    this.v=0
    this.incoming=this.peak
    // Choose the contact window at touchdown. A tap during the very first
    // physics tick has the same opportunity to add energy as any later tap.
    this.powered=starting||this.keys.has('Space')||this.settings.auto
    this.queuedJump=false
    this.setRebound(rebound(this.incoming,this.powered,this.settings.jump))
    this.bottom=compression(this.incoming,this.powered)
    this.duration=contactTime(this.incoming,this.powered)
    this.bend=blend(neutral,load,clamp(.38+this.incoming*.3+(this.powered?.22:0)))
    this.touch=this.pose
    // A queued jump from rest continues the same on-bed flip request.
    if(!starting)this.armed=0
    this.spin=0
    this.rotation=0
    this.lean=signed(this.angle)
    this.angle=this.lean
    this.prepareDrop()
    this.liftHeight=null
    if(this.support==='feet'){
      // Balance the crouch over the contact patch. A tilted leg needs
      // ankle compensation or the support jumps from toes to heels.
      const tilt=this.reboundLean*Math.cos(this.yaw)*180/pi
      const hip=18.5+(this.bend.knee-55)*.49+tilt*(tilt<0?.3:.4)
      this.bend.hip=Math.max(0,hip)
      this.bend.ankle=Math.max(-25,this.bend.hip-this.bend.knee+tilt+9)
      this.liftHeight=sole(this.inertia,poses.takeoff,this.yaw,this.reboundLean).height
    }
    if(this.notice!==lateTwist&&this.notice!==earlyRelease)this.notice=''
  }
  launch(){
    this.t=0
    this.depth=0
    this.twistShape=''
    this.puckWeight=0
    this.twistPoseChange=null
    this.notice=''
    const drop=drops[this.support]
    this.startAngle=flatAngle(this.support,this.yaw)+(this.peak?this.reboundLean:0)
    if(this.peak<.002){
      this.phase='ready'
      if(!drop)this.freeX=this.plantX
      this.pose=drop?.touch??standing
      this.depth=.07
      this.angle=this.startAngle
      this.v=this.peak=this.armed=0
      return
    }
    this.phase='air'
    this.count++
    this.somersaultTwists=noSomersaults
    this.v=Math.sqrt(2*this.gravity*(this.peak+dropDistance(this.support)))
    this.duration=(this.v+Math.sqrt(2*this.gravity*this.peak))/this.gravity
    this.airY=drop?.height??null
    this.launchRotation()
    this.angle=this.startAngle
    this.armed=0
    this.action=drop?'drop':'takeoff'
    this.basePose=this.pose=drop?.touch??poses.takeoff
    this.tuckTime=this.pikeTime=this.puckTime=0
    this.curve=null
    // Leave at the same point the raised-arm pose reached. Even a neutral
    // jump has a tiny shift in the mass center as the arms lower. Account
    // for it in launch velocity so repeated plain jumps stay over the mark.
    let trim=0,center=this.x
    if(!drop){
      const lift=this.sole.dx
      this.x=this.plantX-lift
      trim=(lift-sole(this.inertia,straight,this.yaw,this.startAngle).dx)/this.duration
      center=this.x+sole(this.inertia,poses.takeoff,this.yaw,0).dx
    }
    this.vx=this.travel(center)+trim
  }
  travel(){
    const a=this.settings.strictness
    const anchor=this.support==='feet'?this.plantX:this.x
    return -Math.sin(this.lean)*this.v*a*.91-anchor*(1-a)*.68/this.duration
  }
  launchRotation(){
    // An explicit on-bed release chooses the power. Otherwise use the
    // charge at liftoff. A held key stays lit, but can't flip every bounce
    // or steal a later charge when the opposite arrow is released.
    if(!this.armed && this.hand){
      this.armed=this.hand*this.charge
      this.spentArrows=[...this.keys].filter(dir)
      this.hand=this.charge=0
    }
    // Full-charge reference speed in a straight, arms-down layout.
    this.spin=this.armed*layoutRate*this.settings.flip
  }
  bed(dt){
    if(this.settings.auto||this.keys.has('Space'))this.power()
    this.t+=dt
    const mid=this.duration*compressionFraction
    const up=this.t>mid
    const u=clamp(up?(this.duration-this.t)/(this.duration-mid):this.t/mid)
    const base=up?this.peak===0?.07:0:this.starting?.07:0
    const drop=drops[this.support]
    const entry=drop&&!this.starting?Math.sqrt(2*this.gravity*(this.incoming+dropDistance(this.support))):speed(this.incoming)
    const slope=up?this.recoverySpeed*(this.duration-mid):entry*mid
    // A shallow passive dip can gain a powerful jump during compression.
    // Limit the cubic's slope so it cannot dip below the chosen bottom.
    this.depth=hermite(u,base,this.bottom,Math.min(slope,3*(this.bottom-base)))
    this.pose=blend(up?(drop?.touch??(this.peak?poses.takeoff:standing)):this.touch,this.bend,ease(u))
    const lean=mix(this.lean,this.reboundLean,ease(this.t/mid))
    this.angle=flatAngle(this.support,this.yaw)+lean*(up&&!this.peak?ease(u):1)
    if(this.t+1e-9>=this.duration){
      if(this.queuedJump)this.contact(true)
      else this.launch()
    }
  }
  motionStep(dt){return dt}
  takeoffAge(target,dt){return Math.max(0,this.t-dt)}
  posture(dt){
    // A newly interrupted transition starts from the unmodified shape.
    // Applying last frame's twist overlay a second time would drag the arms.
    const turn=this.turns[0]
    // With a timed arm reach, pose from straight arms and add the pull
    // separately. The tap amount still determines how turns are queued.
    const straightArms=turn?.straightArms||!!turn?.armReach
    if(turn&&this.followsPuckKeyDuringTwist&&turn.shape!==this.requestedTwistShape){
      this.twistPoseChange={start:this.t,pose:this.pose,wrap:this.puckWeight}
      turn.shape=this.requestedTwistShape
      turn.goal=straightArms&&turn.shape==='puck'?puckWithStraightArms:poses[turn.shape]
    }
    this.pose=this.basePose
    if(turn&&(turn.delay||turn.shape==='puck'||this.action!=='takeoff')){
      const {shape,goal,entry,start,delay,wrap}=turn
      const progress=this.preparing?ease(1+(this.t-start)/delay):1
      this.puckWeight=mix(wrap,Number(shape==='puck'&&!straightArms),progress)
      // A tiny bend can straighten in one tick, but overhead arms need
      // time to settle under the twist overlay. Only the arms may lag.
      let pose=this.preparing?blend(entry,goal,progress):goal
      if(shape==='straight'&&!straightArms&&delay<.15){
        const settle=ease((this.t-start+delay)/.15)
        if(settle<1){
          pose={...pose}
          for(const key in twistArms)pose[key]=mix(entry[key],goal[key],settle)
        }
      }
      this.pose=this.basePose=pose
      this.action=shape
      this.curve=null
      return
    }
    const held=this.motionShape
    // Space alone sustains a horizontal bounce. A flip or shape input
    // starts the new movement from the actual contact pose.
    if(this.action==='drop'&&!turn&&!held&&!this.spin)return
    // A free straight jump may keep the arms high. A held layout may
    // keep them down. A fold requested during yaw waits for the last degree.
    const target=turn?(this.action==='takeoff'?'takeoff':'straight'):
      held||(this.action==='takeoff'?'takeoff':'straight')
    const goal=target==='puck'?puckWithStraightArms:poses[target]

    if(target!==this.action||(target==='puck'&&!this.curve&&this.pose===puck)){
      const puckTakeoff=target==='puck'&&this.action==='takeoff'
      const frames=puckTakeoff?24:target==='straight'?puckOpenFrames:11
      const clip=puckTakeoff?{frames,keys:{0:this.pose,8:this.pose,[frames]:goal}}:
        target==='puck'||this.action==='puck'||this.action==='drop'?{frames,keys:{0:this.pose,[frames]:goal}}:
        this.clips[this.action+'-'+target]
      this.curve=startShape(clip,this.pose,this.action==='takeoff',this.takeoffAge(target,dt),this.puckWeight)
      this.action=target
    }
    if(this.curve){
      const state=advanceShape(this.curve,this.motionStep(dt))
      this.pose=state.pose
      this.puckWeight=state.wrap
      if(state.done)this.curve=null
    }else this.pose=goal
    if(target==='takeoff'){
      const progress=this.t/this.duration
      const lower=ease((progress-.53)/.47)
      // Arms circle out to the sides on a free bounce.
      this.pose={...blend(poses.takeoff,straight,lower),spread:mix(-3,0,lower)+65*Math.sin(pi*lower)}
    }
    this.basePose=this.pose
    // Classify the actual fold, not an early key tap or the landing pose.
    if(this.pose.hip>75){
      if(target==='puck')this.puckTime+=dt
      else if(this.pose.knee>90)this.tuckTime+=dt
      else if(this.pose.knee<30)this.pikeTime+=dt
    }
  }
  get landingShape(){
    const {tuckTime,pikeTime,puckTime}=this
    const longest=Math.max(tuckTime,pikeTime,puckTime)
    if(longest<.04)return this.twistShape||'straight'
    if(longest===puckTime)return 'puck'
    return longest===tuckTime?'tuck':'pike'
  }
  rotationStep(){
    // Launch fixes angular momentum. Redistribute mass during a turn
    // without applying extra torque or steering toward a landing angle.
    return this.spin?this.spin/effectiveInertia(this.inertia(this.pose,this.yaw)):0
  }
  landingFault(){
    return Math.abs(signed(this.angle))>.54?'Rotation unfinished':
      this.pose.hip>30?'Open earlier':''
  }
  advanceRotation(dt,previousTwist){
    const previousAngle=this.angle
    this.angle+=this.rotation*dt
    this.somersaultTwists=sampleSomersaults(this.somersaultTwists,
      previousAngle-this.startAngle,this.angle-this.startAngle,previousTwist,this.twist)
  }
  air(dt){
    dt=Math.min(dt,this.duration-this.t)
    this.t+=dt
    this.x+=this.vx*dt
    const rise=dropDistance(this.support)
    const initial=Math.sqrt(2*this.gravity*(this.peak+rise))
    const height=this.t*(initial-this.gravity*this.t*.5)-rise
    this.h=Math.max(0,height)
    if(rise||this.approach)this.airY=feetHeight+height
    this.v=initial-this.gravity*this.t
    const previousTwist=this.twist
    if(!this.approach){
      this.posture(dt)
      this.turnBody()
      this.rotation=this.rotationStep(dt)
    }
    this.advanceRotation(dt,previousTwist)
    if(this.approach){
      // Brace for contact while the center of mass is still ballistic.
      // Level the rendered torso, keeping the measured rotation for scoring.
      const {begin,time,surface,pose,flat}=this.approach
      const u=ease((this.t-begin)/time)
      this.pose=blend(pose,drops[surface].touch,u)
      this.visualAngle=mix(this.angle,flat,u)
    }
    const overPlatform=this.safetyPlatforms&&this.v<0&&height<=platformTop(this.x)
    if(this.t+1e-9<this.duration&&!overPlatform)return
    const remaining=this.twistRemainingAtLanding()
    if(!remaining){
      this.turns.length=0
      this.twistGoal=this.twist
    }
    if(!this.approach&&!overPlatform){
      this.approach=approachDrop(this)
      if(this.approach){
        this.duration+=this.approach.time
        this.airY=feetHeight
        return
      }
    }
    const to=this.approach?.surface??'feet'
    const fault=remaining>0?'Twist unfinished':this.approach?'':this.landingFault()
    // A failed rotation passes its free trajectory to the fall solver.
    // Only a feet-first landing plants the socks or tests their footprint.
    const hit=to==='feet'&&!fault?this.x+this.sole.dx:this.x
    const miss=overPlatform||Math.abs(hit)>1.93?'Off center':fault
    this.lastTurn=(this.angle-this.startAngle)/tau
    // Left/right stay screen-relative. Front/back describe the athlete's
    // direction at takeoff, even after a half twist changes the facing.
    const direction=!this.lastTurn?'':(this.lastTurn>0)===(this.facing==='right')?'back':'front'
    const shape=this.landingShape
    this.facing=Math.cos(this.yaw)>0?'right':'left'
    const landing={jump:this.count,ok:!miss,reason:miss,peak:this.peak,from:this.support,to,
      flip:Math.abs(this.lastTurn),twist:this.twist,twistShape:this.twistShape,direction,shape,facing:this.facing}
    this.lastLanding=Object.freeze({...landing,skill:saltoName(landing,this.somersaultTwists)})
    this.turns.length=0
    this.twistGoal=this.twist
    if(miss){
      this.notice=miss
      this.phase='miss'
      if(overPlatform)this.airY??=feetHeight+height
      this.fall=new Fall(this)
      return
    }
    this.support=to
    if(to==='feet')this.plantX=hit
    this.approach=this.airY=this.visualAngle=null
    this.startYaw=this.yaw
    this.twistGoal=this.twist=0
    this.contact()
  }
  step(dt=tick){
    this.total+=dt
    if(this.phase==='miss')return this.fall?.advance(dt)
    if(this.hand)this.charge=Math.min(1,this.charge+dt/.316)
    if(this.phase==='ready'&&this.settings.auto)this.contact(true)
    if(this.phase==='bed')this.bed(dt)
    else if(this.phase==='air')this.air(dt)
  }
  advance(seconds,beforeStep){
    if(!Number.isFinite(seconds)||!Number.isFinite(this.settings.speed)||this.settings.speed<=0)
      throw new RangeError('Expected a finite interval and a positive simulation speed')
    // Integrate in real-time quanta so speed changes during contact cannot
    // affect the rebound. Rendering and input can run at arbitrary rates.
    // Preserve fractional physics time even when the active speed changes.
    while(seconds>0){
      const cost=(this.stepSize-this.buffer)/this.timeScale
      if(seconds+1e-10<cost){
        this.buffer+=seconds*this.timeScale
        break
      }
      seconds-=cost
      this.buffer=0
      if(beforeStep)beforeStep(this)
      this.step()
    }
  }
}
