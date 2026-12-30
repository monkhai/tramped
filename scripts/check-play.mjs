// Drive the deployed games with the same input and display clock in both
// checkouts. Count real WebGL submissions, independently of host frame rate.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {PNG} from 'pngjs'
import {gameServer} from '../web/serve.mjs'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const {BASELINE_ROOT,CHROMIUM_PATH}=process.env
const profile=process.argv[2]==='--gpu'
const skills=profile&&process.argv.includes('--skills')
const hz=Number(process.argv.slice(3).find(arg=>arg!=='--skills')??60)
if(profile)assert.ok(hz===60||hz===120,'Expected a target of 60 or 120 Hz')
const browser=await chromium.launch({executablePath:CHROMIUM_PATH,
  args:profile?['--enable-gpu',...(process.platform==='darwin'?['--use-angle=metal']:[])]:
    ['--enable-unsafe-swiftshader','--ignore-gpu-blocklist',
      ...process.argv.includes('--software')?['--use-angle=swiftshader']:[]]})

function clock(){
  let time=800,id=0,triangles=0,bytes=0,draws=0
  const pending=new Map(),gl=WebGL2RenderingContext.prototype
  for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','bufferSubData']){
    const original=gl[key]
    gl[key]=function(...args){
      const index=key.startsWith('drawArrays')?2:1
      if(key==='bufferSubData')bytes+=args[4]?args[4]*args[2].BYTES_PER_ELEMENT:args[2].byteLength
      else if(args[0]===this.TRIANGLES){
        triangles+=args[index]*(key.endsWith('Instanced')?args.at(-1):1)/3
        draws++
      }
      return original.apply(this,args)
    }
  }
  window.wallNow=performance.now.bind(performance)
  Object.defineProperty(performance,'now',{value:()=>time})
  for(const event of ['keydown','keyup']){
    addEventListener(event,e=>Object.defineProperty(e,'timeStamp',{value:time}),true)
  }
  window.requestAnimationFrame=fn=>{pending.set(++id,fn);return id}
  window.cancelAnimationFrame=id=>pending.delete(id)
  // Trampoline can finish its first draw and sleep without scheduling a second.
  window.loaded=()=>pending.size>0||!!document.querySelector('#stage canvas[data-phase=ready]')
  window.step=(dt,read=false)=>{
    time+=dt
    const batch=[...pending.values()]
    pending.clear()
    triangles=bytes=draws=0
    for(const fn of batch)fn(time)
    const canvas=document.querySelector('#stage canvas')
    const image=read&&canvas.toDataURL()
    return {triangles,bytes,draws,image,pending:pending.size,phase:canvas.dataset.phase,fall:canvas.dataset.fall}
  }
}

// Read within the draw that produced each image. Once an idle game returns
// control to the browser, WebGL is free to clear the default framebuffer.
async function restoredFrame(){
  const canvas=document.querySelector('#stage canvas'),gl=canvas.getContext('webgl2')
  const loss=gl.getExtension('WEBGL_lose_context')
  if(!loss)throw Error('Context recovery test needs WEBGL_lose_context')
  const before=window.step(0,true)
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('WebGL context did not return')),10000)
    canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>loss.restoreContext(),50),{once:true})
    canvas.addEventListener('webglcontextrestored',()=>{
      clearTimeout(timeout)
      resolve()
    },{once:true})
    loss.loseContext()
  })
  const after=window.step(0,true)
  return before.draws>0&&after.draws>0&&before.image===after.image
}

