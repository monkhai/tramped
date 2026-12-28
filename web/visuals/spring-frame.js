import {MathUtils} from 'three'
import {poses,signed} from '../flight.js'
import {flatAngle} from '../drops.js'
import {SpringFlight} from '../spring-flight.js'
import {flatReach,seatReach} from '../spring-bed.js'
import {blendTime} from '../release-flight.js'
import {armReach,backPose,feetPose,flatApproach} from './contact.js'
import {seatApproach,seatRecovery} from './seat.js'
import {advanceView} from './camera.js'
import {OutBounce} from './out-bounce.js'

const {clamp,lerp,smoothstep}=MathUtils

// Draw the elbows back as the hands pass the waist. The final reach
// across the chest is fitted on the rig, separately from finger curl.
const lowArms={shoulder:-42,shoulderTwist:-25,elbow:130,elbowSide:0,
  wrist:60,wristSide:3,wristTwist:60}
export function twistArms(game,pose){
  const turn=game.turns[0],pull=game.armFold
  const age=game.t-turn.start+turn.delay
  const overhead=turn.entry.shoulder>90&&age<.20
  const puck=turn.shape==='puck'||game.twistPoseChange?clamp(pose.hip/poses.puck.hip,0,1):0
  if(!overhead&&!pull&&!puck)return pose
  const p={...pose}
  const low=1-(1-pull)**2
  if(pull){
    for(const key in lowArms)p[key]=lerp(poses.straight[key],lowArms[key],low)
    p.spread=lerp(poses.puck.spread*puck,4,low)
  }
  if(overhead){
    // Lead with the elbows so the hands drop near the face instead of
    // sweeping a full arm's length forward. Yaw can start on schedule.
    const down=smoothstep(age,0,.13),follow=smoothstep(age,.07,.20)
    const lift=armReach(game)
    const lag=turn.entry.shoulder*lift*(down-follow)*(1-low)
    p.shoulder=lerp(turn.entry.shoulder*lift,pull?p.shoulder:turn.goal.shoulder,down)-.18*lag
    p.spread=lerp(turn.entry.spread*lift,pull?p.spread:poses.puck.spread*puck,down)
    p.elbow+=lag
    p.wrist+=.18*lag
  }
  p.twistPull=pull
  if(puck){
    // Follow the actual hip bend when the puck key changes mid-turn.
    // Sweep around the raised thighs before rotating the forearms in.
    const folded=puck*smoothstep(age,0,blendTime)*smoothstep(turn.end-game.t,0,blendTime)
    const clear=puck*smoothstep(pull,0,.3)*(1-smoothstep(pull,.3,.56))
    p.spread=lerp(p.spread,4,folded)+3*clear
    p.shoulderTwist+=19*clear
  }
  return p
}

// Only visual channels cross a display interval. Keyboard/touch state,
// landing verdicts, the session clock and energy all stay on the live tick.
function geometry(game){
  const {x,h,airY,hullY,angle,yaw,puckWeight=0,phase,support,surface}=game
  const approach=flatApproach(game)
  let pose=phase==='bed'&&support==='feet'?feetPose(game):seatRecovery(game)??backPose(game,approach)
  if(phase==='air'&&game.action==='takeoff'&&game.liftoffSupport==='feet'){
    pose=blendPose(poses.straight,pose,armReach(game))
  }
  if(game.usesCadenceArms&&game.turns.length)pose=twistArms(game,pose)
  // The final tick of a shape blend can be reassigned to a different
  // collision shape on impact. A shorter collision radius is not lift.
  const sin=Math.sin(angle)
  const flat=MathUtils.smoothstep(Math.abs(sin),.60,.88)
  const side=sin*Math.cos(yaw)<0?'front':'back'
  const seatWeight=seatApproach(game)
  let low=flat?lerp(hullY,airY-flatReach(side,angle),flat):hullY
  const folding=phase==='bed'?game.stroke?.foldStart!=null:game.activeShape!=='pike'
  if(seatWeight){
    const reach=seatReach(angle,game.formDirection)
    if(folding){
      // At the start of a last-moment fold the legs are still almost
      // vertical. The changing collision radius must not lift the toes.
      const age=phase==='bed'?game.total-game.stroke.foldStart:game.blendElapsed
      const u=MathUtils.smoothstep(age,0,blendTime)
      low=Math.min(low,airY-lerp(flatReach('open',angle),reach,u))
    }else low=lerp(low,airY-reach,seatWeight)
  }
  const landing=phase==='bed'&&support==='front'
  const frontWeight=smoothstep(game.frontReach??(landing?1:-approach),0,1)
  const tilt=game.frontTilt??(landing?signed(flatAngle('front',yaw)-angle):0)
  const offset=tilt*smoothstep(game.frontProgress??1,0,1)
  const visualAngle=angle+offset
  return {x,h,airY,hullY:low,angle,visualAngle,yaw,puckWeight,seatWeight,frontWeight,
    pose:game.outBounce?.pose??pose,surface,phase,t:game.t,v:game.v,spin:game.spin,
    planted:!!game.outBounce?.bottom}
}

// Check a landing against the moving bed without advancing the live
// controller. Keep the actual flight rules but step without drawing or
// recursively forecasting. Neither forecast runs during a twist.
function previewFlight(state){
  return Object.assign(Object.create(Object.getPrototypeOf(state)),state,{
    dynamics:state.dynamics.checkpoint()(),keys:new Set(state.keys),turns:[],
    curve:state.curve&&{...state.curve},spentArrows:state.spentArrows.slice()
  })
}

