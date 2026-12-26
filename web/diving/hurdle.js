import {standing} from '../flight.js'
import {sample} from '../../transition/motion.js'
import {footProfile} from '../dmt/landing-motion.js'
import {blend} from '../dmt/approach.js'
import {clamp, smooth} from '../dmt/course.js'

// The two walking steps lead into a longer, faster plant. See the
// approach measurements and joint traces in the Diving guide.
const first = .47, second = .88, plant = 1.26
export {plant as plantTime}
export const walkTime = plant + .30
export const hurdleTime = .74
const start = -3.035
export const footfalls = [-2.435,-1.765,-.91]
const [left,right,power] = footfalls
const rad = Math.PI/180, thigh = .445, shin = .43
const mix = (a,b,t) => a+(b-a)*t

// Use the same shape-preserving curves as the airborne transitions.
// Times are simulation milliseconds. Angles are in the rig's local axes.
export function motion(rows) {
  const keys = Object.fromEntries(rows.map(([ms,p]) => [ms,{...standing,...p}]))
  const frames = rows.at(-1)[0]
  return t => sample({keys,frames},1000*t)
}

const approach = motion([
  [0,    {shoulder:3,elbow:7}],
  [180,  {lean:3,lumbar:1,shoulder:4,elbow:9,leanTwist:1}],
  [470,  {lean:5,lumbar:1,chest:-2,shoulder:3,elbow:9,leanTwist:-3.5}],
  [690,  {lean:3,lumbar:1,chest:-1,shoulder:6,elbow:10,leanTwist:0}],
  [875,  {lean:5,lumbar:2,chest:-2,shoulder:15,elbow:11,leanTwist:3.5}],
  [1030, {lean:8,lumbar:3,chest:-2,shoulder:0,elbow:9,leanTwist:1}],
  [1190, {lean:15,lumbar:5,chest:-3,shoulder:-35,elbow:5,spread:10}],
  [1260, {lean:18,lumbar:6,chest:-3,shoulder:-32,elbow:6,spread:11}],
  [1350, {lean:15,lumbar:4,chest:-2,shoulder:5,elbow:13,spread:10}],
  [1430, {lean:10,shoulder:62,elbow:15,spread:9}],
  [1510, {lean:4,shoulder:129,elbow:7,spread:2}],
  [1595, {lean:1,shoulder:169,elbow:2,spread:-6}],
  [1730, {shoulder:177,elbow:1,spread:-8}],
  [1880, {lean:-2,shoulder:175,elbow:1,spread:-6}],
  // The hands lead the descent as the free leg closes. Keep the
  // downswing in front of the shoulders until the hands pass the hips.
  [1980, {lean:0,shoulder:151,elbow:3,spread:9,wrist:6}],
  [2080, {lean:6,shoulder:91,elbow:6,spread:25,wrist:10}],
  [2150, {lean:14,shoulder:29,elbow:8,spread:31,wrist:8}],
  [2220, {lean:25,shoulder:-22,elbow:6,spread:19,wrist:3}],
  [2300, {lean:34,shoulder:-40,elbow:7,spread:10}]
])
function upper(t) {
  const p = approach(t)
  // Counter the pelvic rotation and keep the diver looking down the board.
  p.lumbarTwist = -1.4*p.leanTwist
  p.chestTwist = -p.leanTwist
  p.neckTwist = 1.4*p.leanTwist
  p.neck = -(p.lean+p.lumbar+p.chest)*.72
  p.wrist -= p.elbow*.45
  return p
}

// Positions and tangents of the pelvis, in metres and metres/second.
// A shared tangent at each heel strike keeps the weight transfer continuous.
const travel = [
  [0,start,0],[.18,-2.984,.69],[first,-2.675,1.38],[second,-2.05,1.80],
  [1.10,-1.58,2.28],[plant,-1.25,1.82],[1.42,-.995,1.34],[walkTime,-.782,1.04]
]
const height = [
  [0,.9467,0],[.20,.939,0],[.45,.908,0],[.665,.937,0],[.87,.897,0],
  [1.035,.936,0],[1.16,.876,-.82],[plant,.824,0]
]
function track(keys,t) {
  const i = keys.findIndex(([at]) => at > t)
  if (i < 0) return keys.at(-1)[1]
  const [start,a,v] = keys[i-1], [end,b,w] = keys[i]
  const span = end-start, u = (t-start)/span
  return mix(a,b,smooth(u)) + span*u*(1-u)*mix(v,-w,u)
}

// For each foot, roll about a stationary sole and spend a short interval
// in double support. In swing the ankle follows its own arc, clearing the
// surface even when the trailing toes are still pointed down.
function foot(sole,at,pitch) {
  const {dx,h} = sole(pitch)
  return {x:at+dx,y:h,pitch}
}
function stride(sole,from,to,u,initial=false) {
  const a = foot(sole,from,initial ? 0 : -46), b = foot(sole,to,9)
  const x = mix(a.x,b.x,smooth(u))
  const peak = initial ? .181 : .231
  const y = u < .29 ? mix(a.y,peak,smooth((u/.29)**(initial ? 1.7 : 1))) : mix(peak,b.y,smooth((u-.29)/.71))
  const pitch = initial ? 9*smooth(u)-26*Math.sin(Math.PI*u)**2 :
    mix(-46,9,smooth((u-.12)/.76))
  return {x,y,pitch}
}
function planted(sole,at,u) {
  return foot(sole,at,9*(1-smooth(u/.18))-46*smooth((u-.47)/.53))
}

