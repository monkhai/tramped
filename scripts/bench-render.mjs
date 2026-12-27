// Optional hardware test of the two actual desktop bundles. Drive distinct
// 120 Hz playback frames in bounded batches and include GPU completion.
// CADENCE=1 instead traces the browser playing at its actual refresh rate.
import {once} from 'node:events'
import {strict as assert} from 'node:assert'
import {gameServer} from '../web/serve.mjs'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')

function stats(a){
  if(!a.length)return null
  a.sort((x,y)=>x-y)
  const q=p=>Number(a[Math.floor(p*(a.length-1))].toFixed(2))
  return {samples:a.length,median:q(.5),p95:q(.95),p99:q(.99),max:q(1)}
}

function gaps(times){
  if(times.length<2)return null
  times.sort((a,b)=>a-b)
  const delta=times.slice(1).map((t,i)=>t-times[i])
  return {...stats(delta),hz:+(delta.length*1000/(times.at(-1)-times[0])).toFixed(1),
    over12_5ms:delta.filter(x=>x>12.5).length}
}

// Use compositor feedback timestamps, separately from rAF callbacks.
// In headless mode the display is virtual. WINDOWED=1 runs on the host
// display with its current settings and a temporary browser profile.
async function cadence(browser,page){
  await page.waitForFunction(()=>document.querySelector('canvas[data-phase],body[data-view=replay]'))
  await page.evaluate(()=>document.getElementById('demo')?.click())
  await page.waitForTimeout(450)
  const trace=await browser.newBrowserCDPSession()
  const presented=[]
  trace.on('Tracing.dataCollected',({value})=>{
    for(const event of value)if(event.name==='Display::FrameDisplayed')presented.push(event.ts/1000)
  })
  await trace.send('Tracing.start',{categories:'disabled-by-default-display.framedisplayed',transferMode:'ReportEvents'})
  const sample=await page.evaluate(async()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    const times=[]
    await new Promise(resolve=>{
      function frame(t){
        times.push(t)
        if(t-times[0]<5000)requestAnimationFrame(frame)
        else resolve()
      }
      requestAnimationFrame(frame)
    })
    return {times,size:[gl.drawingBufferWidth,gl.drawingBufferHeight],error:gl.getError()}
  })
  const done=new Promise(resolve=>trace.once('Tracing.tracingComplete',resolve))
  await trace.send('Tracing.end')
  await done
  await trace.detach()
  return {size:sample.size,error:sample.error,windowed:process.env.WINDOWED==='1',
    callbackMs:gaps(sample.times),displayMs:gaps(presented)}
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

async function measure({count,batch,timed,peak,landing,deadlines,pipeline}){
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
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    gl.flush()
    fences.push({fence,start,target,timeout:performance.now()+5000})
  }
  // WebGL exposes the fence only after returning to the event loop.
  // Poll oldest first, yielding to the next draw at its scheduled time.
  async function drain(until=Infinity,keep=0){
    while(fences.length>keep&&performance.now()<until){
      await yieldTask()
      const {fence,start,target,timeout}=fences[0]
      if(performance.now()>timeout)throw Error('GPU completion timed out')
      const status=gl.clientWaitSync(fence,0,0)
      if(status===gl.TIMEOUT_EXPIRED)continue
      gl.deleteSync(fence)
      if(status===gl.WAIT_FAILED)throw Error('GPU completion failed')
      const end=performance.now()
      if(start!=null&&batch===1)work.push(end-start)
      if(target!=null)latency.push(end-target)
      fences.shift()
    }
  }
  submit()
  await drain()
  const firstDrawMs=Math.round(performance.now())
  const demo=document.getElementById('demo')
  if(demo)demo.click()
  // The run-up and opening bounces don't cover inverted twists, full
  // camera travel or the second bed strike. Seek before the warmup.
  // Double Mini needs two overlapping windows to include both the
  // approach and the compression of the landing cover after dismount.
  const skip=demo?(peak?248:0):landing?98:peak?58:0
  for(let i=0;i<skip;i++)window.drawFrame(50)
  for(let i=0;i<36;i++)window.drawFrame()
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
    samples:gl.getParameter(gl.SAMPLES),firstDrawMs,batch,peak,skipMs:skip*50,
    fps:Number((count*1000/elapsed).toFixed(1)),cpuMs:cpu,gpuMs:gpu,
    latency,work,submitted,
    end:demo?{bounce:canvas.dataset.bounce,y:canvas.dataset.centerY}:document.getElementById('time').textContent,
    error:gl.getError()
  }
}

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
    await page.goto('http://127.0.0.1:'+server.address().port+route)
    if(!realTime)await page.waitForFunction(()=>window.drawFrame(),null,{polling:50})
    const result=realTime?await cadence(browser,page):
      await page.evaluate(measure,{count:600,batch,timed:!deadlines&&process.env.TIMERS!=='0',
        peak:process.env.PEAK==='1',landing:process.env.LANDING==='1',deadlines,pipeline})
    if(!realTime){
      result.cpuMs=stats(result.cpuMs)
      result.gpuMs=stats(result.gpuMs)
      if(batch===1)result.workMs=stats(result.work)
      delete result.work
      if(deadlines){
        assert.equal(result.latency.length,600)
        result.pipeline=pipeline
        result.submitMs=stats(result.submitted)
        result.completionMs=stats(result.latency)
        result.missed=result.latency.filter(t=>t>1000/120).length
        result.overTwoFrames=result.latency.filter(t=>t>2000/120).length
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
