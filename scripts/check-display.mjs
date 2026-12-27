// Exercise the packaged games without the dev server. A stationary camera
// and a paused athlete must still draw after a monitor or context change.
import assert from 'node:assert/strict'
import {PNG} from 'pngjs'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')

const viewport={width:990,height:760}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-gpu',...process.platform==='darwin'?['--use-angle=metal']:[]]})

async function check(path){
  const page=await browser.newPage({viewport,deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(new URL('../web/'+path,import.meta.url).href)
  await page.waitForFunction(()=>document.querySelector('canvas[data-phase],body[data-view=ready]'))
  const canvas=page.locator('#stage > canvas')
  const capture=async()=>PNG.sync.read(await canvas.screenshot())
  const initial=await capture()
  const cdp=await page.context().newCDPSession(page)
  for(const dpr of [2,1]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{...viewport,deviceScaleFactor:dpr,mobile:false})
    await page.waitForFunction(({width,dpr})=>{
      const gl=document.querySelector('#stage > canvas').getContext('webgl2')
      return dpr===2?gl.drawingBufferWidth>width:gl.drawingBufferWidth===width
    },{width:initial.width,dpr})
    const size=await canvas.evaluate(canvas=>{
      const gl=canvas.getContext('webgl2')
      return [canvas.clientWidth,canvas.clientHeight,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.getError()]
    })
    assert.deepEqual(size.slice(0,2),[initial.width,initial.height])
    assert.equal(size[4],0)
    const scale=Math.min(dpr,Math.sqrt(1920*1080/(initial.width*initial.height)))
    assert.ok(Math.abs(size[2]-initial.width*scale)<1&&Math.abs(size[3]-initial.height*scale)<1)
    console.log(path,dpr+'x',size[2],size[3])
  }
  await cdp.detach()
  await canvas.evaluate(canvas=>new Promise((resolve,reject)=>{
    const loss=canvas.getContext('webgl2').getExtension('WEBGL_lose_context')
    canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>loss.restoreContext(),0),{once:true})
    canvas.addEventListener('webglcontextrestored',()=>requestAnimationFrame(()=>resolve()),{once:true})
    setTimeout(()=>reject(Error('WebGL context was not restored')),5000)
    loss.loseContext()
  }))
  // A successful restore event alone can leave a blank cached background.
  const restored=await capture()
  assert.equal(restored.data.length,initial.data.length)
  let difference=0
  for(let i=0;i<initial.data.length;i++)difference+=Math.abs(initial.data[i]-restored.data[i])
  const error=difference/initial.data.length
  console.log(path,'mean channel difference after restore',error)
  assert.ok(error<1)
  await page.setViewportSize({width:1440,height:900})
  for(const direction of ['Next','Previous']){
    await page.locator('[aria-label="'+direction+' arena"]').click({timeout:3000})
    await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    assert.equal(await canvas.evaluate(c=>c.getContext('webgl2').getError()),0)
  }
  assert.deepEqual(errors,[])
  await page.close()
}

try{
  await check('index.html?arena=birmingham-2023')
  await check('dmt/index.html?arena=tokyo-2019&athlete=female')
}finally{
  await browser.close()
}