// Solve the two fixed-length bones to the ankle in the pelvis frame.
function leg(ankle,x,y,yaw,side) {
  const a = (ankle.x-x-side*.041*Math.sin(yaw))/Math.cos(yaw)
  const b = y-ankle.y
  const knee = Math.acos(clamp((a*a+b*b-thigh*thigh-shin*shin)/(2*thigh*shin),-1,1))
  const hip = Math.atan2(a,b)+Math.atan2(shin*Math.sin(knee),thigh+shin*Math.cos(knee))
  return {hip:hip/rad,knee:knee/rad,ankle:(hip-knee)/rad-ankle.pitch}
}

// Flexion of the power leg levels off for the first 160 ms of contact.
// Its extension continues into the hurdle instead of snapping straight.
const extension = motion([
  [0,   {knee:40,ankle:-9}],
  [65,  {knee:47,ankle:0}],
  [155, {knee:48,ankle:0}],
  [215, {knee:40,ankle:7}],
  [265, {knee:22,ankle:33}],
  [300, {knee:9,ankle:54}],
  [370, {knee:0,ankle:66}]
])
const drive = motion([
  [0,   {hip:-5,knee:57,ankle:-21}],
  [38,  {hip:-10,knee:54,ankle:-15}],
  [103, {hip:8,knee:84,ankle:-10}],
  [165, {hip:43,knee:105,ankle:11}],
  [250, {hip:78,knee:97,ankle:44}],
  [350, {hip:94,knee:91,ankle:60}],
  [425, {hip:92,knee:89,ankle:62}],
  [545, {hip:49,knee:50,ankle:65}],
  [655, {hip:6,knee:7,ankle:65}],
  [725, {hip:0,knee:0,ankle:65}]
])
const angles = ({hip,knee,ankle}) => ({hip,knee,ankle})
const depression = .26
export const releaseSpeed = depression*Math.PI*1.35/.30
export function walk(time, meter) {
  const sole = footProfile(meter)
  const t = clamp(time,0,walkTime), p = upper(t)
  const x = track(travel,t), yaw = p.leanTwist*rad
  const u = t-plant
  const front = extension(u)
  const contact = foot(sole,power,-front.ankle)
  const reach = thigh**2+shin**2+2*thigh*shin*Math.cos(front.knee*rad)
  const low = contact.y + Math.sqrt(Math.max(0,reach-(contact.x-x)**2))
  const y = mix(track(height,t),low,smooth(1+u/.06))
  const near = t < first+.065 ? foot(sole,start,-46*smooth((t-.25)/.285)) :
    t < second ? stride(sole,start,right,(t-first-.065)/(second-first-.065)) :
    planted(sole,right,clamp((t-second)/(plant+.045-second)))
  const far = t < first ? stride(sole,start,left,t/first,true) :
    t < second+.07 ? planted(sole,left,(t-first)/(second+.07-first)) :
    t < plant ? stride(sole,left,power,(t-second-.07)/(plant-second-.07)) : contact
  const lead = leg(near,x,y,yaw,1)
  const support = leg(far,x,y,yaw,-1)
  // The elbows trail the arm swing through each change of direction.
  const swing = Math.PI*(t-first-.025)/(second-first)
  const weight = smooth(t/.34)*(1-smooth((t-.77)/.33))
  const arm = (limb,side) => ({...limb,
    shoulder:p.shoulder+side*17*Math.cos(swing)*weight,
    elbow:p.elbow+side*5*Math.cos(swing-.42)*weight})
  // Free the rear foot while the ankle is still within reach. Keeping
  // the plant target any longer briefly straightens the knee at its limit.
  const active = blend(lead,angles(drive(u)),smooth(u/.07))
  const stridePose = {weight:1,near:arm(active,1),far:arm(support,-1)}
  const depth = u > 0 ? depression*Math.sin(Math.PI*(u/.30)**1.35) :
    t > second ? .028*Math.sin(Math.PI*(t-second)/(plant-second))**2 :
    t > first ? .012*Math.sin(Math.PI*(t-first)/(second-first))**2 : 0
  return {x,foot:t<first ? start : t<second ? left : t<plant ? right : power,
    depth,pose:p,stride:stridePose}
}

// The leading knee and trailing leg meet near the apex. Both feet then
// flatten as the hips and knees close before touching the springboard.
const descent = motion([
  [0,   {hip:0,knee:0,ankle:65}],
  [425, {hip:0,knee:0,ankle:65}],
  [525, {hip:8,knee:8,ankle:51}],
  [625, {hip:23,knee:34,ankle:20}],
  [700, {hip:35,knee:53,ankle:-6}],
  [740, {hip:39,knee:58,ankle:-14}]
])
export const gather = {...upper(walkTime+hurdleTime),...angles(descent(hurdleTime))}
export function hurdle(from,t) {
  t = clamp(t,0,hurdleTime)
  const pose = upper(walkTime+t)
  const pair = angles(descent(t))
  const rise = extension(.30+t)
  const hip = from.stride.far.hip*(1-smooth(t/.075))
  const trail = {hip,knee:rise.knee,ankle:hip-rise.knee+rise.ankle}
  const side = leg => ({...leg,shoulder:pose.shoulder,elbow:pose.elbow})
  const near = blend(angles(drive(.30+t)),pair,smooth((t-.30)/.15))
  const far = blend(trail,pair,smooth((t-.09)/.13))
  return {pose,stride:{weight:1,near:side(near),far:side(far)}}
}
