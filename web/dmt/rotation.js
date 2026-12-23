import {poses} from '../flight.js'
import {blendTime} from '../release-flight.js'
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
export function spinRates(meter,worlds=false){
  const mass=moments(meter),key=worlds?'worlds':'practice'
  if(mass[key])return mass[key]
  const layout=worlds?1.51:1.84,wrap=worlds?1.10:1.045
  const folded=moment=>layout*(1+reserve)/(moment+reserve)
  const rates=Object.freeze({
    neutral:.86,open:worlds?.86:.34,straight:layout,twist:layout*wrap,
    puck:folded(mass.puck)*wrap,pike:folded(mass.pike),tuck:folded(mass.tuck)
  })
  mass[key]=rates
  return rates
}

// A charged block on the way down lets the athlete finish a tighter fold
// and keep more of the somersault while wrapping the arms. Both beds use
// the same pike. Only the longer, powered flat stroke earns the deep tuck.
export function loadedRates(rates,meter,load,dismount){
  if(!load)return rates
  const mass=moments(meter)
  const fold=(shape,limit)=>{
    const r=reserve+(limit-reserve)*load
    return rates.straight*(1+r)/(mass[shape]+r)
  }
  const tuck=dismount?.31:.54
  return {...rates,twist:rates.twist*(1+.14*load),pike:fold('pike',.43),tuck:fold('tuck',tuck),
    puck:fold('puck',tuck)*rates.twist/rates.straight}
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
  const line=pike?g.rates.twist:g.rates.tuck*.80
  return g.rates.open+(line-g.rates.open)*smooth(2*g.load-1)
}

// Integrate the opening, extended line and reach at their mean rates.
// This forecast drives the timing strip only. The actual landing is
// still the first collision of the rotated skeleton with the surface.
export function kickCue(g,line){
  const s=Math.abs(g.spin),carry=Math.abs(g.momentum)*line
  const slow=Math.abs(g.momentum)*g.rates.open
  const remaining=g.duration-g.t
  // A mat reach finishes 25 ms before contact. The arms on the bed
  // finish their swing at contact. Count the extra time at the slow rate.
  const reach=g.leg==='Dismount'?.235:.215
  const blend=g.activeShape==='pike'?wrapTime:openingTime
  const left=remaining-blend-.055
  const projected=g.openingProgress+carry*remaining+(s-carry)*blend/2-(carry-slow)*reach/2
  const goal=Math.max(1,Math.floor((projected+(s-carry)*left+10*Math.PI/180)/(2*Math.PI)))
  const untilOpen=(goal*2*Math.PI-projected)/(s-carry)
  const vertical=(goal*2*Math.PI-Math.PI-g.openingProgress-(s+carry)*blend/2)/s
  // A lower rebound may need a few more degrees in shape to get the
  // feet underneath the body. Keep a landing possible on those jumps.
  const wait=Math.max(untilOpen-.075,Math.min(untilOpen,vertical))
  // Both controls show the same point in this flight. Lead the text
  // cue by a reaction time and put the marker on the actual key-up.
  const target=g.t+wait
  const kick={start:clamp((target-.06)/g.duration),end:clamp(target/g.duration),
    cursor:clamp(g.t/g.duration)}
  return {goal,kick,open:wait<=.25*g.timeScale}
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
export function halfOutCue(g,cue){
  // A strong pike opens into the half-out. Show one shared prompt
  // instead of replacing the twist with a competing release prompt.
  if(cue?.kick&&g.activeShape==='pike')
    return cue.open&&!g.twistGoal&&cue.goal>=2?cue.goal:0
  if(g.worlds&&cue?.open)return 0
  const halfIn=g.worlds&&g.twistGoal===.5&&g.halves[0]?.at<1
  if(g.phase!=='air'||!g.spin||(g.twistGoal&&!halfIn)||g.activeShape!==g.nextShape||
    g.heldShape!==g.activeShape||(g.activeShape!=='tuck'&&g.activeShape!=='pike'))return 0
  const spin=Math.abs(g.spin),momentum=Math.abs(g.momentum)
  const wrap=momentum*(g.activeShape==='tuck'?g.rates.puck:g.rates.twist)
  const coast=momentum*g.rates.open
  const {cruise,ramp}=g.twistTiming()
  const remaining=g.duration-g.t,half=cruise+ramp
  const prepare=g.worlds?wrapTime:blendTime,open=g.worlds?openingTime:blendTime
  const after=remaining-prepare-open-half
  // The last part of opening is also the reach for the bed. Allow that
  // overlap on a pike, which already has straight legs during the twist.
  const available=after+(g.worlds&&g.activeShape==='pike'?.05:0)
  if(available<0)return 0
  const total=g.openingProgress+(spin+wrap)*prepare/2+wrap*half+(wrap+coast)*open/2+coast*after
  // Keep the prompt visible through the usable part of the ±23° landing window.
  const turn=2*Math.PI
  // At high charge a double prompt used to flash on the first folded
  // tick, long after the tap was due. Show the highest reachable exit.
  const goal=g.worlds?Math.floor((total+(spin-coast)*available)/turn):Math.ceil((total-20*Math.PI/180)/turn)
  const wait=(goal*turn-total)/(spin-coast)
  if(g.worlds&&wait<-.035)return 0
  return goal>=2&&wait<=Math.min(available,.17*g.timeScale)?goal:0
}
