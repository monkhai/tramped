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
// A standing counter-movement. The arms reverse while the hips are
// still descending, pass the knees on the way up and reach long before
// the heels lift. The wrists trail both changes of direction.
export const platformPush = motion([
  [0,ready],
  [115,{hip:5,knee:8,ankle:-3,lean:5,neck:4,shoulder:137,spread:15,elbow:3,wrist:5}],
  [218,{hip:18,knee:30,ankle:-12,lean:11,lumbar:2,neck:-7,shoulder:45,spread:29,elbow:5,wrist:9}],
  [282,{hip:30,knee:49,ankle:-19,lean:16,lumbar:4,neck:-12,shoulder:-14,spread:19,elbow:5,wrist:6}],
  [345,{hip:41,knee:67,ankle:-26,lean:21,lumbar:5,neck:-17,shoulder:-44,spread:10,elbow:6}],
  [dipTime*1000,{hip:46,knee:77,ankle:-31,lean:23,lumbar:5,neck:-20,shoulder:-23,spread:10,elbow:12,wrist:-8}],
  [508,{hip:37,knee:65,ankle:-28,lean:18,lumbar:2,neck:-15,shoulder:73,spread:12,elbow:15,wrist:-10}],
  [590,{hip:27,knee:51,ankle:-24,lean:11,neck:-9,shoulder:142,spread:3,elbow:6,wrist:-5}],
  [650,{hip:18,knee:33,ankle:-15,lean:7,neck:-5,shoulder:161,spread:-4,elbow:4,wrist:-1}],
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

// The set travels through toe-off. A front takes the hands a little
// farther back over the ears before they drive forward, a back releases
// the shoulders the other way. End on the same fully stretched pose for
// every charge so neither the feet nor the flight timing move.
export function armDrive(pose, remaining, direction) {
  const u = Math.max(0,1-remaining/.145)
  if (u <= 0 || u >= 1) return pose
  const sweep = 9.48*u**3*(1-u)*(.22-.78*direction)
  pose.lean -= 2.8*sweep
  pose.neck += 1.4*sweep
  pose.shoulder += 6.8*sweep
  return pose
}

// At touchdown the hips and knees have already folded. The arms sweep
// past the hips on the downstroke and are above the shoulders at maximum
// deflection. The knees extend on the rebound, then the heels peel away.
// Here the ankle channel is the heel lift above the board.
const recoil = motion([
  [0,{...gather,ankle:5}],
  [110,{hip:36,knee:55,lean:30,neck:-22,shoulder:-26,spread:11,elbow:10,wrist:-7}],
  [265,{hip:28,knee:48,lean:20,neck:-16,shoulder:24,spread:15,elbow:15,wrist:-11}],
  [490,{hip:20,knee:42,lean:12,neck:-9,shoulder:114,spread:9,elbow:10,wrist:-6}],
  [700,{hip:14,knee:31,lean:8,neck:-6,shoulder:153,spread:1,elbow:5,wrist:-2}],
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
