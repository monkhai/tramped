import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {runInNewContext} from 'node:vm'
import {cadence,completion,measure,playback} from '../bench-render.mjs'
import {bodyMeter} from '../../web/flight.js'
import {Pass} from '../../web/dmt/pass.js'
import {replay} from '../../web/dmt/replay.js'

test('Double Mini timing samples cover both bed strikes and mat compression before the replay stops',()=>{
  const meter=bodyMeter()
  for(const bed of [undefined,'worlds','current','deep']){
    const settings={flatBed:bed??'worlds',routine:'quad'}
    const {timeScale}=new Pass(settings,meter)
    const frames=replay(settings,meter)
    const ms=f=>f.total*1000/timeScale
    for(const landing of [false,true]){
      const {dmt,durationMs}=playback(!landing,landing,bed)
      const end=dmt.startMs+durationMs
      const sample=frames.filter(f=>ms(f)>=dmt.startMs&&ms(f)<=end)
      assert.ok(end<ms(frames.at(-1)),settings.flatBed+' needs a moving replay')
      if(landing){
        assert.ok(sample.some(f=>f.ended&&f.matDent>0),settings.flatBed+' landing')
      }else{
        assert.ok(sample[0].run,settings.flatBed+' approach')
        assert.deepEqual([...new Set(sample.filter(f=>f.phase==='bed').map(f=>f.leg))],['Mount','Dismount'])
      }
    }
  }
})

test('one- and two-frame crossings use raw times and preserve every observed miss',()=>{
  const t=1000/120
  const r=completion([
    {lower:4,upper:t},                       // on the boundary
    {lower:t-.001,upper:t+.001},             // both display as 8.33
    {lower:t+.001,upper:2*t},
    {lower:2*t-.001,upper:2*t+.001},
    {lower:2*t+.001,upper:19}
  ])
  assert.deepEqual([r.missed,r.confirmedMissed,r.indeterminateMissed],[4,3,1])
  assert.deepEqual([r.overTwoFrames,r.confirmedOverTwoFrames,r.indeterminateOverTwoFrames],[2,1,1])
  assert.equal(r.completionMs.samples,5)
  assert.equal(r.completionLowerMs.samples,5)
})

// Run the serialized page function against a clock advanced only by the
// mock. A timeout that returns late cannot prove a late signal.
test('the next draw can hide completion and a first poll can already succeed',async()=>{
  let now=100,id=0,begin
  class MessageChannel{
    port1={close(){}}
    port2={close(){},postMessage:()=>{now++;this.port1.onmessage()}}
  }
  const gl={
    COLOR_BUFFER_BIT:1,TIMEOUT_EXPIRED:2,WAIT_FAILED:3,
    getExtension(){},getParameter(){},getError(){return 0},
    clear(){},deleteSync(){},fenceSync(){return ++id},
    flush(){if(id===4)now+=4}, // the second fence could already be signalled
    clientWaitSync(fence){
      if(fence===2)begin=now
      if(fence===3&&now-begin<=8){
        if(now-begin===8)now++ // start polling at 8 ms, return at 9 ms
        return this.TIMEOUT_EXPIRED
      }
      return 1
    }
  }
  let opening=3
  const transport={getAttribute(){return opening?'true':null}}
  const run=runInNewContext('('+measure+')',{
    MessageChannel,performance:{now:()=>now},
    window:{drawFrame(){if(opening){opening--;now+=5;return}now+=4;gl.clear(1)}},
    document:{querySelector:()=>({getContext:()=>gl}),getElementById:key=>key==='time'?{}:key==='transport'?transport:null}
  })
  const r=await run({...playback(false,false),count:2,batch:1,deadlines:true,pipeline:true})
  assert.equal(r.firstDrawMs,101)
  assert.equal(opening,0)
  assert.equal(begin,101+3*5+36*4+1)
  assert.equal(r.latency[0].lower,8)
  assert.equal(r.latency[0].upper,18)
  assert.ok(r.latency[1].lower<1000/120&&r.submitted[1]>1000/120)
  const report=completion(r.latency)
  assert.equal(report.indeterminateMissed,2)
  assert.equal(report.indeterminateOverTwoFrames,1)
})

test('native callbacks and presentation feedback cover the same five-second passage',async()=>{
  for(const [demo,peak,landing,skipMs,begin,bed] of [
    [true,true,true,12400,12750], // first callback at 100, first 50 ms step resets the clock
    [false,false,false,0,440],
    [false,true,false,900,1340],
    [false,false,true,2900,3340],
    [false,true,false,2900,3340,'current'],
    [false,true,true,4900,5340,'deep']
  ]){
    const trace=new EventEmitter(),offset=12000
    const display=[-100,-5,20,20.001,...Array.from({length:498},(_,i)=>20+i*10),5015,5100]
    trace.send=async name=>{
      if(name!=='Tracing.end')return
      trace.emit('Tracing.dataCollected',{value:[
        {name:'bench-render-origin',ts:(offset+70)*1000},
        ...display.map(t=>({name:'Display::FrameDisplayed',ts:(offset+begin+t)*1000}))
      ]})
      trace.emit('Tracing.tracingComplete')
    }
    trace.detach=()=>{}
    let now=90
    const actions=[]
    const controls={
      demo:demo?{click(){actions.push('demo')}}:null,
      seek:{value:'91',dispatchEvent(e){actions.push([e.type,this.value])}},
      play:{click(){actions.push(['play',now])}},
      transport:{getAttribute(key){
        assert.equal(key,'aria-busy')
        return now<140?'true':null
      }}
    }
    const page={
      waitForFunction(){},
      evaluate:(fn,plan)=>runInNewContext('('+fn+')',{
        Event,performance:{mark:()=>({startTime:70})},
        document:{querySelector:()=>({getContext:()=>({getError:()=>0})}),
          getElementById:key=>controls[key]},
        requestAnimationFrame:fn=>queueMicrotask(()=>fn(now+=10))
      })(plan)
    }
    const r=await cadence({newBrowserCDPSession:()=>trace},page,playback(peak,landing,bed))
    assert.deepEqual(actions,demo?['demo']:[['input','0'],['play',100]])
    assert.equal(r.skipMs,skipMs)
    assert.equal(r.startMs,begin-(demo?100:140))
    assert.equal(r.durationMs,5000)
    assert.equal(r.callbackMs.spanMs,5000)
    assert.equal(r.displayMs.spanMs,5020)
    assert.equal(r.callbackMs.coincident,0)
    assert.equal(r.callbackMs.distinctHz,100)
    assert.equal(r.displayMs.coincident,2)
    assert.equal(r.displayMs.samples,501) // 499 intervals plus two duplicates
    assert.equal(r.displayMs.hz,99.8)
    assert.equal(r.displayMs.distinctHz,99.4)
    assert.equal(r.displayMs.over12_5ms,2)
    assert.equal(r.displayMs.missed120HzSlots,4)
  }
})
