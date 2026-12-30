// Optional hardware test of the two actual desktop bundles. Drive distinct
// 120 Hz playback frames in bounded batches and include GPU completion.
// CADENCE=1 instead traces the browser playing at its actual refresh rate.
import {once} from 'node:events'
import {strict as assert} from 'node:assert'
import {pathToFileURL} from 'node:url'

// Both modes use the same passage and five seconds of playback. Double
// Mini needs overlapping windows for the approach and landing compression.
export function playback(peak,landing){
  const count=600,warmup=36,stepMs=50
  // Clicking the Trampoline demo resets its clock. The first synthetic
  // callback establishes time zero, even when that step is a 50 ms seek.
  // Double Mini has already drawn replay frame zero before measure().
  const passage=(steps,reset=0)=>({skipMs:steps*stepMs,startMs:steps*stepMs+warmup*1000/120-reset})
  // At 0.85× the second strike is at 6.12 s and the landing at 8.40 s.
  // Keep each window inside the moving part of the example.
  const dmt=passage(landing?70:peak?24:0)
  return {count,warmup,stepMs,peak,landing,durationMs:count*1000/120,
    trampoline:passage(peak?248:0,peak?stepMs:1000/120),dmt}
}

function stats(a){
  if(!a.length)return null
  a.sort((x,y)=>x-y)
  const q=p=>Number(a[Math.floor(p*(a.length-1))].toFixed(2))
  return {samples:a.length,median:q(.5),p95:q(.95),p99:q(.99),max:q(1)}
}

// Keep the original strict comparison against the observed upper bound.
// Only count a definite crossing when the lower bound clears it too.
// Compare unrounded values before stats() sorts or rounds anything.
export function completion(brackets){
  const lower=brackets.map(b=>b.lower),upper=brackets.map(b=>b.upper)
  const missed=upper.filter(t=>t>1000/120).length
  const confirmedMissed=lower.filter(t=>t>1000/120).length
  const overTwoFrames=upper.filter(t=>t>2000/120).length
  const confirmedOverTwoFrames=lower.filter(t=>t>2000/120).length
  return {missed,confirmedMissed,indeterminateMissed:missed-confirmedMissed,
    overTwoFrames,confirmedOverTwoFrames,indeterminateOverTwoFrames:overTwoFrames-confirmedOverTwoFrames,
    completionMs:stats(upper),completionLowerMs:stats(lower),
    bracketWidthMs:stats(brackets.map(b=>b.upper-b.lower))}
}

// Retain the entire gap if it crosses either edge of the sample. Report
// the actual span too, so a stall never disappears into a clipped edge.
function gaps(times,begin,end){
  times.sort((a,b)=>a-b)
  const delta=[]
  for(let i=1;i<times.length;i++){
    if(times[i]>begin&&times[i-1]<end)delta.push(times[i]-times[i-1])
  }
  if(!delta.length)return null
  const span=delta.reduce((sum,t)=>sum+t,0)
  // On macOS Chrome can assign two frames the same presentation time,
  // with up to one microsecond of rounding in the trace. Keep every event
  // in the raw rate and the gap count. Report distinct times separately.
  const coincident=delta.filter(ms=>ms<.002).length
  return {...stats(delta),spanMs:+span.toFixed(2),hz:+(delta.length*1000/span).toFixed(1),
    coincident,distinctHz:+((delta.length-coincident)*1000/span).toFixed(1),
    over12_5ms:delta.filter(x=>x>12.5).length,
    missed120HzSlots:delta.reduce((sum,t)=>sum+Math.max(0,Math.round(t*120/1000)-1),0)}
}

