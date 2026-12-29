import {poses} from '../flight.js'
import {clamp,smooth} from './course.js'

// The arrow sets one signed impulse per flight. Measure each shape about
// the somersault axis once, with no yaw. A twist through a side view must
// not act like another pump. The constant inertia moderates tight folds.
const measurements=new WeakMap()
function moments(meter){
  if(!measurements.has(meter))measurements.set(meter,{
    pike:meter(poses.pike,0),tuck:meter(poses.tuck,0)
  })
  return measurements.get(meter)
}
const reserve=.69
export function spinRates(meter){
  const mass=moments(meter)
  const straight=1.51
  const folded=moment=>straight*(1+reserve)/(moment+reserve)
  return {straight,twist:straight*1.10,pike:folded(mass.pike),tuck:folded(mass.tuck)}
}

// A charged block on either bed lets the athlete finish a tighter fold
// and keep more of the somersault while wrapping the arms. Both beds use
// the same pike. Only the longer, powered flat stroke earns the deep tuck.
export function loadedRates(rates,meter,load,dismount){
  if(!load)return rates
  const mass=moments(meter)
  const fold=(shape,limit)=>{
    const r=reserve+(limit-reserve)*load
    return rates.straight*(1+r)/(mass[shape]+r)
  }
  const tuck=dismount?.315:.56
  return {...rates,twist:rates.twist*(1+.14*load),pike:fold('pike',.435),tuck:fold('tuck',tuck)}
}

// Keep the chest leading through toe-off. On a back takeoff the hips
// drive up under a slight arch. On a front the arms start sweeping down.
// The direction is relative to the athlete after any previous half-out.
export function takeoffPose(g,p=g.pose,strength=1){
  if(!g.blockAngle)return p
  const weight=g.phase==='bed'?g.extension:1-smooth((g.t-.045)/.15)
  if(!weight)return p
  const pitch=clamp(g.blockAngle*Math.cos(g.startYaw)/.22,-1,1)*weight*strength
  const back=Math.max(0,pitch),front=Math.max(0,-pitch)
  return {...p,lean:p.lean+5*front-4*back,lumbar:p.lumbar-6*back,
    middle:p.middle-4*back,neck:p.neck-5*back,shoulder:p.shoulder-14*front+4*back}
}
