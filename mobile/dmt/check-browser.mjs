// Exercise the actual standalone files with real Chromium touch events.
// The test owns the display clock so a busy host can't move the hurdle tap.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const capture=process.env.DMT_SCREENSHOTS
if(capture)await mkdir(capture,{recursive:true})
const browser=await chromium.launch({headless:true,...(process.env.DMT_GPU?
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
async function exercise({mobile=false,keyboard=false,worlds=false,combo=false}={}){
  const errors=[]
  const page=await browser.newPage({deviceScaleFactor:1,hasTouch:true,isMobile:mobile,
    viewport:mobile?{width:393,height:852}:{width:1180,height:720}})
  try{
    const protocol=await page.context().newCDPSession(page)
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(clock)
    const url=new URL(mobile?'build/DoubleMini.html':'../../web/dmt/index.html',import.meta.url)
    if(worlds)url.searchParams.set('bed','worlds')
    await page.goto(url.href)
    await page.waitForFunction(()=>window.loaded(),null,{polling:80,timeout:45000})
    const primary=mobile?'[data-key=Space]':'#action'
    const tick=at=>page.evaluate(at=>window.renderTick(at),at)
    const centre=async(selector,id=0)=>{
      const box=await page.locator(selector).boundingBox()
      assert.ok(box,selector+' is missing')
      return {id,x:box.x+box.width/2,y:box.y+box.height/2}
    }
    const touch=(...points)=>protocol.send('Input.dispatchTouchEvent',{type:points.length?'touchStart':'touchEnd',touchPoints:points})
    const snap=async n=>{
      if(capture&&!keyboard)await page.screenshot({path:capture+'/'+(worlds?'worlds-':'')+(combo?'combo-':'')+(mobile?'phone':'desktop')+'-'+n+'.png'})
    }
    const actionName=()=>page.locator(primary).innerText().then(x=>x.trim())
    if(mobile)assert.equal(await page.locator(primary).isVisible(),false,'Run must wait for the 3D view')
    await tick(0)
    assert.doesNotMatch(await page.locator('body').innerText(),/Spotter/i)
    assert.equal(await actionName(),'Run')
    const run=await centre(primary)
    const press=async()=>keyboard?page.keyboard.down('Space'):touch(run)
    const release=async()=>keyboard?page.keyboard.up('Space'):touch()
    await snap('ready')
    if(worlds&&keyboard){
      await page.locator('#bedToggle').press('Enter')
      await page.locator('#playBed').press('Enter')
      assert.equal(await page.evaluate(()=>document.activeElement.closest('#bedPanel')===null),true)
    }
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
    // Drive the two-skill example through the real controls. Keep the
    // shape held while a second finger taps the half-out.
    async function halfOut(start,release,shape,twist){
      await tick(start)
      if(keyboard)await page.keyboard.down('ArrowRight')
      else await touch(await centre('[data-key=ArrowRight]',1))
      await tick(release)
      const code=shape==='KeyS'?'s':'d'
      if(keyboard){
        await page.keyboard.up('ArrowRight')
        await page.keyboard.down(code)
      }else{
        await touch()
        await touch(await centre('[data-key='+shape+']'))
      }
      await tick(twist)
      if(keyboard)await page.keyboard.down('ArrowUp')
      else await touch(await centre('[data-key='+shape+']'),await centre('[data-key=ArrowUp]',1))
      await tick(twist+9)
      if(keyboard){
        await page.keyboard.up(code)
        await page.keyboard.up('ArrowUp')
      }else await touch()
    }
    if(combo)await halfOut(566,690,'KeyS',926)
    else if(mobile){
      await tick(worlds?613:566)
      await touch(await centre('[data-key=ArrowRight]',1))
      await tick(684)
      await snap('charge')
      await tick(690)
      await touch()
      const pike=await centre('[data-key=KeyD]')
      await touch(pike)
      await tick(811)
      await snap('pike')
      const twist=worlds?921:833
      await tick(twist)
      await touch(pike,await centre('[data-key=ArrowUp]',1))
      await tick(twist+7)
      await snap('twist')
      await tick(twist+9)
      await touch()
    }
    await tick(worlds?942:859)
    assert.equal(await actionName(),'Lift')
    await press()
    await release()
    if(combo)await halfOut(982,1052,'KeyD',1321)
    else{
      await tick(1008)
      await snap('lift')
    }
    await tick(1670)
    await snap('result')
    const result=await page.locator('#result').innerText()
    assert.match(result,/Zone A/i)
    assert.match(result,/Stuck it/i)
    if(combo)assert.match(result,/3× front tuck ½ .*2× back pike ½ /i)
    else if(mobile)assert.match(result,/2× front pike ½ out/i)
    console.log(worlds?'Worlds':'Current',mobile?'iPhone touch':keyboard?'Space':'Browser tap',result.replaceAll('\n',' '))
    assert.deepEqual(errors,[])
  }finally{await page.close()}
}
try{
  await exercise({mobile:true})
  await exercise()
  await exercise({keyboard:true})
  await exercise({mobile:true,worlds:true})
  await exercise({keyboard:true,worlds:true})
  await exercise({mobile:true,worlds:true,combo:true})
  await exercise({keyboard:true,worlds:true,combo:true})
}finally{await browser.close()}
