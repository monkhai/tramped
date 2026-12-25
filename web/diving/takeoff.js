import {walkTime, hurdleTime} from './hurdle.js'
import {smooth} from '../dmt/course.js'

// Metres above the water. A no-arrow dive has a modest forward set.
// The two springboard rates are for a normal and a full-height set.
export const starts = [
  {height:1, spring:true, rate:148, highRate:125},
  {height:3, spring:true, rate:123, highRate:108},
  {height:5, spring:false, rate:127},
  {height:7.5, spring:false, rate:110},
  {height:10, spring:false, rate:99}
]
export function startAt(height) {
  return starts.find(start => start.height === Number(height)) ?? starts.at(-1)
}

// The two-foot landing loads the tip. While the diver is on it, solve
// d'' + 2γd' + ω²d = g from the downward speed on return. Positive d is
// down. After separation the lighter board rings freely about zero.
const omega = 13, damping = 1.1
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
export const perfect = .055
export function liftOffset(g) {
  const untilContact = g.phase === 'walk' ? walkTime+hurdleTime :
    g.phase === 'hurdle' ? hurdleTime : 0
  return g.t-untilContact-g.bottomTime
}
export function canLift(g) {
  return !g.lift && approaching(g)
}
export function approaching(g) {
  return g.phase === 'walk' || g.phase === 'hurdle' || g.phase === 'load'
}
export function liftAt(offset) {
  const power = 1-smooth((Math.abs(offset)-perfect)/(offset<0 ? .21 : .115))
  return {offset,power}
}

export function freeBoard(t, speed) {
  return -speed / 30 * Math.exp(-5*t) * Math.sin(30*t)
}

// Cantilever displacement, normalized to 1 at the tip and clamped flat
// behind the fulcrum. The renderer and the foot support use the same curve.
export function flex(x) {
  const u = Math.max(0, Math.min(1, 1 + x / 2.8))
  return u*u*(3-u)/2
}
