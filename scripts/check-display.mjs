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
  const camera=page.locator('#camera')
  const dmt=path.startsWith('dmt/')
  const angles=dmt?['Follow','High','Front','Side']:['Close','Wide']
  assert.ok((await camera.getAttribute('aria-label')).endsWith('view '+angles.at(-1)))
  for(const name of angles){
    await page.keyboard.press('c')
    assert.ok((await camera.getAttribute('aria-label')).endsWith('view '+name))
    if(dmt)assert.equal(await page.locator('#replayCamera').textContent(),name)
  }
  if(!dmt){
    await camera.click()
    const panel=page.locator('#cameraPanel')
    const height=panel.locator('[name=height]')
    assert.ok(await panel.isVisible())
    const guides=page.locator('#cameraGuides')
    const target=page.locator('#cameraTarget')
    const lift=panel.locator('[name=lift]'),tilt=panel.locator('[name=tilt]')
    const bottom=panel.locator('[name=bottom]')
    assert.ok(await guides.isVisible())
    assert.ok(await target.isVisible())
    assert.equal(await lift.inputValue(),'100')
    assert.equal(await tilt.inputValue(),'0')
    assert.equal(await panel.locator('[name=top]').inputValue(),'13')
    await bottom.press('End')
    assert.equal(await guides.evaluate(g=>g.style.bottom),'50%')
    await bottom.press('Home')
    assert.equal(await bottom.inputValue(),'-50')
    assert.equal(await guides.evaluate(g=>g.style.bottom),'-50%')
    const before=await capture()
    await height.press('ArrowRight')
    assert.equal(await height.inputValue(),'3.9')
    assert.ok(!(await capture()).data.equals(before.data),'height did not redraw')
    await panel.locator('[data-camera=Close]').click()
    assert.equal(await height.inputValue(),'1.7')
    await panel.locator('[name=top]').press('ArrowRight')
    assert.equal(await guides.evaluate(g=>g.style.top),'30%')
    assert.equal(await guides.evaluate(g=>g.style.bottom),'23%')
    // At Close with the highest base, the ready athlete can be framed below the picture.
    await height.press('End')
    await bottom.press('Home')
    await page.waitForFunction(()=>parseFloat(document.querySelector('#cameraTarget').style.top)>100)
    await panel.locator('#resetCamera').click()
    await panel.locator('[data-follow=always]').click()
    assert.ok(await guides.isHidden())
    assert.ok(await height.isDisabled())
    const level=await capture()
    await lift.press('Home')
    await tilt.press('End')
    assert.ok(await height.isEnabled())
    assert.ok(!(await capture()).data.equals(level.data),'tilt did not redraw')
    assert.equal(await target.evaluate(t=>t.style.top),'50%')
    await page.keyboard.press('+')
    await page.keyboard.press('c')
    assert.equal(await height.inputValue(),'3.9')
    assert.equal(await tilt.inputValue(),'0')
    assert.equal(await canvas.evaluate(c=>c.magnification),1)
    assert.equal(await bottom.inputValue(),'-50')
    await panel.locator('#resetCamera').click()
    assert.equal(await bottom.inputValue(),'12')
    await page.keyboard.press('c')
    assert.equal(await canvas.evaluate(c=>c.magnification),1.1)
    assert.equal(await tilt.inputValue(),'100')
    assert.equal(await lift.inputValue(),'0')
    await panel.locator('#resetCamera').click()
    assert.equal(await tilt.inputValue(),'0')
    assert.equal(await lift.inputValue(),'100')
    assert.ok(await guides.isVisible())
    await page.keyboard.press('c')
    await page.keyboard.press('Escape')
    assert.ok(await panel.isHidden())
    assert.ok(await target.isHidden())
    assert.equal(await page.locator('dialog[open]').count(),0)
    assert.equal(await canvas.getAttribute('data-phase'),'ready')
  }
  const initial=await capture()
  const layout=await canvas.boundingBox()
  // Zoom changes the lens on an otherwise idle frame. It must leave
  // the preset, the drawing buffer and the simulation alone.
  const value=page.getByRole('button',{name:/^Reset zoom/})
  const plus=page.getByRole('button',{name:'Zoom in',exact:true})
  const minus=page.getByRole('button',{name:'Zoom out',exact:true})
  assert.equal(await value.textContent(),'1×')
  await plus.click()
  assert.equal(await value.textContent(),'1.1×')
  assert.ok((await camera.getAttribute('aria-label')).endsWith('view '+angles.at(-1)))
  assert.deepEqual(await canvas.boundingBox(),layout)
  assert.ok(!(await capture()).data.equals(initial.data),'zoom did not redraw the ready frame')
  await minus.click()
  assert.equal(await value.textContent(),'1×')
  await canvas.hover()
  await page.mouse.wheel(0,-100)
  await page.waitForFunction(()=>document.querySelector('#stage > canvas').magnification===1.1)
  await page.keyboard.press('-')
  assert.equal(await value.textContent(),'1×')
  for(let i=0;i<12;i++)await page.keyboard.press('=')
  assert.equal(await value.textContent(),'2×')
  assert.ok(await plus.isDisabled())
  await value.click()
  for(let i=0;i<4;i++)await page.keyboard.press('-')
  assert.equal(await value.textContent(),'0.7×')
  assert.ok(await minus.isDisabled())
  await value.click()
  assert.equal(await value.textContent(),'1×')
  assert.equal(await page.evaluate(()=>document.body.dataset.view||document.querySelector('#stage > canvas').dataset.phase),'ready')
  // The same stationary scene fills the window without resetting a run
  // or swallowing the next ordinary keyboard action.
  await canvas.dblclick()
  await page.waitForFunction(()=>document.querySelector('canvas').height===innerHeight)
  assert.deepEqual(await canvas.boundingBox(),{x:0,y:0,...viewport})
  assert.equal(await page.locator('header,.deck').first().isVisible(),false)
  await page.keyboard.press('Escape')
  await page.waitForFunction(h=>document.querySelector('canvas').height===h,initial.height)
  assert.equal(await page.locator('dialog[open]').count(),0)
  assert.equal(await page.locator('.deck').isVisible(),true)
  await page.keyboard.press('Backquote')
  await page.waitForFunction(()=>document.querySelector('canvas').height===innerHeight)
  await canvas.dblclick()
  await page.waitForFunction(h=>document.querySelector('canvas').height===h,initial.height)
  assert.deepEqual((await capture()).data,initial.data)
  const cdp=await page.context().newCDPSession(page)
  for(const dpr of [2,1]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{...viewport,deviceScaleFactor:dpr,mobile:false})
    // Chrome's device override may change only the reported ratio, with
    // no media query or resize event. Wake the stationary page on focus.
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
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
    if(dpr===2){
      for(const reduced of [true,false]){
        await page.locator(dmt?'#help':'#pause').click()
        const before=await canvas.evaluate(c=>[c.width,c.height])
        await page.locator('#reduceGPU').setChecked(reduced)
        // Resizing clears the back buffer behind the open menu.
        assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]),before)
        await page.locator('#resume').click()
        const pixels=reduced?1280*720:1920*1080
        await page.waitForFunction(pixels=>{
          const canvas=document.querySelector('#stage > canvas')
          return Math.abs(canvas.width*canvas.height-pixels)<3500
        },pixels)
        assert.deepEqual(await canvas.boundingBox(),layout)
      }
    }
  }
  // Detaching drops the viewport override on some window managers.
  // Compare like-sized frames before returning to native dimensions.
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
  await cdp.detach()
  await page.setViewportSize({width:1440,height:900})
  for(const direction of ['Next','Previous']){
    await page.locator('[aria-label="'+direction+' arena"]').click({timeout:3000})
    await page.locator('#chooseArena[aria-busy=true]').waitFor({state:'detached'})
    await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    assert.equal(await canvas.evaluate(c=>c.getContext('webgl2').getError()),0)
  }
  if(!dmt){
    await camera.click()
    const box=await canvas.boundingBox()
    const x=box.x+box.width/2,y=box.y+box.height/2
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+55,y+50)
    await page.mouse.up()
    assert.ok(+await page.inputValue('#camera-height')>3.8)
    assert.ok(+await page.inputValue('#camera-offset')<0)
    await page.click('#resetCamera')
    await page.click('#loopJumps')
    await page.waitForSelector('canvas[data-bounce="1"]')
    await page.click('[data-camera=Close]')
    await page.waitForSelector('canvas[data-bounce="2"]')
    await page.click('#loopJumps')
    await page.waitForSelector('canvas[data-bounce="0"][data-phase=ready]')
  }
  assert.deepEqual(errors,[])
  await page.close()
}

