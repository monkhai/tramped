import {MathUtils} from 'three'
import {fps,makeClip} from '../../transition/motion.js'
import {poses} from '../flight.js'
import {blendTime,releaseTick} from '../release-flight.js'
import {advanceShape,startShape} from '../shape-motion.js'
import {feetPose} from '../visuals/contact.js'

const {DEG2RAD,lerp,smoothstep}=MathUtils
const swingTime=.150
const pitch=p=>p.lean+p.lumbar+p.middle+p.chest

// Integrate a constant-speed middle with short linear speed ramps. The
// hands start and finish at rest without racing through shoulder height.
function sweep(t){
  const ramp=.15
  if(t<ramp)return t*t/(2*ramp*(1-ramp))
  if(t>1-ramp)return 1-(1-t)**2/(2*ramp*(1-ramp))
  return (t-ramp/2)/(1-ramp)
}

function swing(p,frame,weight){
  const {stroke,time,phase}=frame
  const age=time-stroke.time
  if(!(age>0&&age<swingTime-1e-9))return p
  // A tap just after liftoff starts preparation on the next tick. Keep
  // the remainder of the swing through that tap, never into active yaw.
  const turn=frame.turns?.[0]
  if(turn&&!(phase==='air'&&frame.t<turn.start))return p
  // Short coasting bounces already scale down the overhead reach. Start
  // this fit only above armReach's full-extension threshold.
  weight*=smoothstep(stroke.entry-stroke.low,.65,.75)
  // A quick release can precede the end of the swing. Finish the same
  // arc across liftoff, easing out from full weight at flight time zero.
  if(phase==='air')weight*=1-smoothstep(frame.t,0,.035)
  if(!weight)return p

  const low=feetPose({stroke,total:stroke.time}),high=poses.takeoff
  // Keep any shape the player has already started on release. Carry only
  // the remaining difference from an ordinary overhead extension.
  const base=phase==='air'?feetPose({stroke,total:time}):p
  const u=sweep(age/swingTime),bend=Math.sin(Math.PI*u)**2,flex=12*bend
  // Follow the shoulder in the plane of the jump. Cancel the trunk's
  // own extension and most of the extra forearm reach as the elbow bends.
  const shoulder=pitch(base)+lerp(low.shoulder-pitch(low),high.shoulder,u)-.56*flex
  const mix=(key,add=0)=>p[key]+weight*(lerp(low[key],high[key],u)+add-base[key])
  return {...p,shoulder:p.shoulder+weight*(shoulder-base.shoulder),spread:mix('spread'),
    elbow:mix('elbow',flex),wrist:mix('wrist',-10*bend)}
}

const fadeSight=progress=>1-smoothstep(progress,0,.65)

// A pike replaces the layout clip but keeps its last pose. On the free
// return both shoulder travel and remaining elbow bend scale with the
// starting reach. Their ratio, rounded for floating-point noise, identifies
// the layout tick independently of where the athlete started the reach.
// Sample the fade once so a seek needs no previous draw or player state.
const armRatio=p=>Math.round(1e6*(poses.straight.elbow-p.elbow)/p.shoulder)
const layoutSight=new Map()
{
  const id='takeoff-straight'
  const clip=(typeof __CLIPS__!=='undefined'&&__CLIPS__[id])||makeClip(id,poses)
  const c=startShape(clip,poses.takeoff,true,clip.frames/fps,0)
  const dt=releaseTick*(clip.frames-c.offset)/fps/blendTime
  for(let t=releaseTick;t<blendTime;t+=releaseTick){
    const {pose}=advanceShape(c,dt)
    const gaze=fadeSight(1-pose.shoulder/poses.takeoff.shoulder)
    if(!gaze)break
    layoutSight.set(armRatio(pose),gaze)
  }
}

// A late input can start a fold or twist on the way down. Hand the head
// back to the authored pose during preparation, before the turn or grip.
function sight(p,frame){
  if(!frame.count||frame.activeShape!=='open')return 0
  const turn=frame.turns?.[0]
  if(turn){
    if(!turn.entry?.shoulder||turn.entry.hip||!turn.delay)return 0
    return 1-smoothstep(frame.t-turn.start+turn.delay,0,Math.min(.065,turn.delay))
  }
  if(frame.action==='takeoff')return 1
  const c=frame.curve
  if(!c?.pose?.shoulder||c.pose.hip)return 0
  // Use interpolated joints here. The curve clock itself is a whole tick.
  const hip=c.clip.keys[c.clip.frames].hip
  const progress=hip?p.hip/hip:1-p.shoulder/c.pose.shoulder
  const start=c.clip.id==='straight-pike'?(layoutSight.get(armRatio(c.pose))??0):1
  return start*fadeSight(progress)
}

