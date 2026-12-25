// Metres above the water. A no-arrow dive has a modest forward set.
// These are fixed practice rates in degrees/s, never an in-flight target.
export const starts = [
  {height:1, spring:true, rate:152},
  {height:3, spring:true, rate:126},
  {height:5, spring:false, rate:127},
  {height:7.5, spring:false, rate:110},
  {height:10, spring:false, rate:99}
]
export function startAt(height) {
  return starts.find(start => start.height === Number(height)) ?? starts.at(-1)
}

// A small preliminary hop loads the tip. While the diver is on it, solve
// d'' + 2γd' + ω²d = g from the downward speed on return. Positive d is
// down. After separation the lighter board rings freely about zero.
export const hopSpeed = 2.45
export function boardMotion(t, gravity) {
  const omega = 13, damping = 1.1
  const w = Math.sqrt(omega**2 - damping**2)
  const rest = gravity / omega**2
  const wave = (hopSpeed - damping*rest) / w
  const decay = Math.exp(-damping*t), sin = Math.sin(w*t), cos = Math.cos(w*t)
  const offset = decay * (wave*sin - rest*cos)
  return {
    depth:rest + offset,
    speed:decay*w*(wave*cos + rest*sin) - damping*offset
  }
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
