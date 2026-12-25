import {standing} from '../flight.js'
import {footProfile} from '../dmt/landing-motion.js'
import {blend} from '../dmt/approach.js'
import {clamp, smooth} from '../dmt/course.js'

// Heel strikes, in seconds and metres relative to the tip. The last
// support is the far foot. The near knee drives into the hurdle.
const steps = [[0,-2.92],[.42,-2.23],[.80,-1.65],[1.16,-1.10]]
export const walkTime = 1.44
export const hurdleTime = .5
const rad = Math.PI/180, thigh = .445, shin = .43
const mix = (a,b,t) => a+(b-a)*t

// Roll the heel up over a fixed contact patch, then solve both bones to
// the ankle. Use the same sole profile as the game's other approach.
function leg(sole, x, y, pitch, lift=0) {
  const {dx,h} = sole(pitch)
  const a = x+dx, b = y-h-lift
  const knee = Math.acos(clamp((a*a+b*b-thigh*thigh-shin*shin)/(2*thigh*shin),-1,1))
  const hip = Math.atan2(a,b)+Math.atan2(shin*Math.sin(knee),thigh+shin*Math.cos(knee))
  return {hip:hip/rad, knee:knee/rad, ankle:(hip-knee)/rad-pitch}
}

export function walk(time, meter) {
  const sole = footProfile(meter)
  const t = clamp(time,0,walkTime)
  const i = steps.findLastIndex(([at]) => at <= t+1e-9)
  const [at, foot] = steps[i], next = steps[i+1]
  const u = clamp((t-at)/((next?.[0] ?? walkTime)-at))
  const x = steps[0][1] + 1.5*(t < .24 ? t*t/.48 : t-.12)
  const start = smooth(t/.24)
  const dip = .889 + .049*Math.sin(Math.PI*u)**2
  const y = next ? mix(thigh+shin+sole(0).h, dip, start) :
    .889 - .046*Math.sin(Math.PI*u) + .19*u**3
  const heel = i ? 5*(1-smooth(u/.23)) : 0
  const pitch = heel - (next ? 43 : 61)*smooth((u-.42)/.58)
  const support = leg(sole,foot-x,y,pitch)
  let swing
  const from = steps[Math.max(0,i-1)][1]
  if (next) {
    const lift = Math.sin(Math.PI*u)**2
    const angle = mix(i ? -43 : 0,5,smooth(u)) - 26*lift
    swing = leg(sole,mix(from,next[1],smooth(u))-x,y,angle,(i ? .09 : .055)*lift)
  } else {
    // Leave the toe behind briefly, then fold the heel under the thigh
    // as both arms accelerate upward into the one-legged takeoff.
    const trail = leg(sole,from-x,y,-43-24*smooth(u/.4),.16*smooth(u/.55))
    swing = blend(trail,{hip:84,knee:96,ankle:52},smooth(u))
  }
  const drive = smooth((t-steps[3][0]-.035)/.29)
  const gather = smooth((t-.86)/.3)
  const sway = -Math.cos(Math.PI*(i+u))*start*(1-gather)
  const lean = 6*start + 7*gather - 12*drive
  const pose = {...standing,lean,neck:-lean,spread:7+4*gather,
    shoulder:mix(3,-45,gather)+166*drive,elbow:7+10*Math.sin(Math.PI*drive)}
  function arm(leg,s) {
    return {...leg,shoulder:pose.shoulder+21*s*sway,elbow:pose.elbow+8*Math.max(0,s*sway)}
  }
  const stride = {weight:1, near:arm(i%2 ? swing : support,1), far:arm(i%2 ? support : swing,-1)}
  const depth = (next ? .012*i : .083)*Math.sin(Math.PI*u)**2
  return {x, foot, depth, pose, stride}
}

export const gather = {...standing,hip:6,knee:9,ankle:39,lean:5,neck:-5,
  shoulder:-42,spread:12,elbow:6}
const peak = {...standing,shoulder:178,elbow:1,spread:-8,ankle:65}
// One arm circle. Reach up with the high knee, sweep out to the sides
// and back, then gather the pointed feet for the two-foot board contact.
export function hurdle(from, t) {
  const u = clamp(t/hurdleTime)
  const rise = smooth(u/.34), land = smooth((u-.34)/.66)
  const pose = u < .34 ? blend(from.pose,peak,rise) : blend(peak,gather,land)
  pose.spread += 82*Math.sin(Math.PI*land)
  const drive = {hip:94,knee:91,ankle:60}
  const near = blend(drive,{hip:pose.hip,knee:pose.knee,ankle:pose.ankle},smooth((u-.28)/.67))
  const side = (initial, leg) => ({
    hip:mix(initial.hip,leg.hip,rise),knee:mix(initial.knee,leg.knee,rise),
    ankle:mix(initial.ankle,leg.ankle,rise),shoulder:pose.shoulder,elbow:pose.elbow
  })
  return {pose,stride:{weight:1,near:side(from.stride.near,near),far:side(from.stride.far,pose)}}
}
