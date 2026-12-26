import {bodySampler, moments} from './body.js'
import {initialPose,poseAtDepth} from './motion.js'
import {gravity,contact} from './contact.js'
import {defaults} from './solve.js'

// Zero-based 50 Hz frame numbers in two extracts of the same broadcast.
// start is the cut time in the full programme, in seconds. A few frames
// repeat. Treat individual hand marks as approximate (±2 frames).
export const film=[
  {name:'Wang Zisai', start:471, previous:1397, contact:1497, release:1512, return:1608,
    folded:[1523,1545], extended:[1554,1576]},
  {name:'Yan Langyu', start:932, previous:1881, contact:1980, release:1995, return:2088,
    folded:[2006,2027], extended:[2035,2055]}
]
export const source='https://www.youtube.com/watch?v=TKDsaQGCKu8'
export const footageLink=r=>source+'&t='+Math.floor(r.start+r.previous/50-1)+'s'

export function observe(r) {
  const foldedMs=(r.folded[1]-r.folded[0])*20
  const extendedMs=(r.extended[1]-r.extended[0])*20
  const inputMs=(r.contact-r.previous)*20
  return {name:r.name,inputMs,contactMs:(r.release-r.contact)*20,
    flightMs:(r.return-r.release)*20,foldedMs,extendedMs,
    ratio:2*extendedMs/foldedMs,
    // Two marks per interval, each uncertain by up to two frames.
    ratioBounds:[2*(extendedMs-80)/(foldedMs+80),2*(extendedMs+80)/(foldedMs-80)]}
}

// Test one plausible motion, without identifying an athlete's actual
// technique. The two projected segments approximate settled planar holds.
export function compareFilm(records=film) {
  const sample=bodySampler()
  const inertia=(name,depth)=>moments(sample(poseAtDepth(name,depth))).I.elements[8]
  const straight=inertia('straight',100)
  const ratio=depth=>straight/inertia('pike',depth)
  const observed=records.map(observe)
  const fit=observed[0]
  const depths=Array.from({length:11},(_,i)=>50+5*i)
  const loss=d=>Math.abs(ratio(d)-fit.ratio)
  const depth=depths.reduce((a,b)=>loss(a)<loss(b)?a:b)
  const full=ratio(100), fitted=ratio(depth)

  // Estimate vertical arrival from the previous bounce assuming equal COM
  // heights. Fit the push with the first folded interval alone, then freeze
  // both parameters. No recorded time after the next arrival enters predict.
  const predict=(inputMs,push)=>{
    const drop=gravity*(inputMs/1000)**2/8
    const o={...defaults,drop,push,depth}
    const {launch}=contact(t=>sample(initialPose(t*1000,o)),o,.0025)
    const extendedMs=1000*Math.PI*straight/(-launch.H.z)
    return {drop,push,contactMs:1000*launch.t,equalHeightMs:2000*launch.velocity.y/gravity,
      foldedMs:2*extendedMs/fitted,extendedMs}
  }
  const grid=Array.from({length:66},(_,i)=>predict(fit.inputMs,105+i))
  const error=row=>Math.abs(row.foldedMs-fit.foldedMs)
  const {push}=grid.reduce((a,b)=>error(a)<error(b)?a:b)
  const trials=observed.map(obs=>({
    observed:obs, predicted:predict(obs.inputMs,push),
    fullMs:obs.foldedMs*full/2, fittedMs:obs.foldedMs*fitted/2
  }))
  return {depth,full,fitted,push,trials}
}