// The free arm circle reaches 63.5° spread at shoulder height. Sweeping
// both angles independently puts a 5 cm notch in the hand's forward arc.
// Round that corner with 2° more width on either side and 5° less at the
// widest point. Both arms keep the same beat and finish at the sides.
function spreadCorrection(p,frame){
  if(frame.phase!=='air'||!frame.count||p.twistPull||
     !(frame.h>.15&&p.spread>0&&p.shoulder>0&&p.shoulder<180))return 0
  const turn=frame.turns?.[0]
  if(turn&&!(turn.delay>0&&frame.t<turn.start))return 0
  // An interrupted layout can go straight to a held shape on the next
  // tick. Follow the interpolated joints through that last interval.
  // The fitted fingers can start closing above 24° of elbow bend.
  const puck=frame.action==='puck'&&!turn
  const free=(1-smoothstep(p.elbow,3,24))*(puck?1:1-smoothstep(Math.max(p.hip,p.knee),0,55))
  const beforeTurn=turn?smoothstep(turn.start-frame.t,0,Math.min(.010,turn.delay)):1
  const beforeSeat=1-smoothstep(p.seatTouch??0,0,.1)
  const weight=free*beforeTurn*beforeSeat*smoothstep(-frame.v,0,1)*
    smoothstep(frame.stroke.entry-frame.stroke.low,.65,.75)
  if(!weight)return 0
  // An unwrapped puck keeps 14° of spread per arm. If it replaces a
  // layout, carry that width in with the knees instead of flaring out.
  const wide=65,apart=puck?poses.puck.spread*p.knee/poses.puck.knee:0
  if(p.spread<=apart)return 0
  // A layout can carry the entire width of the arm circle into the last
  // two ticks of a 100 ms clip. Invert Flight.posture's 65° sine arc to
  // find where that width would start closing. Join it at zero lateral
  // speed and follow the shoulder even after the clip metadata clears.
  const limit=Math.asin(Math.min(1,(p.spread-apart)/wide))
  const u=Math.min(1,p.shoulder*DEG2RAD/limit)
  // Once the shape changes, only finish closing excess width on the
  // final interpolation interval. Leave held shapes and exits alone.
  if(frame.activeShape!=='open'&&(frame.curve||u===1))return 0
  const spread=u===1?p.spread:lerp(apart,p.spread,Math.sin(u*Math.PI/2))
  // Keep a late tap that will reach the bed mid-clip on its original
  // path. The arms decelerate to rest, so remaining time scales with
  // the square root of remaining travel. Fading on height alone would
  // reopen the arms just before touchdown.
  const remaining=blendTime*Math.sqrt(u)
  const room=smoothstep(frame.h+frame.v*remaining,.15,.37)
  // Only round a broad circle. Keep the narrow approach to a seat
  // unchanged even before the first nonzero seat weight arrives.
  const q=(spread/wide)**2
  const round=smoothstep(p.spread,33,44)*q*(12-18*q)
  return weight*room*(spread-p.spread+round)
}

// Only the drawn upper body changes. Keep the original pose for the mass
// centre and support readings. Every value comes from the sampled frame,
// so skipping frames or scrubbing backwards cannot build up a correction.
export function reach(pose,frame){
  const {phase,stroke}=frame
  if(!frame.surface||!Number.isFinite(frame.time)||!stroke?.touch||
     (phase!=='bed'&&phase!=='air')||frame.firstDrop||frame.finishing||frame.planted||
     frame.fall||pose.sit||frame.puckWeight||
     frame.support!=='feet'||frame.liftoffSupport!=='feet'||stroke.support!=='feet'||
     stroke.foldStart!=null)return pose
  // A pike tapped on descent begins the seat approach at a tiny positive
  // weight. Let the gaze and any interrupted layout fade with that fold.
  if((frame.seatWeight||pose.seatTouch)&&!(phase==='air'&&frame.action==='pike'&&frame.curve))return pose
  // Keep a partly closed arrival out of the fit for the whole contact.
  // During descent stroke still describes the previous landing.
  const upright=smoothstep(Math.cos(frame.angle),.96,.997)
  if(!upright)return pose
  const {hip,knee}=stroke.touch
  const entry=1-smoothstep(Math.max(Math.abs(hip),Math.abs(knee)),2,18)
  const arms=swing(pose,frame,upright*entry)
  const down=smoothstep(-frame.v,0,4)
  const load=phase==='bed'?smoothstep(pose.knee,3,35):0
  if(!down&&!load)return arms
  // The spring may briefly rotate a straight body just before confirming
  // touchdown. The last free-flight rate is stable on both sides of it.
  const stable=upright*(1-smoothstep(Math.abs(frame.incomingSpin),.12,.6))
  const aim=(down+load*(1-down))*stable*(phase==='bed'?entry:1)*sight(pose,frame)
  const spread=stable*spreadCorrection(pose,frame)
  if(!aim&&!spread)return arms
  return {...arms,spread:arms.spread+spread,neck:arms.neck+8*aim}
}
