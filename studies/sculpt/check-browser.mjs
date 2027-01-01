// Run on the actual offline page after build:sculpt. No capture hooks required.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {angles,names} from '../../web/visuals/stills.js'
import {tracks,sequences} from './motion.js'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')
const output=process.env.SCULPT_SCREENSHOTS
if(output)await mkdir(output,{recursive:true})
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']
})
const errors=[]
const url=new URL('../../dist/sculpt.html',import.meta.url).href

function open({width,height},mobile=false){
  return browser.newPage({
    viewport:{width,height},hasTouch:mobile,isMobile:mobile,
    reducedMotion:'reduce',locale:'en-US'
  }).then(async page=>{
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('External dependency '+r.url())})
    await page.goto(url)
    await page.waitForSelector('body[data-ready=true]')
    return page
  })
}

async function snap(page,name){
  if(!output)return
  await page.mouse.move(1,1)
  await page.screenshot({path:output+'/'+name+'.png'})
}

// Read back the rendered silhouette, independent of the fitted vertex bounds.
// Sampling the paper also catches a missing crop or a stale overlay on scrub.
async function sample(page,id='model'){
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const result=await page.evaluate(id=>{
    const source=document.getElementById(id)
    const gl=id==='model'?source.getContext('webgl2'):null
    const tile=document.createElement('canvas')
    const size=160
    tile.width=tile.height=size
    const ctx=tile.getContext('2d')
    ctx.drawImage(source,0,0,size,size)
    const {data}=ctx.getImageData(0,0,size,size)
    let pixels=0,edge=0,stamp=0
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<100)continue
      const x=(i/4)%size,y=Math.floor(i/(4*size))
      if(Math.min(x,y,size-1-x,size-1-y)<1)edge++
      pixels++
      stamp=(Math.imul(stamp,31)+i+data[i])|0
    }
    return {pixels,edge,stamp,error:gl?.getError()??0}
  },id)
  const context=await page.locator('#take').inputValue()+' '+id+' '+JSON.stringify(result)
  assert.equal(result.error,0,context)
  assert.ok(result.pixels>60,context)
  assert.equal(result.edge,0,context)
  return result.stamp
}

async function layout(page){
  const overflow=await page.evaluate(()=>{
    const nodes=document.querySelectorAll('header button,footer button,.camera button,#take,#rate,#scrub')
    return [...nodes].filter(el=>{
      const r=el.getBoundingClientRect()
      return r.width&&r.height&&(r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5)
    }).map(el=>el.id||el.textContent)
  })
  assert.deepEqual(overflow,[],JSON.stringify(page.viewportSize())+' controls offscreen')
}

