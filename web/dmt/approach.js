import {standing,poses} from '../flight.js'
import {start,trackHeight,fromBed,bed,penaltyStart,endBand,clamp,smooth} from './course.js'

export const runSpeed=7.45,acceleration=5.65
export const hurdleSpeed=4.10,hurdleCarry=.91
export const launchHeight=1.02+trackHeight
export const plantPose={...standing,hip:12,knee:15,ankle:12,shoulder:140,spread:8,lean:1}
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
export const reach={...poses.takeoff,hip:21,knee:24,ankle:28,lean:4,shoulder:172,spread:5}
export function hurdlePose(t){
  return t<.29?blend(drive,reach,smooth(t/.29)):blend(reach,plantPose,smooth((t-.29)/.21))
}
export function runPhase(x){
  const d=clamp(x-start,0,runSpeed*runSpeed/(2*acceleration))
  // Step length grows with speed. Integrate the reciprocal along the track
  // so the backward sweep remains tied to actual distance, not frame count.
  const slow=.97,fast=1.87,slope=(fast-slow)*2*acceleration/runSpeed**2
  return .5*(Math.log(1+slope*d/slow)/slope+(x-start-d)/fast)
}
