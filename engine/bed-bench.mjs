// Run the game's actual example inputs with only the spring engine varied.
// Includes the fixed-step controller and pose queries, excludes rendering,
// startup, checkpoints and the untimed first pair. No timing assertions.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createKernel} from './wasm.js'
import {setBedKernel} from './bed.js'
import {compareBeds} from './bed-check.js'
import {SpringFlight} from '../web/spring-flight.js'
import {strongHeightRun} from '../web/spring-demo.js'
import {releaseTick} from '../web/release-flight.js'
import {Pass} from '../web/dmt/pass.js'
import {example} from '../web/dmt/replay.js'

const {step}=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
const median=times=>times.sort((a,b)=>a-b)[Math.floor(times.length/2)]
function compare(label,create,input,limit){
  const times=[[],[]]
  function measure(i){
    const restore=setBedKernel(i?step:null)
    const game=create()
    restore()
    assert.equal(Boolean(game.dynamics.solver),Boolean(i))
    let ticks=0
    const start=performance.now()
    while(ticks<limit&&!game.ended){
      input(game)
      game.step()
      ticks++
    }
    return {game,ticks,elapsed:performance.now()-start}
  }
  let ticks
  for(let trial=0;trial<=5;trial++){
    const run=[]
    for(const i of trial%2?[1,0]:[0,1]){
      run[i]=measure(i)
      if(trial)times[i].push(run[i].elapsed)
    }
    const [a,b]=run
    ticks=a.ticks
    assert.equal(ticks,b.ticks)
    compareBeds(a.game.dynamics,b.game.dynamics,ticks)
    assert.deepEqual(a.game.outcome??a.game.lastLanding,b.game.outcome??b.game.lastLanding)
  }
  const [js,wasm]=times.map(median)
  console.log(`${label} · ${ticks} ticks · JS ${js.toFixed(1)} ms · Wasm ${wasm.toFixed(1)} ms · ${(js/wasm).toFixed(2)}×`)
}
console.log('Median of five runs, fixed-step simulation only, '+process.version+' '+process.arch)
compare('High Bounce',()=>new SpringFlight(strongHeightRun.settings),strongHeightRun.input,
  Math.round(strongHeightRun.seconds/releaseTick))
for(const spotter of [false,true])compare(spotter?'Spotter':'Mount',()=>new Pass({spotter}),example,3300)