async function desktop(){
  const page=await open({width:1500,height:980})
  const click=selector=>page.locator(selector).click()
  const current=()=>page.locator('#scrub').inputValue()
  const select=id=>page.locator('#take').selectOption(id)
  const pose=async name=>{
    await click('#poses')
    await click('#sheets [data-name="'+name+'"]')
    await sample(page)
    await sample(page,'paper')
    assert.ok((await page.locator('#ref-name').textContent()).startsWith(names[name]))
  }
  assert.equal(await page.locator('body').getAttribute('data-mode'),'compare')
  assert.equal(await current(),'20')
  await layout(page)
  await snap(page,'tuck')
  assert.equal(await page.locator('#views button').count(),angles.length)
  const views=new Set()
  for(const angle of angles){
    await click('#views [aria-label="'+angle+'°"]')
    views.add(await sample(page))
    await sample(page,'paper')
    assert.equal(await page.locator('#bearing').textContent(),angle+'°')
  }
  assert.equal(views.size,8)
  await page.keyboard.press(']')
  await page.keyboard.press(']')
  const sculpt=await sample(page)
  await click('#base')
  assert.notEqual(await sample(page),sculpt)
  await page.keyboard.press('b')
  assert.equal(await sample(page),sculpt)
  await click('button[data-mode=overlay]')
  await page.locator('#opacity').fill('32')
  await click('#lock')
  const paper=await sample(page,'paper')
  assert.equal(await page.locator('#paper').evaluate(el=>el.style.opacity),'0.32')
  await page.locator('#scrub').fill('15.75')
  assert.equal(await current(),'15.75')
  assert.equal(await sample(page,'paper'),paper,'locked art moves on scrub')
  await page.keyboard.press('ArrowRight')
  assert.equal(await current(),'16')
  await page.keyboard.press('Shift+ArrowLeft')
  assert.equal(await page.locator('#counter').textContent(),'15.75 / 41')
  await click('#back')
  assert.equal(await current(),'15')
  await click('#stops button:nth-child(2)')
  await click('#lock')
  await snap(page,'overlay')
  await click('button[data-mode=model]')
  await page.mouse.move(700,360)
  await page.mouse.down()
  await page.mouse.move(925,420,{steps:4})
  await page.mouse.up()
  await sample(page)
  assert.notEqual(await page.locator('#bearing').textContent(),'45°')
  await click('#plus')
  await page.waitForFunction(()=>document.querySelector('#reset').textContent==='125%')
  await page.locator('#model').dblclick()
  await page.waitForFunction(()=>document.querySelector('#reset').textContent==='100%')
  await click('#views [aria-label="45°"]')
  await click('#spin')
  await page.waitForFunction(()=>document.querySelector('#bearing').textContent!=='45°')
  await click('button[data-mode=compare]')
  await click('#views [aria-label="45°"]')
  assert.equal(await page.locator('#spin').getAttribute('aria-pressed'),'false')
  for(const name of Object.keys(names))await pose(name)
  await pose('seat')
  const seat=await sample(page)
  await snap(page,'seat')
  await click('#next-pose')
  assert.notEqual(await page.locator('#take').inputValue(),'seat')
  await click('#prior-pose')
  assert.equal(await page.locator('#take').inputValue(),'seat')
  await click('#resume')
  await click('#lock')
  await pose('seat')
  assert.equal(await sample(page),seat,'motion lock leaked into still pose')
  await click('#resume')
  assert.equal(await page.locator('#lock').getAttribute('aria-pressed'),'true')
  for(const id of [...tracks,...Object.keys(sequences)]){
    await select(id)
    const last=Number(await page.locator('#scrub').getAttribute('max'))
    const frames=[]
    for(const at of [0,last*.5,last]){
      await page.locator('#scrub').fill(String(at))
      frames.push(await sample(page))
    }
    assert.notEqual(frames[0],frames[1],id)
    assert.notEqual(frames[1],frames[2],id)
    const stops=id.split('-')
    assert.equal(frames[0]===frames[2],stops[0]===stops.at(-1),id)
  }
  await select('takeoff-tuck-straight')
  await click('#play')
  await page.waitForFunction(()=>Number(document.querySelector('#scrub').value)>0)
  await click('#play')
  assert.ok(+await current()>0&&+await current()<41)
  await page.locator('#rate').selectOption('1')
  await click('#play')
  await page.waitForFunction(()=>document.querySelector('#play').ariaLabel==='Play')
  assert.equal(await current(),'41')
  await sample(page)
  await click('#loop')
  await click('#play')
  await page.waitForFunction(()=>document.querySelector('#scrub').value==='41')
  await page.waitForFunction(()=>document.querySelector('#scrub').value==='0')
  assert.equal(await page.locator('#play').getAttribute('aria-label'),'Pause')
  await click('#help')
  assert.equal(await page.locator('#play').getAttribute('aria-label'),'Play')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#guide').isVisible(),false)
  await page.close()
  console.log('Desktop · 8 views, all sheets and clips, base / sculpt, overlay, camera, scrub and playback')
}

async function mobile(){
  const page=await open({width:390,height:844},true)
  await layout(page)
  await sample(page)
  await sample(page,'paper')
  await snap(page,'phone')
  await page.locator('button[data-mode=model]').tap()
  await page.locator('#views button').first().tap()
  await sample(page)
  await snap(page,'phone-model')
  await page.locator('#poses').tap()
  await page.locator('#sheets [data-name=seat]').tap()
  await layout(page)
  await page.locator('#resume').tap()
  await page.locator('button[data-mode=compare]').tap()
  for(const [width,height] of [[844,390],[820,720],[360,740],[1280,720]]){
    await page.setViewportSize({width,height})
    await sample(page)
    await sample(page,'paper')
    await layout(page)
    await snap(page,'compare-'+width)
  }
  await page.close()
  console.log('Touch · portrait, landscape, tablet and narrow screens')
}

try{
  await desktop()
  await mobile()
  assert.deepEqual(errors,[])
  console.log('No external requests, page, console or WebGL errors')
}finally{
  await browser.close()
}
