import {simulate} from './solve.js'
import {arrivals,choices,preset,settings} from './experiments.js'
import {film,compareFilm} from './references.js'
import {gameRates} from './timing.mjs'
import {checkpoints,outcome,reading,takeoff} from './analysis.js'

function record(inputs) {
  const r=simulate(settings(inputs))
  const sample=Object.fromEntries(checkpoints(r).map(([k,ms])=>[k,reading(r,ms)]))
  return {inputs:r.o,launch:takeoff(r),result:outcome(r),sample}
}

const launches=[],transitions=[],twists=[]
const shapes=choices.first
for(const push of [115,125,135,145,155]){
  for(const close of [185,205,245,275,320,400]){
    for(const first of shapes){
      const r=simulate({push,close,first,depth:80,middle:'hold'})
      launches.push({push,close,first,depth:80,...takeoff(r),at500:reading(r,500)})
    }
  }
}
for(const first of shapes)for(const middle of shapes)if(first!==middle){
  for(const duration of [160,210,300]){
    transitions.push(record({first,middle,last:first,depth:80,duration}))
  }
}
for(const first of shapes){
  for(const hold of [755,805,855,950]){
    for(const sweep of [0,40,80,-80]){
      const base={...preset('twist')[1],first,last:first,hold,sweep}
      twists.push(record(base))
      if(hold>=840)twists.push(record({...base,arms:'wrap'}))
    }
  }
}
const entries=[]
for(const {name,incoming,lean} of Object.values(arrivals)){
  for(const delta of [-.2,0,.2]){
    const r=simulate({...preset('takeoff')[0],incoming,lean:lean+delta})
    entries.push({name,incoming,lean:r.o.lean,...takeoff(r)})
  }
}
const report={
  timingGame:{sampleMs:[450,800,1400],flipDegPerSecond:await gameRates()},
  broadcast50fps:film,intervals:compareFilm(),entries,launches,transitions,twists
}
console.log(JSON.stringify(report,(_key,x)=>typeof x==='number'?+x.toFixed(6):x,2))
