import {readFileSync,realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {withRelease,root,release,tunedRelease} from './release.mjs'
import {verifyWasm} from './source.mjs'
import {useEngine} from './runtime.js'
import {createKernel} from './wasm.js'
import {compareBeds} from './bed-check.js'
import {PlayableSpring,springFrame} from '../web/visuals/spring-frame.js'

async function load(path){
  const names=['flight','spring-flight','spring-demo','dmt/pass','dmt/replay',
    'tumbling/replay','input-clock','release-flight']
  const modules=await Promise.all(names.map(f=>import(pathToFileURL(join(path,'web',f+'.js')))))
  const [flight,spring,demo,dmt,dReplay,tReplay,clock,timing]=modules
  return {flight,spring,demo,dmt,dReplay,tReplay,clock,timing}
}
const fields=['phase','stage','count','t','total','angle','spin','yaw','twist','x','v','vx',
  'airY','h','depth','peak','support','shape','twisting',
  'pose','touching','outcome','hand','charge','armed','keys','buffer','facing']

// Skill names were added after this archive. Compare the landing data they describe.
function archivedLanding(landing){
  if(!landing)return landing
  const {skill,...fields}=landing
  return fields
}

function comparePicture(x,y,view){
  const frame=springFrame(y)
  if(!view)return
  const original=view.springFrame(x)
  // During a fall the renderer receives the controller itself.
  if(frame===y)assert.equal(original,x)
  else assert.deepEqual(frame,original)
}

function simulate(a,b,backend,view){
  const Reference=view?.PlayableSpring??a.spring.SpringFlight
  useEngine(backend)
  let count=0
  function compare(x,y){
    // Exercise the path used by Free Play, including its read-only
    // between-tick sampling, before comparing every gameplay field.
    comparePicture(x,y,view)
    for(const name of fields)if(!Object.is(x[name],y[name]))
      assert.deepEqual(y[name],x[name],'different '+name+' at step '+count)
    for(const name of ['pendingLanding','lastLanding'])if(!Object.is(x[name],y[name]))
      assert.deepEqual(view?y[name]:archivedLanding(y[name]),x[name],'different '+name+' at step '+count)
    assert.deepEqual(y.turns,x.turns,'different turns at step '+count)
    compareBeds(x.dynamics,y.dynamics,count++)
  }
  for(const key of ['springDemo','tripleTuck','strongTripleTuck','seatDrop']){
    const demo=a.demo[key]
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
  console.log((backend?'WebAssembly':'JavaScript')+' matched '+(view?baseline:release.slice(0,7))+' across '+count+
    ' game states, including delayed releases at nine display rates.')
}
function compareTuned(a,b,CoastTrial,ReferencePass,backend,view){
  useEngine(backend)
  let count=0
  function check(x,y){
    for(const field of [...fields,'turns','armFold','pendingLanding','lastLanding'])
      assert.deepEqual(y[field],x[field],field+' at step '+count)
    compareBeds(x.dynamics,y.dynamics,count++)
  }
  for(const key of ['heightRun','strongHeightRun','twistDemo']){
    const demo=key==='twistDemo'?a.demo.twistDemo(a.demo.strongHeightRun.settings):a.demo[key]
    const x=new CoastTrial(demo.settings),y=new PlayableSpring(demo.settings)
    assert.equal(!!y.dynamics.solver,!!backend)
    for(let i=0;i<Math.ceil(demo.seconds/a.timing.releaseTick);i++){
      demo.input(x);demo.input(y);x.step();y.step()
      comparePicture(x,y,view)
      check(x,y)
    }
    assert.ok(x.lastLanding?.ok,key)
  }
  for(const routine of ['quad','rudy','split','full','spotter']){
    const options={routine,spotter:routine==='spotter'}
    const x=new ReferencePass(options),y=new b.dmt.Pass(options)
    assert.equal(!!y.dynamics.solver,!!backend)
    assert.equal(y.timeScale,x.timeScale)
    for(let i=0;i<3500&&!x.ended;i++){
      // Play the updated example controls against both controllers.
      b.dReplay.example(x);b.dReplay.example(y);x.step();y.step()
      check(x,y)
      const recorded=a.dReplay.frame(x)
      if(!view)delete recorded.worlds
      assert.deepEqual(b.dReplay.frame(y),recorded,routine+' frame '+i)
    }
    assert.deepEqual(y.inputs,x.inputs)
    assert.ok(x.outcome?.ok,routine)
  }
  console.log((backend?'WebAssembly':'JavaScript')+' matched High Bounce, twists and Double Mini across '+count+' game states.')
}

// Tumbling's frame format changed between the two releases. Its inputs
// and every replay field must still match the last build before this change.
function compareTumbling(a,b){
  for(const mode of ['hold','tap']){
    const x=a.tReplay.example(mode,a.flight.bodyMeter()),y=b.tReplay.example(mode,b.flight.bodyMeter())
    assert.ok(x.frames.at(-1).outcome?.ok)
    assert.deepEqual(y.inputs,x.inputs)
    assert.equal(x.frames.length,y.frames.length)
    for(let i=0;i<x.frames.length;i++)assert.deepEqual(y.frames[i],x.frames[i],mode+' frame '+i)
  }
}
const current=await load(root)
const backend=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
// A recent checkout exercises both the new controller and the interpolated
// picture, without the historical conversions needed by the two archives.
const baseline=process.env.BASELINE_ROOT
if(baseline){
  verifyWasm()
  const path=realpathSync(baseline)
  assert.notEqual(path,realpathSync(root),'Choose an independent checkout')
  const reference=await load(path)
  const view=await import(pathToFileURL(join(path,'web/visuals/spring-frame.js')))
  for(const api of [backend,null]){
    simulate(reference,current,api,view)
    compareTuned(reference,current,view.PlayableSpring,reference.dmt.Pass,api,view)
    compareTumbling(reference,current)
  }
}else{
  await withRelease(async path=>{
    const reference=await load(path)
    for(const api of [backend,null])simulate(reference,current,api)
  })
  await withRelease(async path=>{
    const reference=await load(path)
    const {CoastTrial}=await import(pathToFileURL(join(path,'web/twist-trial.js')))
    const {TimedFlight}=await import(pathToFileURL(join(path,'web/timed-flight.js')))
    // Use the archived trial's apparatus and twist clock with the original
    // main controller's opening. The trial's separate coast brake is gone.
    class ReferencePass extends reference.dmt.TrialPass {
      openWrap(){
        if(this.wrapExit==='open')return
        this.spin/=this.wrapGain
        this.brake=null
        TimedFlight.prototype.changeSpin.call(this,'twist','open')
        this.wrapExit='open'
      }
    }
    for(const api of [backend,null]){
      compareTuned(reference,current,CoastTrial,ReferencePass,api)
      compareTumbling(reference,current)
    }
  },['engine/*.js'],tunedRelease)
}
