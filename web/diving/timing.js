import {walkTime, hurdleTime} from './hurdle.js'
import {aimAngle, dipTime, liftOffset, maxAngle, normalAngle, perfect} from './takeoff.js'
import {smooth} from '../dmt/course.js'

// Anticipate the centre in wall time. In slow practice a green band
// can last longer than the lead, so warn before its leading edge too.
const lead = .22, warning = .09
function incoming(until, halfWidth, speed) {
  return until > 0 && (until <= lead*speed || until-halfWidth <= warning*speed)
}

const aimRange = 3
export function onTarget(s) {
  return Math.abs(s.takeoffAngle-normalAngle(s.start)) <= aimRange
}

// Keep the target in one place. Give each end of the angle scale its
// full travel while keeping the needle speed continuous through centre.
function position(angle,target) {
  const delta = angle-target
  const end = delta < 0 ? target : maxAngle-target
  return .5 + delta/maxAngle + Math.sign(delta)*(.5-end/maxAngle)*(delta/end)**2
}
export function aimMeter(s, speed=1) {
  const target = normalAngle(s.start)
  const at = dt => aimAngle(s.start,(s.lockTime ?? s.t)+dt)
  const angle = at(0)
  const half = aimRange+.5
  const crossing = (target-angle)*(target-at(lead*speed)) <= 0
  const near = Math.abs(target-at(warning*speed)) <= half
  return {position:position(angle,target), left:position(target-half,target), right:position(target+half,target),
    inside:onTarget(s), target, forward:at(.005) >= angle, incoming:crossing || near}
}

// Hold the plant result for a beat, then carry the marker from the
// chosen angle to the top of the hurdle. The return follows the diver.
const feedback = .2
export function showingPlant(s) {
  return s.start.spring && !s.lift && s.lockTime != null &&
    (s.phase === 'walk' && s.t < s.lockTime+feedback ||
     s.phase === 'hurdle' && walkTime+s.t < s.lockTime+feedback)
}
export function liftMeter(s, speed=1) {
  const descent = hurdleTime/2+s.bottomTime
  function at(offset) {
    if (!s.start.spring || offset >= 0) return .5-offset/(2*dipTime)
    const u = 1+offset/descent
    if (u < 0) {
      const rise = walkTime+hurdleTime/2-s.lockTime-feedback
      const plant = position(aimAngle(s.start,s.lockTime),normalAngle(s.start))
      return 1+(plant-1)*smooth(-(offset+descent)/rise)
    }
    return 1-.5*u*u
  }
  const offset = s.lift?.offset ?? (s.phase === 'air' ? s.loadTime-s.bottomTime : liftOffset(s))
  const rising = s.start.spring && offset < -descent
  return {position:at(offset), left:at(perfect), right:at(-perfect), inside:Math.abs(offset)<=perfect,
    forward:rising, rising, incoming:incoming(-offset,perfect,speed)}
}

// Equivalent time at the extra folded rate while the opening clip plays,
// then minimum time to extend the arms. Measured in simulation seconds
// from the pose transitions. Neither value is used to drive the athlete.
const opening = {
  tuck:     {carry:.053, reach:.190},
  pike:     {carry:.059, reach:.185},
  puck:     {carry:.066, reach:.160},
  straight: {carry:.065, reach:.120}
}
const degrees = 180/Math.PI
// Allow a margin inside the judge's 20° for the difference in water
// contact time when the hands are tilted away from vertical.
const tolerance = 15
const nextEntry = roll => 180+360*Math.ceil((roll-180)/360)

// Where would the diver be at the water if the player let go right now?
// The hands reach the surface at entryAt for a vertical entry. A steady
// hold adds (folded rate - open rate) for each extra second until release.
export function forecast(g, previous) {
  if (g.phase !== 'air' || !g.spin || g.turns.length || g.curve || g.armFold) return
  const shape = g.heldShape
  if (!shape || g.activeShape !== shape || g.action !== shape) return
  const {carry, reach} = opening[shape]
  const time = g.entryAt-g.t
  const rate = Math.abs(g.spin)*degrees
  const extra = Math.abs(g.rotation)*degrees-rate
  if (!(time >= reach) || extra <= 0) return
  const roll = Math.abs(g.angle)*degrees + time*rate + extra*carry
  const last = roll + extra*(time-reach)
  // A fast tuck on 5 m can already be in a 1½ window on the first
  // settled tick. Only offer passes with a visible run-up. Carry that
  // decision with the frame until the next shape change or twist.
  const first = previous?.shape === shape ? previous.first : nextEntry(roll+extra*.14)
  return {roll,last,shape,extra,first}
}

// Each return through the centre corresponds to another half-integer
// somersault. Leave the later openings available to a player who holds.
export function openingMeter({roll,last,extra,first}, released=false, speed=1) {
  // On release keep the closest pass, even if it just went by.
  const nearest = 180+360*Math.floor(roll/360)
  const target = released ? nearest : Math.max(first,nextEntry(roll-tolerance))
  if (target < first || target > last) return
  // Travel at a steady rate through the target so the player can
  // anticipate it, even when there are only a few frames in the band.
  const radius = tolerance/360
  // Wait at the end of the rail before the first pass. Showing the
  // outgoing part of a skipped window looks like an immediate miss.
  const travel = Math.max(first-180,roll)
  const until = (target-roll)/extra
  return {position:1-Math.abs(travel%720/360-1), forward:travel%720<360,
    left:.5-radius, right:.5+radius, inside:Math.abs(roll-target)<=tolerance,
    target, another:target+360<=last, approaching:target-roll<=180,
    until, incoming:incoming(until,tolerance/extra,speed)}
}
