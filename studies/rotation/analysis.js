import {atTime} from './solve.js'
import {bodySampler,moments} from './body.js'
import {gravity} from './contact.js'
import {poses} from './motion.js'

const straight=moments(bodySampler()(poses.straight)).I.elements[8]
const absMax=(frames,key)=>Math.max(...frames.map(f=>Math.abs(f[key])))

// Use equal-height flight for the launch comparison: changing a pose on
// descent can move the first contact in time without changing takeoff.
export function takeoff({o,bottom,launch,peak}) {
  const contactMs=launch.t*1000
  return {
    contactMs, bottomMs:bottom.t*1000, shapeFromToeOffMs:o.close-contactMs,
    momentum:launch.momentum, gain:launch.momentum-o.incoming,
    vertical:launch.velocity.y, horizontal:launch.velocity.x, rise:peak,
    straightTurns:launch.momentum*(2*launch.velocity.y/gravity)/(2*Math.PI*straight)
  }
}

export function outcome({launch,end,frames}){
  return {airMs:end.ms,flipDeg:end.flip-launch.flip,twistRev:end.twist-launch.twist,
    peakTiltDeg:absMax(frames,'tilt'),endTiltDeg:end.tilt,firstTouch:end.part}
}

// Compare trials at the same time. A completed transition matters, so
// sample shifts are explicit and a missing interval stays missing.
export function checkpoints(run){
  const {o}=run
  if(o.middle==='hold')return []
  const mid=o.change+o.duration
  return [
    ['Before',o.change-25],['Middle',mid+o.hold/2],
    ...(o.last==='hold'?[]:[['After',mid+o.hold+o.duration+25]])
  ]
}

export function reading(run,ms) {
  if(ms<run.frames[0].ms||ms>run.end.ms)return null
  const f=atTime(run,ms)
  return {ms:f.ms,flipSpeed:f.rate,sideTorsoSpeed:f.torsoRate,flipDeg:f.flip-run.launch.flip,twistSpeed:f.turns,
    twistRev:f.twist,tiltDeg:f.tilt}
}