// This runs in the page. Keep input and simulation time deterministic, pace
// submissions by wall time and measure the GPU itself without reading pixels.
async function measure({hz,dmt,skills}){
  const canvas=document.querySelector('#stage canvas'),gl=canvas.getContext('webgl2')
  const debug=gl.getExtension('WEBGL_debug_renderer_info')
  const renderer=debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
  const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if(!renderer||/swiftshader|llvmpipe|software/i.test(renderer)||!timer)
    throw Error('GPU profiling needs hardware WebGL 2 with timer queries. Renderer was '+renderer)
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const now=window.wallNow, pending=[],samples=[]
  async function collect(limit){
    const start=now()
    while(pending.length>limit){
      const {query,frame}=pending[0]
      if(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){
        if(now()-start>5000)throw Error('Timed out waiting for GPU results')
        await wait(2)
        continue
      }
      if(gl.getParameter(timer.GPU_DISJOINT_EXT))throw Error('GPU timer interrupted. Repeat the measurement.')
      frame.gpu=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6
      gl.deleteQuery(query)
      pending.shift()
      if(frame.draws)samples.push(frame)
    }
  }
  // Warm the same 400 ms of animation at both refresh rates.
  for(let i=0;i<24;i++){
    window.step(1000/60)
    if(i%3===0)await wait(10)
  }
  // Use the same keyboard actions as the ranked checks, on the simulation
  // clock. A slow GPU must not move the hurdle or change a twist's timing.
  // Jump from the run-up. The new bed launches the dismount automatically.
  const pass=[[3271,'Space'],[4800,'ArrowUp'],[6900,'ArrowUp']]
  let bounce=0,twistAt=Infinity
  function press(code){
    for(const event of ['keydown','keyup']){
      window.dispatchEvent(new KeyboardEvent(event,{code,key:code,cancelable:true}))
    }
  }
  function play(ms){
    if(dmt){
      if(pass.length&&ms>=pass[0][0])press(pass.shift()[1])
    }else{
      if(canvas.dataset.phase==='air'&&Number(canvas.dataset.bounce)>bounce){
        bounce=Number(canvas.dataset.bounce)
        twistAt=ms+380
      }
      if(ms>=twistAt){press('ArrowUp');twistAt=Infinity}
    }
  }
  // Count typed-array source bytes copied by set() during each game step.
  // This is separate from WebGL uploads and excludes plain JS arrays.
  const typed=Object.getPrototypeOf(Uint8Array.prototype),set=typed.set
  let setBytes=0
  typed.set=function(source,offset){
    if(ArrayBuffer.isView(source))setBytes+=source.byteLength
    return set.call(this,source,offset)
  }
  // The live pass settles just after nine measured seconds. Including the
  // idle result screen would report 54 FPS even at a steady 60 Hz.
  const seconds=dmt?(skills?9:10):16
  const count=hz*seconds, period=1000/hz, start=now()
  for(let i=0;i<count;i++){
    const remaining=start+i*period-now()
    if(remaining>0)await wait(remaining)
    // Chromium can deliver timer results several frames at a time. Leave
    // 12 frames of headroom (100 ms at 120 Hz) to avoid stalling input.
    // Drain every outstanding query before reporting the rate.
    await collect(12)
    if(skills)play(400+i*period)
    const query=gl.createQuery()
    setBytes=0
    gl.beginQuery(timer.TIME_ELAPSED_EXT,query)
    const frame=window.step(period)
    gl.endQuery(timer.TIME_ELAPSED_EXT)
    frame.setBytes=setBytes
    pending.push({query,frame})
  }
  typed.set=set
  await collect(0)
  const elapsed=now()-start
  const tally=document.querySelectorAll('#skillTally li').length
  const advanced=skills?tally>=(dmt?2:4):dmt?Number(document.getElementById('seek').value)>1000:Number(canvas.dataset.bounce)>0
  const error=gl.getError()
  if(error!==gl.NO_ERROR||!advanced||samples.length<count/2){
    throw Error('Expected active WebGL gameplay at '+hz+' Hz, saw '+tally+' skills, '+
      samples.length+'/'+count+' drawn frames and WebGL error '+error)
  }
  const mean=key=>samples.reduce((n,f)=>n+f[key],0)/samples.length
  const times=samples.map(f=>f.gpu).sort((a,b)=>a-b)
  return {renderer,width:canvas.width,height:canvas.height,msaa:gl.getParameter(gl.SAMPLES),
    hz,skills:skills?tally:undefined,frames:samples.length,fps:+(samples.length*1000/elapsed).toFixed(1),
    gpuMs:+mean('gpu').toFixed(3),p95Ms:+times[Math.floor(times.length*.95)].toFixed(3),
    draws:+mean('draws').toFixed(1),triangles:Math.round(mean('triangles')),
    bytes:Math.round(mean('bytes')),setBytes:Math.round(mean('setBytes'))}
}