// Use compositor feedback timestamps, separately from rAF callbacks.
// In headless mode the display is virtual. WINDOWED=1 runs on the host
// display with its current settings and a temporary browser profile.
export async function cadence(browser,page,plan){
  await page.waitForFunction(()=>document.querySelector('canvas[data-phase],body[data-view=replay]')&&
    !document.querySelector('#transport[aria-busy=true]'))
  const trace=await browser.newBrowserCDPSession()
  const presented=[]
  let marker
  trace.on('Tracing.dataCollected',({value})=>{
    for(const event of value){
      if(event.name==='Display::FrameDisplayed')presented.push(event.ts/1000)
      if(event.name==='bench-render-origin')marker=event.ts/1000
    }
  })
  // Anchor Chrome's monotonic trace timestamps to the page's rAF clock.
  // Starting the trace after a wall-clock sleep can shift the passage.
  await trace.send('Tracing.start',{categories:'disabled-by-default-display.framedisplayed,blink.user_timing',transferMode:'ReportEvents'})
  const sample=await page.evaluate(async({trampoline,dmt,durationMs})=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    const anchor=performance.mark('bench-render-origin').startTime
    const demo=document.getElementById('demo')
    if(demo)demo.click()
    else{
      // ?watch autoplays during navigation and trace setup. Use the
      // normal replay transport to pause on zero for one native callback.
      const seek=document.getElementById('seek')
      seek.value='0'
      seek.dispatchEvent(new Event('input',{bubbles:true}))
    }
    const next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    let first=await next()
    if(!demo){
      document.getElementById('play').click()
      // Match the synthetic passage to the replay clock, including a
      // restart from frame zero after a seek. No gameplay frame is skipped.
      const controls=document.getElementById('transport')
      for(let i=0;controls.getAttribute('aria-busy')==='true';i++){
        if(i>=12)throw Error('Double Mini replay did not start')
        first=await next()
      }
    }
    const passage=demo?trampoline:dmt
    const begin=first+passage.startMs,end=begin+durationMs
    const times=[first]
    await new Promise(resolve=>{
      function frame(t){
        times.push(t)
        if(t<end)requestAnimationFrame(frame)
        else requestAnimationFrame(resolve) // allow presentation feedback to arrive
      }
      requestAnimationFrame(frame)
    })
    return {times,begin,end,anchor,passage,size:[gl.drawingBufferWidth,gl.drawingBufferHeight],error:gl.getError()}
  },plan)
  const done=new Promise(resolve=>trace.once('Tracing.tracingComplete',resolve))
  await trace.send('Tracing.end')
  await done
  await trace.detach()
  if(presented.length&&marker==null)throw Error('Missing cadence trace clock marker')
  const offset=marker==null?0:marker-sample.anchor
  return {size:sample.size,error:sample.error,windowed:process.env.WINDOWED==='1',
    peak:plan.peak,landing:plan.landing,...sample.passage,durationMs:plan.durationMs,
    callbackMs:gaps(sample.times,sample.begin,sample.end),
    displayMs:gaps(presented,sample.begin+offset,sample.end+offset)}
}

function clock(){
  const callbacks=[]
  let now=0
  window.requestAnimationFrame=callback=>callbacks.push(callback)
  window.drawFrame=(dt=1000/120)=>{
    now=(now||performance.now())+dt
    for(const f of callbacks.splice(0))f(now)
    return document.querySelector('canvas[data-phase],body[data-view=replay]')!==null
  }
}

export async function measure({count,warmup,stepMs,trampoline,dmt,durationMs,batch,timed,peak,landing,deadlines,pipeline}){
  const canvas=document.querySelector('canvas')
  const gl=canvas.getContext('webgl2')
  const info=gl.getExtension('WEBGL_debug_renderer_info')
  const timer=timed&&gl.getExtension('EXT_disjoint_timer_query_webgl2')
  let rendered=false
  const clear=gl.clear.bind(gl)
  gl.clear=bits=>{
    if(bits&gl.COLOR_BUFFER_BIT)rendered=true
    clear(bits)
  }
  const gpu=[],cpu=[],pending=[],latency=[],work=[],submitted=[],fences=[]
  const channel=new MessageChannel()
  const yieldTask=()=>new Promise(resolve=>{
    channel.port1.onmessage=()=>resolve()
    channel.port2.postMessage(0)
  })
  function submit(start,target){
    // A first poll may already succeed. The fence cannot have signalled
    // before insertion, but it can signal before flush() returns.
    const lower=target==null?null:performance.now()
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    gl.flush()
    fences.push({fence,start,target,lower,timeout:performance.now()+5000})
  }
  // WebGL exposes the fence only after returning to the event loop.
  // Poll oldest first, yielding to the next draw at its scheduled time.
  async function drain(until=Infinity,keep=0){
    while(fences.length>keep&&performance.now()<until){
      await yieldTask()
      const {fence,start,target,timeout}=fences[0]
      const poll=performance.now()
      if(poll>timeout)throw Error('GPU completion timed out')
      const status=gl.clientWaitSync(fence,0,0)
      // Use the time *before* the negative poll. A deschedule during
      // the call, or a whole intervening draw, is not proof of GPU work.
      if(status===gl.TIMEOUT_EXPIRED){
        fences[0].lower=poll
        continue
      }
      gl.deleteSync(fence)
      if(status===gl.WAIT_FAILED)throw Error('GPU completion failed')
      const end=performance.now()
      if(start!=null&&batch===1)work.push(end-start)
      if(target!=null)latency.push({lower:fences[0].lower-target,upper:end-target})
      fences.shift()
    }
  }
  submit()
  await drain()
  const firstDrawMs=Math.round(performance.now())
  const demo=document.getElementById('demo')
  if(demo)demo.click()
  else{
    // Finish the opening hold on the synthetic clock. Polling at the
    // browser driver's 50 ms startup interval would inflate firstDrawMs.
    const controls=document.getElementById('transport')
    for(let i=0;controls?.getAttribute('aria-busy')==='true';i++){
      if(i>=12)throw Error('Double Mini replay did not start')
      window.drawFrame()
    }
  }
  const passage=demo?trampoline:dmt
  for(let t=0;t<passage.skipMs;t+=stepMs)window.drawFrame(stepMs)
  for(let i=0;i<warmup;i++)window.drawFrame()
  submit()
  await drain()
  const begin=performance.now()
  for(let frame=0;frame<count;frame++){
    // A locked or virtual display can't give us a 120 Hz presentation
    // trace. Optionally submit at wall-clock deadlines instead. Include
    // late wakeups and queueing in the observed time to GPU completion.
    const target=begin+frame*1000/120
    if(deadlines){
      if(pipeline)await drain(target)
      const wait=target-performance.now()
      if(wait>1)await new Promise(resolve=>setTimeout(resolve,Math.floor(wait)))
      while(performance.now()<target)await yieldTask()
    }
    rendered=false
    if(timer){
      const query=gl.createQuery()
      pending.push(query)
      gl.beginQuery(timer.TIME_ELAPSED_EXT,query)
    }
    const start=performance.now()
    window.drawFrame()
    cpu.push(performance.now()-start)
    if(!rendered)throw Error('Missing draw at frame '+frame)
    if(timer)gl.endQuery(timer.TIME_ELAPSED_EXT)
    if((frame+1)%batch===0||frame===count-1){
      submit(start,deadlines?target:null)
      if(deadlines)submitted.push(performance.now()-target)
      await drain(Infinity,pipeline&&frame!==count-1?1:0)
      if(!timer)continue
      const invalid=gl.getParameter(timer.GPU_DISJOINT_EXT)
      for(const query of pending.splice(0)){
        if(!invalid&&gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){
          const ns=gl.getQueryParameter(query,gl.QUERY_RESULT)
          if(ns>0)gpu.push(ns/1e6)
        }
        gl.deleteQuery(query)
      }
    }
  }
  const elapsed=performance.now()-begin
  channel.port1.close()
  channel.port2.close()
  return {
    renderer:info&&gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
    size:[gl.drawingBufferWidth,gl.drawingBufferHeight],
    samples:gl.getParameter(gl.SAMPLES),firstDrawMs,batch,peak,landing,...passage,durationMs,
    fps:Number((count*1000/elapsed).toFixed(1)),cpuMs:cpu,gpuMs:gpu,
    latency,work,submitted,
    end:demo?{bounce:canvas.dataset.bounce,y:canvas.dataset.centerY}:document.getElementById('time').textContent,
    error:gl.getError()
  }
}

