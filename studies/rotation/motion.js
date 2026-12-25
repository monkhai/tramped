import straight from '../../design/poses/straight.json' with {type:'json'}
import pike from '../../design/poses/pike.json' with {type:'json'}
import tuck from '../../design/poses/tuck.json' with {type:'json'}
import {puck} from '../../web/puck.js'

export const poses = {
  straight, pike, tuck, puck
}
const keys=[...Object.keys(straight),'sweep']
export const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
export function ramp(t,start,duration) {
  const f=clamp((t-start)/duration,0,1)
  return f*f*f*(10+f*(6*f-15))
}
export function blend(from,to,s) {
  if(s===0)return from
  if(s===1)return to
  const p={}
  for(const key of keys)p[key]=(from[key]??0)*(1-s)+(to[key]??0)*s
  return p
}

// Timing here is measured from touchdown. A close command can start
// while the bed is still loaded. Release is detected by the solver.
export function drivePose(ms,o) {
  const load=ramp(ms,0,137)
  const push=ramp(ms,o.push,143)
  const flex=load*(1-push)
  const knee=44*flex
  const hip=20*flex
  return {...straight,hip,knee,ankle:hip-knee+73*ramp(ms,o.push+44,120),
    lumbar:14*flex, middle:5*flex, chest:3*flex, neck:-8*flex,
    shoulder:20+151*ramp(ms,o.push-92,245),spread:6,elbow:8-5*push}
}

export function poseAtDepth(name,depth) {
  if(name==='straight')return straight
  return blend(straight,poses[name],depth/100)
}

// The initial shape is scheduled from first contact, so advancing it can
// actually change the torque on the bed. Later commands use measured toe-off.
export function initialPose(ms,o) {
  return blend(drivePose(ms,o),poseAtDepth(o.first,o.depth),ramp(ms,o.close,o.duration))
}

// Open out to both arms spread, sweep them in the same global direction,
// then reverse that sweep before returning to the final pose. No prescribed
// twist angle, twist rate or shape change impulse.
export function flightPose(ms,launch,o) {
  const first=initialPose(launch+ms,o)
  if(ms<=o.change || o.middle==='hold')return first
  const u=ms-o.change
  const elapsed=u-o.duration
  let middle=poseAtDepth(o.middle,o.depth)
  if(o.arms!=='rest'){
    const s=ramp(elapsed,0,150)*(1-ramp(elapsed,o.hold-150,150))
    middle={...middle, shoulder:0, spread:80, elbow:3, elbowSide:0, shoulderTwist:0,
      wrist:0, wristSide:0, wristTwist:0, sweep:o.sweep*s}
    if(o.arms==='wrap'){
      const pull=ramp(elapsed,150,270)*(1-ramp(elapsed,o.hold-420,270))
      const wrapped={...middle,shoulder:7,spread:4,shoulderTwist:-9,elbow:146,
        elbowSide:-14,wrist:12,wristSide:0,wristTwist:40,sweep:0}
      middle=blend(middle,wrapped,pull)
    }
  }
  const pose=blend(first,middle,ramp(u,0,o.duration))
  return o.last==='hold'?pose:blend(pose,poseAtDepth(o.last,o.depth),ramp(elapsed,o.hold,o.duration))
}
