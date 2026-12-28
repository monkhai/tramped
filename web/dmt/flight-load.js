import {poses} from '../flight.js'
import {blendTime} from '../release-flight.js'
import {clamp,smooth} from './course.js'
import {blendRate,loadedRates,openingTime,shapeTime,spinRates} from './rotation.js'

// Archived DMT Trial versions 5–9. New trials use the shared Trampoline
// rotation controller. Lift is the reference vertical speed (m/s). Layout and
// pike scale the arrow and rig rates respectively. Pace stretches the
// half-turn duration at full charge. Turn load is seconds of somersault
// capacity per revolution of yaw, recovery is its decay time in seconds.
// A spotter uses the mount profile because it returns to the bed.
const incline={lift:8.05,layout:1.73,pike:.91,turnLoad:.145,pace:.125,recovery:shapeTime('pike')}
const flat={lift:8.25,layout:1.76,pike:.95,turnLoad:.24,pace:1,recovery:openingTime}
// DMT already accounts for flip effort in the half-turn clock. Use
// the gradual slowdown without also applying Trampoline's layout cost.
export const trialCurve={freeTurns:0,slowdown:.005}

// Take one reference per launch, before bed taps are transferred. Extra
// vertical speed above the nominal block trades off with angular drive.
// The actual release can be weaker, including a release on the rise.
export function flightLoad(g){
  const exit=g.leg==='Dismount',stroke=exit?flat:incline
  const free=spinRates(g.inertia,true)
  const peak=loadedRates(free,g.inertia,1,exit)
  // A little more somersault drive after toe-off. Keep the run, bed
  // impulse, unshaped launch and twist clock independent of this gain.
  const current=g.settings.rotationVersion>=8
  const drive=current&&(exit||g.leg==='Mount')?1.0075:1
  const unit=g.fullSpin*Math.min(1,stroke.lift/g.takeoffSpeed)*drive
  // The flat bed pays the full flip cost in the turn clock. On the
  // incline part of that cost is paid in the tilt during a fast flip.
  const tiltShare=g.settings.rotationVersion>=6?1-stroke.pace:0
  // The early incline set still turns at its original rate. Once the
  // hips have closed, the same straight-legged pike can be held as
  // tightly as on the flat bed. Spotters keep their own entry timing.
  const heldPike=g.leg==='Mount'&&g.settings.rotationVersion>=7?flat.pike:stroke.pike
  // The extra leverage earned in a tight pike also has to be redirected
  // into the twist. Changing keys before the wrap cannot undo that work.
  const pikeLoad=current?heldPike/stroke.pike-1:0
  return {...stroke,unit,free,capacity:unit*peak.tuck,tiltShare,heldPike,pikeLoad}
}

// Use the joints in the current pose, independently of which keys are
// down. The hip closes first in a pike. Bending the knees brings the
// shins in further. An interrupted fold only earns the travel completed.
function leverage(g,load,piked){
  const {rates,basePose:{hip,knee}}=g
  // The initial pull must turn the body as the legs come up. Waiting
  // for half the hip travel makes the ankle path reverse on the incline.
  const fold=1-(1-clamp(hip/poses.pike.hip))**3
  const bend=smooth((knee/poses.tuck.knee-.15)/.85)
  // The block can power one fold. After spending time with knees
  // bent, extending into a pike uses the unassisted pike inertia, and
  // vice versa. A fleeting change spends only part of the leg drive.
  const bent=smooth((g.tuckTime+g.puckTime)/shapeTime('tuck'))
  const scale=load.pike+(load.heldPike-load.pike)*piked
  const pike=blendRate(rates.pike,load.free.pike,bent,rates.inertiaBlend)*scale
  const tuck=blendRate(rates.tuck,load.free.tuck,piked,rates.inertiaBlend)
  return load.layout+(pike-load.layout)*fold+(tuck-pike)*bend
}

// The shared controller requests a signed speed. Only the projection
// left for somersaulting can turn the body. Measure actual yaw this tick
// so queued, separate, quarter and puck turns all spend the same resource.
// Re-align gradually when the arms open, including between short wraps.
export function projectSpin(g,request,dt){
  const load=g.flightLoad
  const turn=g.turns[0]
  // Lean into the new axis during the arm reach instead of switching
  // axes in a single 5 ms step when the first yaw sample arrives.
  const reach=turn?.delay&&g.t<=turn.start+1e-9
    ?smooth(1+(g.t-turn.start)/turn.delay)/(2*turn.cruise):0
  const yawRate=Math.max(reach,Math.abs(g.twist-g.priorTwist)/dt)
  // Approximate the extra work of tilting a fast somersault with the
  // square of the speed gained above layout, relative to full drive.
  // The peak belongs to this takeoff. Opening for the wrap or splitting
  // it across taps cannot erase the work already put into the fold.
  const aboveLayout=Math.abs(g.priorSpin)-load.unit*load.layout
  g.peakFoldSpeed=Math.max(g.peakFoldSpeed,aboveLayout)
  const work=.5*(g.peakFoldSpeed/load.capacity)**2
  const piked=smooth(g.pikeTime/shapeTime('pike'))
  const turnLoad=load.turnLoad*(1+load.tiltShare*work+load.pikeLoad*piked)
  g.tiltLoad=Math.max(turnLoad*yawRate,g.tiltLoad*Math.exp(-dt/load.recovery))
  if(!g.flipped)return request
  const available=load.capacity*Math.max(0,1-g.tiltLoad)
  const body=load.unit*g.blockCharge*leverage(g,load,piked)*g.wrapGain
  const rise=load.unit*(g.rates.tuck-g.rates.neutral)*dt/(.8*blendTime)
  let speed=Math.min(Math.abs(request),body,available,Math.abs(g.priorSpin)+rise)
  // Spread the loss from a tight fold into a high kick-out over the
  // extension. Keep the player’s actual spin and the turn load as limits.
  if(g.kickOut&&g.t-g.kickOut.start<g.kickOut.duration){
    const {start,rate,duration}=g.kickOut
    const line=load.unit*g.blockCharge*load.layout
    const carry=1-smooth((g.t-start)/duration)
    const high=smooth((g.duration-g.t)/duration)
    const held=line+Math.max(0,rate-line)*carry*high
    speed=Math.max(speed,Math.min(held,Math.abs(g.priorSpin),available))
  }
  return Math.sign(request)*speed
}
