import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {withRelease,root,release} from './release.mjs'
import {useEngine} from './runtime.js'
import {createKernel} from './wasm.js'
import {compareBeds} from './bed-check.js'
import {PlayableSpring,springFrame} from '../web/visuals/spring-frame.js'

async function load(path){
  const names=['flight','spring-flight','spring-demo','dmt/pass','dmt/replay',
    'tumbling/replay','input-clock','release-flight','dmt/rebound']
  const modules=await Promise.all(names.map(f=>import(pathToFileURL(join(path,'web',f+'.js')))))
  const [flight,spring,demo,dmt,dReplay,tReplay,clock,timing,rebound]=modules
  return {flight,spring,demo,dmt,dReplay,tReplay,clock,timing,rebound}
}
const fields=['phase','stage','count','t','total','angle','spin','yaw','twist','x','v','vx',
  'airY','h','depth','peak','support','shape','twisting',
  'pose','touching','outcome','hand','puckWeight','charge','armed','keys','buffer','facing']

// Skill names were added after this archive. Compare the landing data they describe.
function archivedLanding(landing){
  if(!landing)return landing
  const {skill,...fields}=landing
  return fields
}

// The release demo recorded fixed-rate half turns. Run it with that
// clock so arm positions, yaw and contact can still be compared exactly.
// Live Free Play links taps by spacing, checked separately below.
class FixedRateReplay extends PlayableSpring {
  get usesCadenceTwist(){return false}
}
const twistDemos=['heightRun','strongHeightRun','twistDemo']

