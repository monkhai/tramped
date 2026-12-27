import {readFileSync,realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {withRelease,root,release} from './release.mjs'
import {verifyWasm} from './source.mjs'
import {useEngine} from './runtime.js'
import {createKernel} from './wasm.js'
import {compareBeds} from './bed-check.js'
import {PlayableSpring,springFrame} from '../web/visuals/spring-frame.js'

const baseline=process.env.BASELINE_ROOT
const fromWeb=(path,file)=>import(pathToFileURL(join(path,'web',file+'.js')))
async function load(path){
  const names=['flight','spring-flight','spring-demo','dmt/pass','dmt/replay',
    'tumbling/replay','input-clock','release-flight','dmt/rebound']
  const modules=await Promise.all(names.map(f=>fromWeb(path,f)))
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

// Modern checkouts also have a between-tick display pose. Reusing a held
// angle avoids rounding in (1-t)*a + t*a. Only that display calculation can
// differ by roundoff. The simulation pose and all other fields stay exact.
function compareDisplay(before,after){
  const {pose:a,...left}=before,{pose:b,...right}=after
  assert.deepEqual(left,right)
  assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort())
  let peak=0
  for(const k of Object.keys(a)){
    if(Object.is(a[k],b[k]))continue
    if(typeof a[k]!=='number'||typeof b[k]!=='number')assert.deepEqual(a[k],b[k])
    else{
      const delta=Math.abs(a[k]-b[k])
      assert.ok(delta<=2*Number.EPSILON*Math.abs(a[k]),k+' display change of '+delta)
      peak=Math.max(peak,delta)
    }
  }
  return peak
}

function simulate(a,b,backend,view){
  useEngine(backend)
  const Reference=view?.PlayableSpring??a.spring.SpringFlight
  let count=0,peak=0
  function compare(x,y){
    // Exercise the path used by Free Play, including its read-only
    // between-tick sampling, before comparing every gameplay field.
    if(y instanceof PlayableSpring){
      const display=springFrame(y)
      if(view)peak=Math.max(peak,compareDisplay(view.springFrame(x),display))
    }
    for(const name of fields)if(!Object.is(x[name],y[name]))
      assert.deepEqual(y[name],x[name],'different '+name+' at step '+count)
    for(const name of ['pendingLanding','lastLanding'])if(!Object.is(x[name],y[name]))
      assert.deepEqual(view?y[name]:archivedLanding(y[name]),x[name],'different '+name+' at step '+count)
    // The archive stores linked half turns as a count. Each one is a
    // separate yaw target with the same folded-arm profile today.
    const turns=view?x.turns:x.turns.map(({halves,...turn})=>({...turn,straightArms:false,
      goal:a.flight.poses[turn.shape],targets:Array.from({length:halves},(_,i)=>turn.from+(i+1)/2)}))
    assert.deepEqual(y.turns,turns,'different turns at step '+count)
    compareBeds(x.dynamics,y.dynamics,count++)
  }
  for(const key of ['springDemo','tripleTuck','heightRun','strongHeightRun','strongTripleTuck','seatDrop','twistDemo']){
    const demo=key==='twistDemo'?a.demo.twistDemo({...a.spring.springDefaults,...a.spring.maxStats,
      unload:true,progressive:true,recover:true}):a.demo[key]
    const x=new Reference(demo.settings),y=new PlayableSpring(demo.settings)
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
      a.dReplay.example(x);b.dReplay.example(y);x.step();y.step()
      compare(x,y)
      // The display now needs the vertical contact coordinate already
      // present on the archived body. Compare it with the original too.
      const hullY=x.phase==='bed'?x.bodyHeight-a.rebound.contactPlane:0
      const frame=b.dReplay.frame(y)
      if(view)assert.deepEqual(frame,a.dReplay.frame(x))
      else assert.deepEqual({...frame,steps:frame.steps.map(archivedLanding)},{...a.dReplay.frame(x),hullY})
    }
    assert.ok(x.outcome?.ok)
  }
  for(const mode of ['hold','tap']){
    const x=a.tReplay.example(mode,a.flight.bodyMeter()),y=b.tReplay.example(mode,b.flight.bodyMeter())
    assert.ok(x.frames.at(-1).outcome?.ok)
    assert.equal(x.frames.length,y.frames.length)
    for(let j=0;j<x.frames.length;j++){
      const frame=x.frames[j]
      const history=view?frame.history:frame.history.map(step=>step.name==='2× Tuck'?{...step,name:'Double back tuck'}:step)
      assert.deepEqual(y.frames[j],{...frame,history},mode+' frame '+j)
    }
    assert.deepEqual(x.inputs,y.inputs)
    count+=x.frames.length
  }
  // The releases arrive out of order. At 480 Hz the 100 ms replay window
  // includes more than the 32 preallocated iPhone checkpoint slots.
  function run(g){
    const Controller=g===a?Reference:PlayableSpring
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
  if(view)console.log('Largest interpolated pose difference',peak)
  console.log((backend?'WebAssembly':'JavaScript')+' matched '+(baseline||release.slice(0,7))+' across '+count+
    ' game states, including delayed releases at nine display rates.')
}
async function check(path){
  const reference=await load(path),current=await load(root)
  const view=baseline&&await fromWeb(path,'visuals/spring-frame')
  simulate(reference,current,createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url))),view)
  simulate(reference,current,null,view)
}
if(baseline){
  verifyWasm()
  assert.notEqual(realpathSync(baseline),realpathSync(root),'Use a separate baseline checkout')
  await check(baseline)
}else await withRelease(check)
