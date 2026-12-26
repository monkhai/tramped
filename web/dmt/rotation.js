import {poses} from '../flight.js'
import {blendTime} from '../release-flight.js'

// Double Mini and Vault use three shape controls. Start a turn in puck
// from a tuck and keep that shape until the turn finishes.
export function twistShape(g){
  const held=g.heldShape
  const tucked=held?held==='tuck':g.action==='puck'||(g.action==='tuck'&&!g.curve)
  return tucked?'puck':'straight'
}

// The arrow sets one signed impulse per flight. Measure each shape about
// the somersault axis once, with no yaw. A twist through a side view must
// not act like another pump. The constant inertia moderates tight folds.
const cache=new WeakMap()
export function spinRates(meter){
  if(cache.has(meter))return cache.get(meter)
  const reserve=.69,layout=1.84,wrap=1.045
  const folded=pose=>layout*(1+reserve)/(meter(pose,0)+reserve)
  const rates=Object.freeze({
    neutral:.86,open:.34,straight:layout,twist:layout*wrap,
    puck:folded(poses.puck)*wrap,pike:folded(poses.pike),tuck:folded(poses.tuck)
  })
  cache.set(meter,rates)
  return rates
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
  const remaining=g.duration-g.t,half=g.twistTiming().cruise
  const after=remaining-2*blendTime-half
  if(after<0)return 0
  const total=g.openingProgress+(spin+2*wrap+coast)*blendTime/2+wrap*half+coast*after
  // Keep the prompt visible through the usable part of the ±23° landing window.
  const turn=2*Math.PI,goal=Math.ceil((total-20*Math.PI/180)/turn)
  const wait=(goal*turn-total)/(spin-coast)
  return goal>=2&&wait<=Math.min(after,.17*g.timeScale)?goal:0
}
