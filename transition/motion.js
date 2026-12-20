import {initial,limits} from '../pose/poses.js'

export const fps=60

// Each row sets a timing landmark, in frames. The next seven values are
// percentages of the journey from the source pose to the destination pose.
// The last two columns open the elbows and turn the forearms outward so
// the fingers pass outside the shins before the hands settle into the hold.
// Opening has its own path, so the hands release before the legs accelerate.
const timings={
  // frame, hip, knee, back, head, shoulder, elbow, wrist, spread + twist (degrees)
  'straight-tuck': [24,[
    [ 5, 12, 10,  9, 16, 19,  8,  3, 4,  0],
    [10, 42, 45, 34, 47, 49, 34, 19, 6,  1],
    [15, 76, 80, 68, 78, 78, 66, 51, 6,  3],
    [20, 96, 97, 93, 96, 96, 91, 84, 4,  2]
  ]],
  'tuck-straight': [20,[
    [ 3,  4,  7,  5,  3,  5, 10, 19, 5,  2],
    [ 7, 28, 37, 25, 20, 24, 39, 50, 7,  2],
    [11, 63, 74, 58, 51, 56, 69, 78, 6,  1],
    [16, 93, 97, 92, 88, 89, 94, 96, 4,  0]
  ]],
  'straight-pike': [26,[
    [ 5, 12, 10,  6, 11, 16,  9, 12, 4,  0],
    [10, 39, 37, 26, 39, 45, 33, 40, 8,  2],
    [16, 74, 72, 63, 73, 75, 66, 79, 9,  8],
    [22, 96, 95, 92, 96, 96, 93, 98, 5,  7]
  ]],
  'pike-straight': [22,[
    [ 3,  3,  4,  6,  3,  5,  9,  7, 5,  4],
    [ 8, 29, 32, 36, 24, 27, 36, 39, 9,  6],
    [13, 67, 68, 74, 59, 60, 70, 78, 8,  2],
    [18, 94, 94, 96, 90, 91, 94, 97, 4,  0]
  ]],
  'tuck-pike': [18,[
    [ 3,  5,  5,  4,  2,  7, 10, 12, 5,  6],
    [ 7, 35, 38, 29, 21, 31, 34, 44, 9, 12],
    [11, 72, 77, 64, 57, 68, 66, 80, 9, 12],
    [15, 96, 98, 93, 90, 94, 93, 98, 5,  6]
  ]],
  'pike-tuck': [20,[
    [ 3,  4,  3,  6,  8,  6,  8, 12, 5,  7],
    [ 7, 26, 25, 31, 39, 28, 32, 43, 9, 14],
    [12, 69, 66, 75, 78, 70, 68, 81, 9, 14],
    [16, 93, 92, 95, 96, 94, 92, 97, 5,  6]
  ]],
  // Frame zero is the instant the feet leave the bed. Stay long first,
  // then lead the fold with the shoulders and delay bending the elbows.
  // These are editable animation timings, independent of flight duration.
  'takeoff-tuck': [30,[
    [ 6,  0,  0,  0,  0,  0,  0,  0, 0,  0],
    [12,  2,  2,  1,  4,  8,  0,  0, 3,  0],
    [17, 23, 26, 16, 30, 38,  4,  5, 6,  2],
    [21, 62, 68, 53, 66, 73, 26, 30, 7,  4],
    [26, 95, 97, 90, 96, 96, 82, 85, 4,  2]
  ]],
  'takeoff-pike': [32,[
    [ 6,  0,  0,  0,  0,  0,  0,  0, 0,  0],
    [12,  2,  2,  1,  4,  8,  0,  0, 3,  0],
    [17, 22, 22, 14, 23, 35,  3,  7, 7,  1],
    [22, 60, 60, 47, 63, 70, 22, 42,11,  7],
    [27, 93, 93, 86, 94, 95, 79, 92, 7,  8]
  ]],
  'takeoff-straight': [30,[
    [ 6,  0,  0,  0,  0,  0,  0,  0, 0,  0],
    [12,  0,  0,  0,  0,  7,  0,  0, 4,  0],
    [18,  0,  0,  0,  0, 37, 20, 30,12,  0],
    [23,  0,  0,  0,  0, 77, 75, 80,10,  0],
    [27,  0,  0,  0,  0, 96, 96, 96, 4,  0]
  ]]
}

export const ids=Object.keys(timings)
export const isTakeoff=id=>id.startsWith('takeoff-')

// The takeoff uses the saved straight body line with a fresh overhead reach.
// It isn't a fourth shape and never gets written back to Pose Studio.
export function takeoffPose(straight){
  return {...straight,shoulder:180,spread:-3,shoulderTwist:0,
    elbow:0,elbowSide:0,elbowTwist:0,wrist:0,wristSide:0,wristTwist:0}
}

const channel={
  hip:1, ankle:1, knee:2, lean:3, lumbar:3, middle:3, chest:3, neck:4, shoulder:5, spread:5, elbow:6, wrist:7
}
const joints=Object.keys(limits)

export function makeClip(id,poses=initial) {
  if(!ids.includes(id))throw new RangeError('Unknown transition')
  const [from,to]=id.split('-').map(name=>name==='takeoff'?takeoffPose(poses.straight):poses[name])
  const [frames,rows]=timings[id]
  const keys={0:{...from},[frames]:{...to}}
  for(const row of rows){
    const pose={}
    for(const joint of joints){
      const group=joint.replace(/Side$|Twist$/,'')
      const weight=row[channel[group]]/100
      const [min,max]=limits[joint]
      const reach=joint==='spread'?row[8]:joint==='shoulderTwist'?row[9]:0
      const a=from[joint]+weight*(to[joint]-from[joint])+reach
      pose[joint]=(!weight||from[joint]===to[joint])&&!reach?from[joint]:Math.max(min,Math.min(max,Math.round(a*10)/10))
    }
    keys[row[0]]=pose
  }
  return {id,frames,keys}
}

// A shape-preserving cubic passes through each key at a shared velocity.
// Use the weighted harmonic mean of adjacent slopes for uneven frame spacing.
// Come to rest on a hold, a direction change or either end of the clip.
function tangent(p,q,h,k){
  if(p*q<=0)return 0
  return 3*(h+k)/((h+2*k)/p+(2*h+k)/q)
}

export function sample({keys,frames},frame) {
  if(frame<=0)return {...keys[0]}
  if(frame>=frames)return {...keys[frames]}
  if(Object.hasOwn(keys,frame))return {...keys[frame]}
  // Object.keys lists non-negative integer keys in ascending order.
  const times=Object.keys(keys).map(Number)
  const i=times.findIndex(t=>t>frame)
  const before=times[i-2],start=times[i-1],end=times[i],after=times[i+1]
  const span=end-start,t=(frame-start)/span
  const result={}
  for(const joint of joints){
    const a=keys[start][joint], b=keys[end][joint]
    if(a===b){result[joint]=a;continue}
    const slope=(b-a)/span
    const incoming=before===undefined?0:tangent((a-keys[before][joint])/(start-before),slope,start-before,span)
    const outgoing=after===undefined?0:tangent(slope,(keys[after][joint]-b)/(after-end),span,after-end)
    const value=a+(b-a)*t*t*(3-2*t)+span*t*(1-t)*((1-t)*incoming-t*outgoing)
    result[joint]=Math.max(Math.min(a,b),Math.min(Math.max(a,b),value))
  }
  return result
}