function simulate(a,b,backend){
  useEngine(backend)
  let count=0
  function compare(x,y){
    // Exercise the path used by Free Play, including its read-only
    // between-tick sampling, before comparing every gameplay field.
    if(y instanceof PlayableSpring)springFrame(y)
    for(const name of fields)if(!Object.is(x[name],y[name]))
      assert.deepEqual(y[name],x[name],'different '+name+' at step '+count)
    for(const name of ['pendingLanding','lastLanding'])if(!Object.is(x[name],y[name]))
      assert.deepEqual(archivedLanding(y[name]),x[name],'different '+name+' at step '+count)
    // The archive stores linked half turns as a count. Each one is a
    // separate yaw target with the same folded-arm profile today.
    const turns=x.turns.map(({halves,...turn})=>({...turn,straightArms:false,
      goal:a.flight.poses[turn.shape],targets:Array.from({length:halves},(_,i)=>turn.from+(i+1)/2)}))
    assert.deepEqual(y.turns,turns,'different turns at step '+count)
    compareBeds(x.dynamics,y.dynamics,count++)
  }
  for(const key of ['springDemo','tripleTuck','heightRun','strongHeightRun','strongTripleTuck','seatDrop','twistDemo']){
    const demo=key==='twistDemo'?a.demo.twistDemo({...a.spring.springDefaults,...a.spring.maxStats,
      unload:true,progressive:true,recover:true}):a.demo[key]
    const Controller=twistDemos.includes(key)?FixedRateReplay:PlayableSpring
    const x=new a.spring.SpringFlight(demo.settings),y=new Controller(demo.settings)
    assert.equal(!!y.dynamics.solver,!!backend)
    const ticks=Math.ceil(demo.seconds/a.timing.releaseTick)
    assert.ok(ticks>0)
    for(let i=0;i<ticks;i++){
      demo.input(x);demo.input(y);x.step();y.step()
      compare(x,y)
    }
    assert.ok(x.lastLanding?.ok,key)
  }
  for(const spotter of [true,false]){
    const x=new a.dmt.Pass({spotter}),y=new b.dmt.Pass({spotter})
    assert.equal(!!y.dynamics.solver,!!backend)
    for(let i=0;i<3500&&!x.ended;i++){
      // Feed both versions the archived inputs, including the extra Lift
      // press. The automatic rebound must give exactly the same flight.
      a.dReplay.example(x);a.dReplay.example(y);x.step();y.step()
      compare(x,y)
      // The archived HUD predicted the next input. Omit only those three
      // prompts and compare the contact coordinate with the archived body.
      const {halfOut,open,reminder,...archived}=a.dReplay.frame(x)
      const hullY=x.phase==='bed'?x.bodyHeight-a.rebound.contactPlane:0
      const frame=b.dReplay.frame(y)
      assert.deepEqual({...frame,steps:frame.steps.map(archivedLanding)},{...archived,hullY})
    }
    assert.ok(x.outcome?.ok)
  }
  for(const mode of ['hold','tap']){
    const x=a.tReplay.example(mode,a.flight.bodyMeter()),y=b.tReplay.example(mode,b.flight.bodyMeter())
    assert.ok(x.frames.at(-1).outcome?.ok)
    assert.equal(x.frames.length,y.frames.length)
    for(let j=0;j<x.frames.length;j++){
      const frame=x.frames[j]
      const history=frame.history.map(step=>step.name==='2× Tuck'?{...step,name:'Double back tuck'}:step)
      assert.deepEqual(y.frames[j],{...frame,history},mode+' frame '+j)
    }
    assert.deepEqual(x.inputs,y.inputs)
    count+=x.frames.length
  }
  // The releases arrive out of order. At 480 Hz the 100 ms replay window
  // includes more than the 32 preallocated iPhone checkpoint slots.
  function run(g){
    const Controller=g===a?g.spring.SpringFlight:PlayableSpring
    const s=new Controller({...g.spring.springDefaults,...g.spring.maxStats,
      progressive:true,unload:true,recover:true})
    const c=g.clock.inputClock(t=>s.advance(t),()=>s)
    c.at(0);s.press('Space')
    return {s,c}
  }
  for(const hz of [25,50,60,90,120,144,240,360,480]){
    const x=run(a),y=run(b)
    for(let i=1;i<=hz*4;i++){
      const now=i*1000/hz,f=i%hz
      for(const {s,c} of [x,y]){
        if(f===1){c.at(now,true);s.press('ArrowLeft');s.press('KeyF')}
        else c.at(now)
        if(f===Math.floor(hz*.8)){
          c.release(s,'KeyF',now-44)
          c.release(s,'ArrowLeft',now-85)
        }
        if(s.phase==='miss'){s.reset();s.press('Space');c.reset()}
      }
      compare(x.s,y.s)
    }
  }
  console.log((backend?'WebAssembly':'JavaScript')+' matched '+release.slice(0,7)+' across '+count+
    ' game states, including delayed releases at nine display rates.')
}
function compareCadence(current,backend){
  const compared=[...fields,'turns','armFold','twistRate','pendingLanding','lastLanding']
  let count=0
  for(const key of twistDemos){
    const demo=key==='twistDemo'?current.demo.twistDemo(current.demo.strongHeightRun.settings):current.demo[key]
    const games=[null,backend].map(api=>{
      useEngine(api)
      const game=new PlayableSpring(demo.settings)
      assert.equal(!!game.dynamics.solver,!!api)
      return game
    })
    // Each bed keeps the solver it was constructed with.
    useEngine(null)
    const ticks=Math.ceil(demo.seconds/current.timing.releaseTick)
    for(let i=0;i<ticks;i++){
      for(const g of games){demo.input(g);g.step();springFrame(g)}
      const [js,wasm]=games
      for(const field of compared)
        assert.deepEqual(wasm[field],js[field],key+' '+field+' at step '+i)
      compareBeds(js.dynamics,wasm.dynamics,count++)
    }
    assert.ok(games[0].lastLanding?.ok,key)
  }
  console.log('Free Play twist timing matched across both bed solvers for '+count+' game states.')
}

await withRelease(async path=>{
  const reference=await load(path),current=await load(root)
  const backend=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
  simulate(reference,current,backend)
  simulate(reference,current,null)
  compareCadence(current,backend)
})