async function main(){
  const {gameServer}=await import('../web/serve.mjs')
  const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
  const server=gameServer()
  const pipeline=process.env.PIPELINE==='1'
  const deadlines=pipeline||process.env.DEADLINES==='1'
  const batch=deadlines?1:Number(process.env.BATCH??12)
  assert.ok(Number.isInteger(batch)&&batch>0&&batch<=60,'BATCH must be between 1 and 60')
  const realTime=process.env.CADENCE==='1'
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:process.env.WINDOWED!=='1',
    args:['--enable-gpu',...process.platform==='darwin'?['--use-angle=metal']:[]]})
  try{
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    console.log('Chromium',browser.version())
    const routes=process.argv.slice(2)
    if(!routes.length)routes.push('/','/?arena=birmingham-2023','/?arena=sofia-2022&athlete=female',
      '/dmt/?watch','/dmt/?arena=tokyo-2019&athlete=female&watch')
    for(const route of routes){
      const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:Number(process.env.DPR||1)})
      const errors=[]
      page.on('console',m=>{if(m.type()==='error'||m.text().includes('Using CPU lighting'))errors.push(m.text())})
      page.on('pageerror',e=>errors.push(e.message))
      if(!realTime)await page.addInitScript(clock)
      // The benchmark owns WebGL timer queries, even on preview builds.
      const url=new URL(route,'http://127.0.0.1:'+server.address().port)
      url.searchParams.set('perf','0')
      await page.goto(url.href)
      const plan=playback(process.env.PEAK==='1',process.env.LANDING==='1')
      if(!realTime)await page.waitForFunction(()=>window.drawFrame(),null,{polling:50})
      const result=realTime?await cadence(browser,page,plan):
        await page.evaluate(measure,{...plan,batch,timed:!deadlines&&process.env.TIMERS!=='0',deadlines,pipeline})
      if(!realTime){
        result.cpuMs=stats(result.cpuMs)
        result.gpuMs=stats(result.gpuMs)
        if(batch===1)result.workMs=stats(result.work)
        delete result.work
        if(deadlines){
          assert.equal(result.latency.length,plan.count)
          result.pipeline=pipeline
          result.submitMs=stats(result.submitted)
          Object.assign(result,completion(result.latency))
        }
        delete result.submitted
        delete result.latency
      }
      console.log(route,JSON.stringify(result))
      assert.deepEqual(errors,[])
      assert.equal(result.error,0)
      await page.close()
    }
  }finally{
    await browser.close()
    server.close()
  }
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
