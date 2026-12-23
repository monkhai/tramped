import {poses} from '../flight.js'
import {blendTime} from '../release-flight.js'
import {clamp,smooth} from './course.js'

// The arrow sets one signed impulse per flight. Measure each shape about
// the somersault axis once, with no yaw. A twist through a side view must
// not act like another pump. The constant inertia moderates tight folds.
const practiceRates=new WeakMap(),worldsRates=new WeakMap()
export function spinRates(meter,worlds=false){
  const cache=worlds?worldsRates:practiceRates
  if(cache.has(meter))return cache.get(meter)
  const reserve=.69,layout=worlds?1.51:1.84,wrap=worlds?1.10:1.045
  const folded=pose=>layout*(1+reserve)/(meter(pose,0)+reserve)
  const rates=Object.freeze({
    neutral:.86,open:worlds?.86:.34,straight:layout,twist:layout*wrap,
    puck:folded(poses.puck)*wrap,pike:folded(poses.pike),tuck:folded(poses.tuck)
  })
  cache.set(meter,rates)
  return rates
}

// The reach, fold, half turn and opening each have their own duration.
// These are simulation seconds. Both the joint paths and the change in
// inertia use this clock. The other beds keep their 100 ms transitions.
export const openingTime=.15,wrapTime=.13
export function shapeTime(form){
  if(form==='open')return openingTime
  return form==='pike'?.30:.225
}

// Keep the chest leading through toe-off. On a back takeoff the hips
// drive up under a slight arch. On a front the arms start sweeping down.
// The direction is relative to the athlete after any previous half-out.
export function takeoffSet(g){
  if(!g.blockAngle)return
  const weight=g.phase==='bed'?g.extension:1-smooth((g.t-.045)/.15)
  if(!weight)return
  const pitch=clamp(g.blockAngle*Math.cos(g.startYaw)/.22,-1,1)*weight
  const back=Math.max(0,pitch),front=Math.max(0,-pitch)
  const p=g.pose
  g.pose={...p,lean:p.lean+5*front-4*back,lumbar:p.lumbar-6*back,
    middle:p.middle-4*back,neck:p.neck-5*back,shoulder:p.shoulder-14*front+4*back}
}

// Project a single half-out from a settled fold. Each smooth transition
// spends half its time at each endpoint on average. A cue leads the tap
// by about 170 ms of wall time. Nothing here writes to the simulation.
export function halfOutCue(g){
  if(g.phase!=='air'||!g.spin||g.twistGoal||g.activeShape!==g.nextShape||
    g.heldShape!==g.activeShape||(g.activeShape!=='tuck'&&g.activeShape!=='pike'))return 0
  const spin=Math.abs(g.spin),momentum=Math.abs(g.momentum)
  const wrap=momentum*(g.activeShape==='tuck'?g.rates.puck:g.rates.twist)
  const coast=momentum*g.rates.open
  const {cruise,ramp}=g.twistTiming()
  const remaining=g.duration-g.t,half=cruise+ramp
  const prepare=g.worlds?wrapTime:blendTime,open=g.worlds?openingTime:blendTime
  const after=remaining-prepare-open-half
  if(after<0)return 0
  const total=g.openingProgress+(spin+wrap)*prepare/2+wrap*half+(wrap+coast)*open/2+coast*after
  // Keep the prompt visible through the usable part of the ±23° landing window.
  const turn=2*Math.PI,goal=Math.ceil((total-20*Math.PI/180)/turn)
  const wait=(goal*turn-total)/(spin-coast)
  return goal>=2&&wait<=Math.min(after,.17*g.timeScale)?goal:0
}
