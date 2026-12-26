import {plantTime, walkTime, hurdleTime, gather, motion} from './hurdle.js'
import {smooth} from '../dmt/course.js'
import {poses,standing} from '../flight.js'

// Metres above the water. Height and lift never pick a rotation.
export const starts = [
  {height:1, spring:true},
  {height:3, spring:true},
  {height:5, spring:false},
  {height:7.5, spring:false},
  {height:10, spring:false}
]
export function startAt(height) {
  return starts.find(start => start.height === Number(height)) ?? starts.at(-1)
}

// The front lip sits at x=0, with the whole surface behind it.
export const springboard = {length:4.8, width:.58, thickness:.072}
export const platform = {length:7.1, width:2.25, thickness:.36}

// The two-foot landing loads the tip. While the diver is on it, solve
// d'' + 2γd' + ω²d = g from the downward speed on return. Positive d is
// down. After separation the lighter board rings freely about zero.
const omega = 8.4, damping = .36
const w = Math.sqrt(omega**2 - damping**2)
export function boardMotion(t, gravity, incoming) {
  const rest = gravity / omega**2
  const wave = (incoming - damping*rest) / w
  const decay = Math.exp(-damping*t), sin = Math.sin(w*t), cos = Math.cos(w*t)
  const offset = decay * (wave*sin - rest*cos)
  return {
    depth:rest + offset,
    speed:decay*w*(wave*cos + rest*sin) - damping*offset
  }
}

// First zero of speed in the loaded spring. Use the same time for the
// marker and the impulse. Timing is in simulation seconds, even in replay.
export function bottomTime(gravity,incoming) {
  return Math.atan2(incoming*w,damping*incoming-gravity)/w
}
// Damping makes the return to the rest height slightly longer than the
// downward stroke. Locate the return from depth and its time derivative.
export function releaseTime(gravity,incoming) {
  let t = 2*bottomTime(gravity,incoming)
  for (let i=0;i<3;i++) {
    const {depth,speed} = boardMotion(t,gravity,incoming)
    t -= depth/speed
  }
  return t
}
export const perfect = .055
// Count from the start of the dip on a platform, or two-foot touchdown
// on a springboard. The timing meter also uses this clock on replay.
export function contactTime(g) {
  if (g.phase === 'ready' || g.phase === 'lean') return g.start.spring ? -walkTime-hurdleTime : 0
  if (g.phase === 'walk') return g.t-walkTime-hurdleTime
  if (g.phase === 'hurdle') return g.t-hurdleTime
  if (g.phase === 'load' || g.phase === 'push') return g.t
  return g.loadTime+g.t
}
export function liftOffset(g) {
  return contactTime(g)-g.bottomTime
}
export function aiming(g) {
  return g.phase === 'lean' || g.phase === 'walk' && g.lockTime == null
}
export function canLift(g) {
  return !g.lift && approaching(g) && !aiming(g)
}
export function canTimePress(g) {
  return aiming(g) || canLift(g)
}
export function approaching(g) {
  return g.phase === 'push' || g.phase === 'walk' || g.phase === 'hurdle' || g.phase === 'load'
}
export function liftAt(offset) {
  const power = 1-smooth((Math.abs(offset)-perfect)/(offset<0 ? .21 : .115))
  return {offset,power}
}

export function freeBoard(t, speed) {
  return -speed / 30 * Math.exp(-5*t) * Math.sin(30*t)
}

// Degrees away from vertical. Rotate the available launch velocity as a
// single vector so aiming farther costs height. The normal settings keep
// the original upward speeds and therefore the same opening timings.
const boardAngle = 23
export const normalAngle = start => start.spring ? boardAngle : 29
export const maxAngle = 45

// One continuous approach. Arrive at the target as the third foot lands,
// then use the remaining knee drive to reach the far end of the range.
// The sweep has the same speed on both sides of the plant.
export function aimAngle(start,t) {
  if (!start.spring) return leanAngle(t)
  if (t <= plantTime) return boardAngle*(t/plantTime)**2
  const u = Math.min(1,(t-plantTime)/(walkTime-plantTime))
  const slope = 2*boardAngle*(walkTime-plantTime)/plantTime
  return boardAngle + (maxAngle-boardAngle)*smooth(u) + slope*u*(1-u)*(1-2*u)
}

// Start from a quiet stance, then rock from one limit to the other.
// This is the direction of the push, not the angle of the diver's spine.
const neutral = 15, firstLean = .96
export const leanPeriod = 2.4
export function leanAngle(t) {
  if (t < firstLean) return neutral+(maxAngle-neutral)*smooth(t/firstLean)
  const degrees = maxAngle*(1+Math.cos(2*Math.PI*(t-firstLean)/leanPeriod))/2
  // Repeated 5 ms additions can put the same 22.5° crossing a few
  // trillionths either side of the whole-degree rounding boundary.
  return Math.round(degrees*1e6)/1e6
}