// Give shader creation a deliberately slow first interval. It may not
// consume recorded ticks, even when opened directly from the selector.
async function checkReplayStart(){
  const page=await browser.newPage({viewport})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    const pending=[]
    let clock=0
    window.requestAnimationFrame=fn=>pending.push(fn)
    window.stepPicture=ms=>{
      clock=(clock||performance.now())+ms
      for(const fn of pending.splice(0))fn(clock)
      return document.body?.dataset.view
    }
  })
  try{
    await page.goto(new URL('../web/dmt/index.html?watch',import.meta.url).href)
    await page.waitForFunction(()=>window.stepPicture(10)==='replay',null,{polling:30})
    assert.equal(await page.locator('#replayCamera').textContent(),'Side')
    const result=await page.evaluate(()=>{
      const $=id=>document.getElementById(id)
      const frame=()=>Number($('seek').value)
      function begin(){
        const held=[frame()]
        for(let i=0;i<8&&$('transport').hasAttribute('aria-busy');i++){
          window.stepPicture(i?1000/120:500)
          held.push(frame())
        }
        window.stepPicture(1000/120)
        return {held,next:frame()}
      }
      const cold=begin()
      $('play').click()
      window.stepPicture(30)
      $('next').click()
      window.stepPicture(30)
      const stepped=frame()
      document.querySelector('[aria-label="Zoom in"]').click()
      window.stepPicture(30)
      const zoomed=frame()
      $('seek').value=0
      $('seek').dispatchEvent(new Event('input',{bubbles:true}))
      window.stepPicture(30)
      $('play').click()
      const restart=begin()
      $('closeReplay').click()
      window.stepPicture(10)
      $('watch').click()
      window.stepPicture(10)
      $('closeReplay').click()
      const view=window.stepPicture(10)
      return {cold,stepped,zoomed,restart,view,busy:$('transport').hasAttribute('aria-busy')}
    })
    for(const {held,next} of [result.cold,result.restart]){
      assert.ok(held.length>1&&held.every(i=>i===0))
      assert.equal(next,1)
    }
    assert.equal(result.stepped,2)
    assert.equal(result.zoomed,result.stepped)
    assert.equal(result.view,'ready')
    assert.equal(result.busy,false)
    assert.deepEqual(errors,[])
    console.log('Double Mini replay starts',result)
  }finally{await page.close()}
}

try{
  await checkReplayStart()
  await check('index.html?arena=birmingham-2023')
  await check('dmt/index.html?arena=tokyo-2019&athlete=female')
}finally{
  await browser.close()
}
