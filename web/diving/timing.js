import {walkTime, hurdleTime} from './hurdle.js'
import {dipTime, leanAngle, liftOffset, maxAngle, normalAngle, perfect} from './takeoff.js'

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
export function aimMeter(s, speed=1) {
  const target = normalAngle(s.start)
  function at(angle) {
    const delta = angle-target
    const end = delta < 0 ? target : maxAngle-target
    return .5 + delta/maxAngle + Math.sign(delta)*(.5-end/maxAngle)*(delta/end)**2
  }
  const angle = leanAngle(s.t)
  const half = aimRange+.5
  const crossing = (target-angle)*(target-leanAngle(s.t+lead*speed)) <= 0
  const near = Math.abs(target-leanAngle(s.t+warning*speed)) <= half
  return {position:at(angle), left:at(target-half), right:at(target+half),
    inside:onTarget(s), target, forward:leanAngle(s.t+.005) >= angle, incoming:crossing || near}
}

// The return stroke follows the walk to the top of the hurdle, then
// accelerates down with the athlete. On a platform it follows the dip.
export function liftMeter(s, speed=1) {
  function at(offset) {
    if (!s.start.spring || offset >= 0) return .5-offset/(2*dipTime)
    const descent = hurdleTime/2+s.bottomTime
    const u = 1+offset/descent
    if (u < 0) return .9-.1*(offset+descent)/(walkTime+hurdleTime/2)
    return .9-.4*u*u
  }
  const offset = s.lift?.offset ?? (s.phase === 'air' ? s.loadTime-s.bottomTime : liftOffset(s))
  return {position:at(offset), left:at(perfect), right:at(-perfect), inside:Math.abs(offset)<=perfect,
    forward:false, incoming:incoming(-offset,perfect,speed)}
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