async function exercise(origin,dmt,baseline,venue){
  const page=await browser.newPage(profile?{viewport:{width:1440,height:960},deviceScaleFactor:2}:
    {viewport:{width:900,height:550}})
  const errors=[],pixels=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(clock)
  const route=venue?(dmt?'dmt/?watch=1&':'trampoline.html?')+venue:
    dmt?(skills?'dmt/?athlete=female':'dmt/?athlete=female&watch=1'):'trampoline.html'
  let triangles=0,bytes=0,frames=0
  const tick=async(ms,read=false)=>{
    const frame=await page.evaluate(([ms,read])=>window.step(ms,read),[ms,read])
    if(read){
      assert.ok(frame.triangles>0,'no draw at sample '+pixels.length)
      const png=Buffer.from(frame.image.split(',')[1],'base64')
      assert.ok(png.length>30000,'empty canvas')
      pixels.push(createHash('sha256').update(PNG.sync.read(png).data).digest('hex'))
    }
    if(ms>0&&frame.triangles>0){
      triangles+=frame.triangles
      bytes+=frame.bytes
      frames++
    }
    return frame
  }
  try{
    // The benchmark owns the WebGL elapsed-time query for the whole frame.
    const url=new URL('/'+route,origin)
    if(profile)url.searchParams.set('perf','0')
    await page.goto(url.href)
    await page.waitForFunction(()=>window.loaded(),null,{polling:60,timeout:60000})
    if(dmt&&!skills){
      // The replay starts after asynchronous feature discovery. Let its
      // opening layout settle on frame zero before measuring or seeking.
      await page.waitForFunction(()=>document.getElementById('transport').hasAttribute('aria-busy'),null,{polling:60})
      for(let i=0;i<4;i++)await tick(0)
      assert.equal(await page.locator('#transport').getAttribute('aria-busy'),null)
    }else await tick(0)
    if(profile){
      if(!dmt)await page.keyboard.down('Space')
      else if(skills)await page.keyboard.press('Space')
      const result=await page.evaluate(measure,{hz,dmt,skills})
      assert.deepEqual(errors,[])
      console.log(baseline?'before':'after',route,JSON.stringify(result))
      return []
    }
    if(venue){
      // Both independent wardrobe choices and the new foreground equipment
      // need coverage from the wide, tracking and head-on cameras.
      if(!dmt)await page.keyboard.down('Space')
      const angles=dmt?4:6
      for(let i=0;i<angles;i++){
        if(i)await page.evaluate(()=>document.getElementById('camera').click())
        if(dmt)await page.evaluate(index=>{
          const slider=document.getElementById('seek')
          slider.value=index
          slider.dispatchEvent(new Event('input',{bubbles:true}))
        },[160,715,930,1450][i])
        await tick(150,true)
        await page.evaluate(()=>document.querySelector('.camera-zoom button:last-child').click())
        await tick(40,true)
        await page.evaluate(()=>document.querySelector('.camera-zoom button:nth-child(2)').click())
        await tick(20,true)
      }
    }else if(dmt){
      for(const sample of [1,150,350,500,620,713,725,808,964,1192,1378,1585]){
        await page.evaluate(i=>{
          const slider=document.getElementById('seek')
          slider.value=i
          slider.dispatchEvent(new Event('input',{bubbles:true}))
        },sample)
        const paused=await tick(17,true)
        if(!baseline)assert.equal(paused.pending,0,'a paused replay requested another frame')
      }
    }else{
      if(!baseline)assert.equal((await tick(0)).pending,0,'the ready scene should sleep until input')
      await page.keyboard.down('ArrowLeft')
      await tick(16)
      const standby=await tick(180)
      assert.equal(standby.phase,'ready')
      const charge=await page.locator('[data-key=ArrowLeft]').evaluate(b=>parseFloat(b.style.getPropertyValue('--charge')))
      assert.ok(charge>0,'the charge bar must still fill before takeoff')
      if(!baseline)assert.equal(standby.triangles,0,'charging a stationary pose still draws')
      await page.keyboard.up('ArrowLeft')
      await page.keyboard.press('KeyR')
      await tick(0)
      await page.keyboard.down('Space')
      for(let i=1;i<=60;i++)await tick(250,i%6===0||[2,3,31,32,33,56,57].includes(i))
      await page.keyboard.up('Space')
      // The browser queues the dialog's close event, which resets the input
      // clock. Wait for it before driving a new session on synthetic time.
      await page.evaluate(()=>new Promise(resolve=>{
        document.querySelector('#menu').addEventListener('close',()=>resolve(),{once:true})
        for(const id of ['#pause','[data-minutes="1"]','#new'])document.querySelector(id).click()
      }))
      await tick(0)
      await page.keyboard.down('Space')
      let last
      for(let i=0;i<12;i++){
        await page.keyboard.down('ArrowLeft')
        await tick(350)
        await page.keyboard.up('ArrowLeft')
        last=await tick(850)
        // Another key press after a miss would restart the run.
        if(last.fall)break
      }
      for(let i=0;i<12&&last.fall==='falling';i++)last=await tick(500)
      assert.equal(last.fall,'resting')
      const timer=()=>page.locator('#clock').textContent()
      const before=await timer()
      const idle=await tick(1200)
      assert.notEqual(await timer(),before,'clock must advance while resting')
      if(!baseline)assert.equal(idle.triangles,0,'resting scene still draws')
      await page.keyboard.press('KeyC')
      assert.ok((await tick(20,true)).triangles>0,'camera did not wake')
      if(!baseline)assert.equal((await tick(20)).triangles,0)
      await page.evaluate(()=>document.getElementById('retry').click())
      assert.notEqual((await tick(50,true)).phase,'miss')
    }
    if(!baseline){
      // Change density without changing the layout, then focus the resting game.
      const client=await page.context().newCDPSession(page)
      await client.send('Emulation.setDeviceMetricsOverride',{
        mobile:false,...page.viewportSize(),deviceScaleFactor:1.25
      })
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
      assert.ok(await page.evaluate(restoredFrame),'restoring an idle WebGL context must repaint the same frame')
      const [css,actual]=await page.evaluate(()=>{
        const canvas=document.querySelector('#stage canvas')
        return [canvas.clientWidth,canvas.width]
      })
      assert.ok(Math.abs(css*1.25-actual)<=1,'game did not adjust to the new display scale')
    }
    assert.deepEqual(errors,[])
    assert.equal(await page.evaluate(()=>{
      const gl=document.querySelector('#stage canvas').getContext('webgl2')
      return gl.getError()
    }),0,'WebGL error after gameplay')
    console.log(baseline?'before':'after',route,pixels.length+' images',frames+' active frames',
      Math.round(triangles/frames)+' triangles/frame',Math.round(bytes/frames)+' buffer bytes/frame')
    return pixels
  }finally{await page.close()}
}

async function run(create,baseline){
  const server=create({site:true}).listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    const origin='http://127.0.0.1:'+server.address().port
    const frames=[...await exercise(origin,false,baseline),...await exercise(origin,true,baseline)]
    if(!profile&&process.argv.includes('--venues')){
      frames.push(...await exercise(origin,false,baseline,'arena=nanjing-2026&athlete=female&leotard=sofia-2022'))
      frames.push(...await exercise(origin,true,baseline,'arena=tokyo-2019&athlete=male&leotard=pamplona-2025'))
      frames.push(...await exercise(origin,true,baseline,'arena=st-petersburg-2018&athlete=female'))
    }
    return frames
  }finally{server.close()}
}
try{
  const base=BASELINE_ROOT&&await import(pathToFileURL(resolve(BASELINE_ROOT,'web/serve.mjs')))
  const before=base&&await run(base.gameServer,true)
  const after=await run(gameServer,false)
  if(before&&!profile){
    assert.deepEqual(after,before)
    console.log(after.length+' gameplay frames match pixel for pixel')
  }
}finally{await browser.close()}
