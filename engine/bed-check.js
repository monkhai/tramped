// Run the identical input streams in the two engines. This check has no
// Node dependencies, so the browser can exercise its own Wasm and Math.
import {setBedKernel} from './bed.js'
import {SpringFlight} from '../web/spring-flight.js'
import {seatDrop,springDemo,strongHeightRun,strongTripleTuck,tripleTuck} from '../web/spring-demo.js'
import {releaseTick} from '../web/release-flight.js'
import {Pass} from '../web/dmt/pass.js'
import {example} from '../web/dmt/replay.js'

const fields=['pos','vel','omega','q']
const value=x=>Object.is(x,-0)?'-0':String(x)
const controls=['phase','stage','support','touching','count','angle','spin','twist','yaw','h','v','vx','x','depth']
export function compareBeds(a,b,tick){
  const left=a.world.bodies,right=b.world.bodies
  if(left.length!==right.length)throw Error('Different node counts')
  for(let i=0;i<left.length;i++){
    for(const key of fields){
      const x=left[i][key],y=right[i][key]
      for(let j=0;j<x.length;j++)if(!Number.isFinite(x[j])||!Object.is(x[j],y[j])){
        throw Error(`Tick ${tick}, body ${i}, ${key}[${j}] differs: ${value(x[j])} vs ${value(y[j])}`)
      }
    }
  }
  for(let i=0;i<a.surface.heights.length;i++)if(a.surface.heights[i]!==b.surface.heights[i]){
    throw Error(`Tick ${tick}, surface height ${i} differs`)
  }
  return left.length*13
}

export function checkBedParity(step){
  let fullTicks=0,miniTicks=0,values=0
  function withEngine(create,kernel){
    const restore=setBedKernel(kernel)
    try{return create()}finally{restore()}
  }
  function play(create,input,limit){
    const a=withEngine(create,null),b=withEngine(create,step)
    if(a.dynamics.solver||!b.dynamics.solver)throw Error('Expected one reference and one accelerated bed')
    for(let i=0;i<limit&&!a.ended;i++){
      input(a);input(b)
      a.step();b.step()
      values+=compareBeds(a.dynamics,b.dynamics,i)
      for(const name of controls)if(a[name]!==b[name])throw Error(`Tick ${i}, ${name} differs`)
      if(a instanceof Pass)miniTicks++
      else fullTicks++
    }
    if(a instanceof Pass){
      if(!a.outcome?.ok||JSON.stringify(a.outcome)!==JSON.stringify(b.outcome))throw Error('Different Double Mini results')
    }else if(!a.lastLanding?.ok||JSON.stringify(a.lastLanding)!==JSON.stringify(b.lastLanding)){
      throw Error('Different Free Play landings')
    }
  }
  for(const demo of [springDemo,tripleTuck,strongTripleTuck,strongHeightRun,seatDrop]){
    play(()=>new SpringFlight(demo.settings),demo.input,Math.round(demo.seconds/releaseTick))
  }
  for(const spotter of [false,true])play(()=>new Pass({spotter}),example,3300)
  return {fullTicks,miniTicks,values}
}
