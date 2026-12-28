// Open the packaged viewer directly. Pure mesh tests do not catch scope
// errors in the GLSL assembled by the kit, skin and lighting hooks.
import assert from 'node:assert/strict'
import {PNG} from 'pngjs'
import {samePixels} from './pixels.mjs'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const out=process.argv[2]
if(out)await mkdir(out,{recursive:true})

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-gpu',...process.platform==='darwin'?['--use-angle=metal']:[]]})
function sameFrame(left,right){
  return left.equals(right)||samePixels(PNG.sync.read(left),PNG.sync.read(right))
}
async function check(athlete){
  const page=await browser.newPage({offline:true,viewport:{width:1180,height:880}})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',msg=>{
    if(msg.type()==='error'||/WebGL: INVALID/.test(msg.text()))errors.push(msg.text().slice(0,1000))
  })
  await page.goto(new URL('../../web/turntable.html?pose=standing&compare=0&athlete='+athlete,import.meta.url).href)
  await page.waitForFunction(()=>document.querySelector('#loading').hidden)
  const canvas=page.locator('#model')
  const read=async()=>Buffer.from(await canvas.evaluate(c=>c.toDataURL('image/png').split(',')[1]),'base64')
  const next=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  assert.equal(await page.locator('#bearing').inputValue(),'0')
  await page.locator('#stops button').nth(2).click()
  await next()
  const first=await read()
  if(out)await writeFile(join(out,athlete+'-front.png'),first)
  const poses=await page.locator('#poses button').allTextContents()
  assert.equal(poses.length,9)
  // Read a grid of actual resolved pixels. Detect both an empty canvas and
  // a camera that clips the crown or toes at one of the registered views.
  const frames=await page.evaluate(async()=>{
    const model=document.getElementById('model')
    const gl=model.getContext('webgl2')
    const strip=document.createElement('canvas')
    const ctx=strip.getContext('2d',{willReadFrequently:true})
    strip.width=strip.height=160
    const next=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    const frames=[]
    for(const pose of document.querySelectorAll('#poses button')){
      pose.click()
      for(const angle of document.querySelectorAll('#stops button')){
        angle.click()
        await next()
        ctx.drawImage(model,0,0,160,160)
        const {data}=ctx.getImageData(0,0,160,160)
        let area=0,margin=160
        for(let y=0;y<160;y++)for(let x=0;x<160;x++){
          const i=4*(y*160+x)
          if(Math.abs(data[i]-data[0])+Math.abs(data[i+1]-data[1])+Math.abs(data[i+2]-data[2])<60)continue
          area++
          margin=Math.min(margin,x,159-x,y,159-y)
        }
        frames.push({pose:pose.textContent,angle:angle.textContent,area,margin,error:gl.getError()})
      }
    }
    return frames
  })
  assert.deepEqual(errors,[])
  assert.equal(frames.length,poses.length*8)
  for(const face of frames){
    assert.equal(face.error,0,JSON.stringify(face))
    assert.ok(face.area>200&&face.margin>0,JSON.stringify(face))
  }
  await page.locator('#poses button').first().click()
  await page.locator('#stops button').nth(2).click()
  await canvas.evaluate(c=>new Promise((resolve,reject)=>{
    const ext=c.getContext('webgl2').getExtension('WEBGL_lose_context')
    c.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),0),{once:true})
    c.addEventListener('webglcontextrestored',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())),{once:true})
    setTimeout(()=>reject(Error('No context restoration')),7000)
    ext.loseContext()
  }))
  const after=await read()
  const a=PNG.sync.read(first).data,b=PNG.sync.read(after).data
  assert.equal(a.length,b.length)
  let error=0
  for(let i=0;i<a.length;i++)error+=Math.abs(a[i]-b[i])
  assert.ok(error/a.length<1,'Changed appearance after restore: '+error/a.length)
  const [save]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()])
  assert.match(save.suggestedFilename(),/standing-090\.png$/)
  assert.equal(await save.failure(),null)
  if(out)await save.saveAs(join(out,save.suggestedFilename()))
  await save.delete()
  // Changing the kit and either direction of the athlete switch must
  // hold the pose, viewpoint and zoom. Do this after context recovery
  // so that the second model has to use the recovered lighting.
  const selected=page.locator('#gymnast')
  assert.equal(await selected.inputValue(),athlete)
  const compare=page.locator('#compare')
  assert.equal(await compare.isVisible(),athlete==='male')
  const kit=page.locator('#kit')
  const choices=await kit.locator('option').evaluateAll(items=>items.map(item=>item.value))
  assert.equal(choices.length,21)
  await page.locator('#in').click()
  await page.locator('#more').click()
  await next()
  const held=await read()
  for(const value of choices){
    await kit.selectOption(value)
    await next()
    assert.equal(await canvas.evaluate(c=>c.getContext('webgl2').getError()),0)
  }
  await kit.selectOption('birmingham-2023')
  await next()
  const red=await read()
  assert.ok(!sameFrame(red,held),'switching the print did not change the model')
  if(out)await page.screenshot({path:join(out,athlete+'-study.png')})
  for(const who of [athlete==='male'?'female':'male',athlete]){
    await selected.selectOption(who)
    await page.waitForFunction(()=>!document.querySelector('#gymnast').disabled)
    await next()
    const label=await canvas.getAttribute('aria-label')
    assert.ok(label.toLowerCase().startsWith(who+' gymnast. standing at 91 degrees'),label)
    assert.equal(await compare.isVisible(),who==='male')
    if(who==='female')assert.ok(await page.locator('#painted').isHidden())
    assert.equal(await kit.inputValue(),'birmingham-2023')
    assert.equal(new URL(await page.getAttribute('.brand','href')).searchParams.get('leotard'),'birmingham-2023')
    const shot=await read()
    assert.equal(sameFrame(shot,red),who===athlete,'the model must switch cleanly in both directions')
  }
  await kit.selectOption('gym')
  await next()
  assert.ok(sameFrame(await read(),held),'returning to the training suit changed the held view')
  for(const width of [320,390,580,820,1024]){
    await page.setViewportSize({width,height:690})
    await next()
    const extent=await page.evaluate(()=>document.querySelector('header').scrollWidth)
    assert.ok(extent<=width,'study controls overflow at width '+width+' by '+(extent-width))
  }
  assert.deepEqual(errors,[])
  console.log(athlete,frames.length,'held views, minimum border',Math.min(...frames.map(f=>f.margin)),
    'of 160, mean channel error after restore',error/a.length,'export',save.suggestedFilename(),
    choices.length,'prints and both body switches')
  await page.close()
}
try{
  await check('male')
  await check('female')
}finally{
  await browser.close()
}