// Releasing a pike can produce either seat or feet contact during the
// 100 ms opening. Once, at release, check the remaining blend on a copy.
function opensOnSeat(state){
  if(state.v>=0||state.airY+state.v*blendTime>1.8||state.turns.length)return false
  const copy=previewFlight(state)
  for(let i=0;i<Math.ceil(blendTime/state.stepSize);i++){
    // Keep the live controller's rotation law, skipping the drawing and
    // this same visual prediction on the simulated frames.
    SpringFlight.prototype.step.call(copy)
    if(copy.phase!=='air'||copy.activeShape!=='pike')break
  }
  return copy.phase==='bed'&&copy.support==='seat'
}

// Run once on an open approach. Even a near miss can look like a front
// drop until the last few ticks. Aim to finish just inside compression,
// allowing enough time to turn smoothly after a last-moment opening.
function frontDuration(state){
  const copy=previewFlight(state)
  for(let i=0;i<Math.ceil(.4/state.stepSize)&&copy.phase==='air';i++)SpringFlight.prototype.step.call(copy)
  if(copy.phase!=='bed'||copy.support!=='front')return 0
  return Math.max(.12,copy.total-state.total+.02)
}

// Keep the visual correction across a passive bounce. On a new move
// release just that offset, leaving the player's rotation free to start
// on the first tick. All values live on the replayable simulation clock.
function advanceFront(g,dt){
  const landed=g.phase==='bed'&&g.support==='front'
  const open=g.phase==='air'&&!g.turns.length&&g.nextShape==='open'
  const hold=open&&g.liftoffSupport==='front'&&!g.flipped&&!g.twist&&g.frontProgress===1
  const reach=landed?1:Math.max(0,-flatApproach(g))
  // A late twist or shape input can change the prediction in one tick.
  // Let the arms travel from their current position in either direction.
  g.frontReach=clamp(reach,g.frontReach-dt/(open?.26:blendTime),g.frontReach+dt/.12)
  if(!landed){
    if(!open||hold||g.v>=0)g.frontDuration=null
    else if(g.frontDuration===null&&reach)g.frontDuration=frontDuration(g)
  }
  if(landed||hold||g.frontDuration){
    g.frontProgress=Math.min(1,g.frontProgress+dt/(g.frontDuration||.12))
    g.frontTilt=signed(flatAngle('front',g.yaw)-g.angle)
  }else{
    // If unwinding the offset opposes a new flip, spend at most three
    // quarters of the turn on it (smoothstep's peak slope is 1.5).
    const opposed=g.liftoffSupport==='front'&&g.flipped&&g.frontTilt*g.spin>0
    const rate=opposed?Math.min(1/.32,.5*g.spin/g.frontTilt):1/.32
    g.frontProgress=Math.max(0,g.frontProgress-dt*rate)
  }
}

// A checkpoint can be retained for a late key release. Never recycle a
// mutable spring array under a replay. Pose objects are already immutable.
export class PlayableSpring extends SpringFlight {
  get fraction(){return clamp(this.buffer/this.stepSize,0,1)}
  get cameraDrop(){return lerp(this.lastDrop,this.dropView,this.fraction)}
  get displayHeight(){
    return this.previousFrame&&!this.fall?lerp(this.previousFrame.h,this.h,this.fraction):this.h
  }
  reset(){
    super.reset()
    this.outBounce=null
    this.previousFrame=null
    this.openingToSeat=false
    this.frontDuration=null
    this.frontTilt=this.frontProgress=this.frontReach=0
    this.dropTarget=this.lastDrop=this.dropView=0
  }
  startOutBounce(){
    this.outBounce=new OutBounce(this)
  }
  step(dt=this.stepSize){
    if(this.phase!=='ready'&&!this.fall){
      const frame=geometry(this)
      frame.surface={...frame.surface,heights:frame.surface.heights.slice()}
      this.previousFrame=frame
    }
    const wasPike=this.nextShape==='pike'
    this.lastDrop=this.dropView
    if(this.outBounce?.bottom)this.outBounce.settle(this,dt)
    else{
      super.step(dt)
      this.outBounce?.guide(this)
    }
    advanceView(this,dt)
    advanceFront(this,dt)
    const opening=this.nextShape==='open'||this.nextShape==='straight'
    if(this.phase!=='air'||this.activeShape!=='pike'||!opening)this.openingToSeat=false
    else if(wasPike)this.openingToSeat=opensOnSeat(this)
  }
}

function blendPose(a,b,u){
  if(a===b||u===1)return b
  if(u===0)return a
  const pose={}
  for(const key in b)pose[key]=lerp(a[key]??b[key],b[key],u)
  return pose
}

// The screen samples the two adjacent simulation ticks even if several
// ticks ran since the last draw. Never integrate a fractional physics tick.
export function springFrame(game){
  if(!game.surface||game.fall)return game
  const frame=geometry(game),prev=game.previousFrame
  if(prev){
    const u=game.fraction
    for(const key of ['x','h','airY','hullY','puckWeight','seatWeight','frontWeight','v','spin']){
      frame[key]=lerp(prev[key],frame[key],u)
    }
    frame.t=lerp(prev.phase===frame.phase?prev.t:0,frame.t,u)
    for(const key of ['angle','visualAngle','yaw']){
      const d=frame[key]-prev[key]
      frame[key]=prev[key]+u*Math.atan2(Math.sin(d),Math.cos(d))
    }
    frame.pose=blendPose(prev.pose,frame.pose,u)
    const a=prev.surface.heights,b=frame.surface.heights
    const heights=new Float64Array(b.length)
    for(let i=0;i<b.length;i++)heights[i]=lerp(a[i],b[i],u)
    frame.surface={...frame.surface,heights}
  }
  const {support,action,activeShape,nextShape,turns,liftoffSupport,curve}=game
  return Object.assign(frame,{support,action,activeShape,nextShape,turns,liftoffSupport,curve,cameraDrop:game.cameraDrop})
}
