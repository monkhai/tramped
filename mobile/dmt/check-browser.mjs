// Exercise the actual standalone files with real Chromium touch events.
// The test owns the display clock so a busy host can't move the hurdle tap.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const capture=process.env.DMT_SCREENSHOTS
if(capture)await mkdir(capture,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,...(process.env.DMT_GPU?
  {channel:'chromium',args:['--enable-gpu','--ignore-gpu-blocklist']}:
  {args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})})

function clock(){
  let time=800,id=0
  const queue=new Map()
  Object.defineProperty(performance,'now',{value:()=>time})
  window.requestAnimationFrame=fn=>{queue.set(++id,fn);return id}
  window.cancelAnimationFrame=handle=>queue.delete(handle)
  window.loaded=()=>queue.size>0
  for(const type of ['pointerdown','pointerup','pointermove','keydown','keyup']){
    window.addEventListener(type,e=>Object.defineProperty(e,'timeStamp',{value:time}),true)
  }
  window.renderTick=tick=>{
    const next=800+tick*5/.732026
    do{
      time=Math.min(next,time+350)
      const batch=Array.from(queue.values())
      queue.clear()
      for(const fn of batch)fn(time)
    }while(time<next)
  }
}
async function exercise(mobile,keyboard=false,athlete='male',web=!mobile){
  const errors=[]
  const page=await browser.newPage({deviceScaleFactor:1,hasTouch:true,isMobile:mobile,
    viewport:mobile?{width:393,height:852}:{width:1180,height:720}})
  try{
    const protocol=await page.context().newCDPSession(page)
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(clock)
    const url=new URL(web?'../../web/dmt/index.html':'build/DoubleMini.html',import.meta.url)
    if(athlete==='female')url.searchParams.set('athlete',athlete)
    await page.goto(url.href)
    await page.waitForFunction(()=>window.loaded(),null,{polling:80,timeout:45000})
    const primary=web?'#primary':'[data-key=Space]'
    const tick=at=>page.evaluate(at=>window.renderTick(at),at)
    const centre=async(selector,id=0)=>{
      const box=await page.locator(selector).boundingBox()
      assert.ok(box,selector+' is missing')
      return {id,x:box.x+box.width/2,y:box.y+box.height/2}
    }
    const touch=(...points)=>protocol.send('Input.dispatchTouchEvent',{type:points.length?'touchStart':'touchEnd',touchPoints:points})
    const snap=async n=>{
      const prefix=athlete==='female'?'female-':''
      if(capture&&!keyboard)await page.screenshot({path:capture+'/'+prefix+(web?(mobile?'web-phone':'desktop'):'ios')+'-'+n+'.png'})
    }
    const actionName=()=>page.locator(web?'#action':primary).innerText().then(x=>x.trim())
    if(mobile)assert.equal(await page.locator(primary).isVisible(),false,'Run must wait for the 3D view')
    await tick(0)
    assert.ok((await page.locator('canvas').first().getAttribute('aria-label')).toLowerCase().startsWith(athlete+' gymnast'))
    assert.doesNotMatch(await page.locator('body').innerText(),/Spotter/i)
    assert.equal(await actionName(),'Run')
    const run=await centre(primary)
    const press=async()=>keyboard?page.keyboard.down('Space'):touch(run)
    const release=async()=>keyboard?page.keyboard.up('Space'):touch()
    await snap('ready')
    await press()
    await tick(32)
    await release()
    await tick(500)
    assert.equal(await actionName(),'Jump','Lifting a finger should not jump')
    assert.deepEqual(await centre(primary),run)
    await tick(554)
    await snap('jump')
    await tick(556)
    await press()
    await tick(563)
    await release()
    await tick(566)
    if(mobile){
      await touch(await centre('[data-key=ArrowRight]',1))
      if(web){
        await tick(605)
        const charge=key=>page.locator('[data-key='+key+']').evaluate(el=>parseFloat(el.style.getPropertyValue('--charge')))
        const partial=await charge('ArrowRight')
        assert.ok(partial>0&&partial<100)
        assert.equal(await charge('ArrowLeft'),0)
        await snap('partial-charge')
      }
      await tick(684)
      await snap('charge')
      await tick(690)
      await touch()
      const pike=await centre('[data-key=KeyD]')
      await touch(pike)
      await tick(811)
      await snap('pike')
      await tick(833)
      await touch(pike,await centre('[data-key=ArrowUp]',1))
      await tick(840)
      await snap('twist')
      await tick(842)
      await touch()
    }
    await tick(859)
    assert.equal(await actionName(),'Lift')
    await press()
    await release()
    await tick(1008)
    await snap('lift')
    await tick(1650)
    await snap('result')
    const result=await page.locator('#result').innerText()
    assert.match(result,/Zone A/i)
    assert.match(result,/Stuck it/i)
    if(mobile)assert.match(web?await page.locator('#skillTally').innerText():result,/Half out pike/i)
    if(web){
      assert.ok(await page.locator('#skillTally li').count())
      await page.locator('#review').evaluate(button=>button.click())
      await tick(1651)
      assert.ok(await page.locator('#transport').isVisible())
      await page.locator('#closeReplay').evaluate(button=>button.click())
      await tick(1652)
      await page.locator('#retry').evaluate(button=>button.click())
      await tick(1653)
      assert.equal(await actionName(),'Run')
      assert.equal(await page.locator('#skillTally li').count(),0)
    }
    console.log(athlete,!web?'iOS offline':mobile?'Web touch':keyboard?'Space':'Browser tap',result.replaceAll('\n',' '))
    assert.deepEqual(errors,[])
  }finally{await page.close()}
}
try{
  await exercise(true)
  await exercise(true,false,'female')
  await exercise(true,false,'female',true)
  await exercise(false)
  await exercise(false,true)
}finally{await browser.close()}
