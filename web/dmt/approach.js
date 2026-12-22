import {standing,poses} from '../flight.js'
import {start,trackHeight,fromBed,bed,penaltyStart,endBand,clamp,smooth} from './course.js'

export const runSpeed=7.45,acceleration=5.65
export const hurdleSpeed=4.10,hurdleCarry=.91
export const launchHeight=1.02+trackHeight
export const plantPose={...standing,hip:11,knee:14,ankle:15,shoulder:112,spread:8,lean:-3,neck:3}
export function blend(a,b,u){
  const p={}
  for(const k in a)p[k]=a[k]+(b[k]-a[k])*u
  return p
}
// Mark where the descending foot trajectory first/last meets legal webbing.
// This is only a guide. The actual hurdle collides against the slope.
export function releaseWindow(sole,gravity){
  const at=s=>{
    const x=fromBed(s)
    const vy=hurdleSpeed-.005*gravity*.5
    const t=(vy+Math.sqrt(vy*vy-2*gravity*(bed(x)+sole.height-launchHeight)))/gravity
    return x-sole.dx-t*runSpeed*hurdleCarry
  }
  return {early:at(endBand+.045),late:at(penaltyStart-.045)}
}
export const drive={...standing,lean:16,lumbar:4,neck:-13,hip:30,knee:45,shoulder:10,elbow:88}
export const reach={...poses.takeoff,hip:22,knee:32,ankle:38,lean:6,neck:-5,shoulder:67,elbow:27,spread:9}
export function hurdlePose(t){
  return t<.29?blend(drive,reach,smooth(t/.29)):blend(reach,plantPose,smooth((t-.29)/.30))
}
const slow=.97,fast=1.87,slope=(fast-slow)*2*acceleration/runSpeed**2
export function runPhase(x){
  const d=clamp(x-start,0,runSpeed*runSpeed/(2*acceleration))
  // Step length grows with speed. Integrate the reciprocal along the track
  // so the backward sweep remains tied to actual distance, not frame count.
  return .5*(Math.log(1+slope*d/slow)/slope+(x-start-d)/fast)
}

// Step sounds have always used this phase offset. Invert their distance
// clock so the planted foot can stay on the same part of the track even
// as step length increases during acceleration.
const offset=.005
export const stepIndex=x=>Math.floor(2*(runPhase(x)+offset))
export function strikeX(i){
  if(i===0)return start
  const d=runSpeed**2/(2*acceleration)
  const n=2*runPhase(start+d),u=i-2*offset
  return start+(u<n?slow*Math.expm1(u*slope)/slope:d+(u-n)*fast)
}