// Carry the motion at Lock into the first part of the platform dip.
// Only the body follows through. The chosen launch direction stays fixed.
export function weightShift(time, follow=0) {
  const u = follow/.26
  if (u >= 1) return 0
  const degrees = leanAngle(time+follow*(1-u)**2)
  const shift = (degrees-neutral)/(maxAngle-neutral)
  return shift*(1.5-.5*shift)*(1-smooth(u))
}

export function launchVelocity(start, boardSpeed, power, angle, gravity) {
  const rad = Math.PI/180
  const base = start.spring ? 1.65 + boardSpeed : 3.35
  const boost = (start.spring ? 1.32 : .90)*power
  const scale = Math.cos(angle*rad)/Math.cos(normalAngle(start)*rad)
  const v = (base+boost)*scale
  const vx = v*Math.tan(angle*rad)
  return {vx, v, gain:(v*v-(base*scale)**2)/(2*gravity)}
}

// Cantilever displacement, normalized to 1 at the tip and clamped flat
// behind the fulcrum. The renderer and the foot support use the same curve.
export function flex(x) {
  const u = Math.max(0, Math.min(1, 1 + x / 2.8))
  return u*u*(3-u)/2
}

export const streamline = {...poses.takeoff,spread:-11}
export const ready = {...standing,shoulder:177,spread:-7,elbow:1,lean:4,neck:12}
export const pushTime = .70
export const dipTime = .405
// The standing set uses a gymnast's 220° arm drive and 77° knee dip.
// Reverse the arms before the bottom of the squat, then finish the
// ankle extension through toe-off. See the movement references.
export const platformPush = motion([
  [0,ready],
  [115,{hip:5,knee:8,ankle:-3,lean:5,neck:4,shoulder:142,spread:32,elbow:3}],
  [225,{hip:19,knee:31,ankle:-12,lean:12,neck:-6,shoulder:49,spread:50,elbow:5}],
  [340,{hip:39,knee:64,ankle:-25,lean:23,neck:-16,shoulder:-47,spread:15,elbow:6}],
  [dipTime*1000,{hip:46,knee:77,ankle:-31,lean:28,neck:-20,shoulder:-38,spread:10,elbow:10}],
  [505,{hip:39,knee:65,ankle:-26,lean:20,neck:-16,shoulder:39,spread:10,elbow:12}],
  [605,{hip:26.5,knee:47.5,ankle:-21,lean:11,neck:-9,shoulder:132,spread:3,elbow:6}],
  [660,{hip:15.5,knee:28.5,ankle:-11,lean:6,neck:-4,shoulder:158,spread:-3,elbow:4}],
  [680,{hip:10,knee:19.5,ankle:-.5,lean:4,neck:-2,shoulder:166,spread:-6,elbow:3}],
  [700,{hip:4,knee:9,ankle:22,lean:2,neck:-1,shoulder:173,spread:-8,elbow:2}],
  [730,{hip:0,knee:2,ankle:58.5,shoulder:179,spread:-10,elbow:1}],
  [770,streamline]
])

export function platformStance(t, shift) {
  const p = platformPush(t)
  // Rock over flat soles, letting the knees soften. Counter the tilt
  // with the neck so the diver keeps looking ahead through the swing.
  const bend = 3*shift*shift
  p.hip -= 4*shift
  p.knee += bend
  p.ankle -= 4*shift+bend
  p.lean += 14*shift
  p.neck -= 10*shift
  return p
}

// At touchdown the hips and knees have already folded. Extend the hips
// first while keeping the knees soft, then straighten the legs with the
// rising board. Here the ankle channel is the heel lift above the surface.
const recoil = motion([
  [0,{...gather,ankle:5}],
  [110,{hip:35,knee:52,lean:30,neck:-22,shoulder:-28,spread:11,elbow:10}],
  [280,{hip:29,knee:47,lean:21,neck:-17,shoulder:10,spread:14,elbow:14}],
  [500,{hip:23,knee:43,lean:13,neck:-11,shoulder:73,spread:12,elbow:10}],
  [740,{hip:15,knee:28,lean:8,neck:-6,shoulder:139,spread:3,elbow:5}],
  [880,{hip:9,knee:17,ankle:6,lean:4,neck:-3,shoulder:162,spread:-4,elbow:3}],
  [1000,{hip:3,knee:6,ankle:36,lean:1,neck:-1,shoulder:175,spread:-9,elbow:1}],
  [1080,{hip:0,knee:1,ankle:61,shoulder:179,spread:-10,elbow:1}],
  [1160,streamline]
])
export function boardPose(u, depth) {
  const pose = recoil(u)
  // Follow the local slope near the tip until the heels lift.
  const slope = Math.atan(1.5*depth/2.8)*180/Math.PI
  pose.ankle += pose.hip-pose.knee + slope*(1-smooth((u-.74)/.22))
  return pose
}
