import {poses} from '../flight.js'
import {clamp,smooth} from './course.js'

// The arrow sets one signed impulse per flight. Measure each shape about
// the somersault axis once, with no yaw. A twist through a side view must
// not act like another pump. The constant inertia moderates tight folds.
const measurements=new WeakMap()
function moments(meter){
  if(!measurements.has(meter))measurements.set(meter,{
    puck:meter(poses.puck,0),pike:meter(poses.pike,0),tuck:meter(poses.tuck,0)
  })
  return measurements.get(meter)
}
const reserve=.69
// Keep the old gains for recorded passes. The same meter can be used to
// play a new pass and scrub an older one in either order.
const classic={mountTuck:.54,flatTuck:.31,pikeReserve:.43,kick:.80,inertiaBlend:0,brake:1}
const competition={mountTuck:.56,flatTuck:.315,pikeReserve:.435,kick:.79,inertiaBlend:.25,brake:.77}
export function spinRates(meter,worlds=false,version=2){
  const mass=moments(meter),key=!worlds?'practice':version===1?'classic':'worlds'
  if(mass[key])return mass[key]
  const layout=worlds?1.51:1.84,wrap=worlds?1.10:1.045
  const folded=moment=>layout*(1+reserve)/(moment+reserve)
  const rates=Object.freeze({
    ...(key==='worlds'?competition:classic),
    neutral:.86,open:worlds?.86:.34,straight:layout,twist:layout*wrap,
    puck:folded(mass.puck)*wrap,pike:folded(mass.pike),tuck:folded(mass.tuck)
  })
  mass[key]=rates
  return rates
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
  const tuck=dismount?rates.flatTuck:rates.mountTuck
  return {...rates,twist:rates.twist*(1+.14*load),pike:fold('pike',rates.pikeReserve),tuck:fold('tuck',tuck),
    puck:fold('puck',tuck)*rates.twist/rates.straight}
}

// At constant angular momentum, speed varies inversely with inertia.
// Interpolating part of the change in inertia delays the speed gain
// until the hips close. An interrupted fold starts at its current gain.
export function blendRate(from,to,u,weight){
  const rate=from+(to-from)*u
  if(!weight||u===0||u===1||from===to)return rate
  const inverse=1/((1-u)/from+u/to)
  return rate+(inverse-rate)*weight
}

// The reach, fold, half turn and opening each have their own duration.
// These are simulation seconds. Both the joint paths and the change in
// inertia use this clock. The other beds keep their 100 ms transitions.
export const openingTime=.15,wrapTime=.13
export function shapeTime(form){
  if(form==='open')return openingTime
  return form==='pike'?.30:.225
}

// A strong block gives two different stages to an opening. The legs
// extend into a long line with the arms still close. Reaching for the
// bed or mat then slows that line. Going straight from a deep tuck to
// the landing rate used to force the knees to stay folded past vertical.
export function kickRate(g){
  if(!g.worlds||!g.powered||!g.flipped||g.load<=.5)return 0
  const pike=g.leg==='Mount'&&g.activeShape==='pike'
  const tuck=g.leg==='Dismount'&&g.activeShape==='tuck'&&!g.twistGoal
  if(!pike&&!tuck)return 0
  const line=pike?g.rates.twist:g.rates.tuck*g.rates.kick
  return g.rates.open+(line-g.rates.open)*smooth(2*g.load-1)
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
