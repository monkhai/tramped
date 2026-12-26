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
const browser=await chromium.launch({executablePath:CHROMIUM_PATH,
  args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})

function clock(){
  let time=800,id=0,triangles=0,bytes=0
  const pending=new Map(),gl=WebGL2RenderingContext.prototype
  for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','bufferSubData']){
    const original=gl[key]
    gl[key]=function(...args){
      const index=key.startsWith('drawArrays')?2:1
      if(key==='bufferSubData')bytes+=args[4]?args[4]*args[2].BYTES_PER_ELEMENT:args[2].byteLength
      else if(args[0]===this.TRIANGLES)triangles+=args[index]*(key.endsWith('Instanced')?args.at(-1):1)/3
      return original.apply(this,args)
    }
  }
  Object.defineProperty(performance,'now',{value:()=>time})
  for(const event of ['keydown','keyup']){
    addEventListener(event,e=>Object.defineProperty(e,'timeStamp',{value:time}),true)
  }
  window.requestAnimationFrame=fn=>{pending.set(++id,fn);return id}
  window.cancelAnimationFrame=id=>pending.delete(id)
  window.loaded=()=>pending.size>0
  window.step=(dt,read=false)=>{
    time+=dt
    const batch=[...pending.values()]
    pending.clear()
    triangles=bytes=0
    for(const fn of batch)fn(time)
    const canvas=document.querySelector('#stage canvas')
    const image=read&&canvas.toDataURL()
    return {triangles,bytes,image,pending:pending.size,phase:canvas.dataset.phase,fall:canvas.dataset.fall}
  }
}

async function exercise(origin,dmt,baseline){
  const page=await browser.newPage({viewport:{width:900,height:550}})
  const errors=[],pixels=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(clock)
  const route=dmt?'dmt/?athlete=female&watch=1':'trampoline.html'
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
    await page.goto(origin+'/'+route)
    await page.waitForFunction(()=>window.loaded(),null,{polling:60,timeout:60000})
    await tick(0)
    if(dmt){
      for(const sample of [713,725,808,964,1192,1378,1585]){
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
    assert.deepEqual(errors,[])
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
    return [...await exercise(origin,false,baseline),...await exercise(origin,true,baseline)]
  }finally{server.close()}
}
try{
  const base=BASELINE_ROOT&&await import(pathToFileURL(resolve(BASELINE_ROOT,'web/serve.mjs')))
  const before=base&&await run(base.gameServer,true)
  const after=await run(gameServer,false)
  if(before){
    assert.deepEqual(after,before)
    console.log(after.length+' gameplay frames match pixel for pixel')
  }
}finally{await browser.close()}
