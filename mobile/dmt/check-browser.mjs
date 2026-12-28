// Exercise the actual standalone files with real Chromium touch events.
// The test owns the display clock so a busy host can't move the hurdle tap.
import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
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
    const speed=new URLSearchParams(location.search).get('bed')==='worlds'?1:.732026
    const next=800+tick*5/speed
    do{
      time=Math.min(next,time+350)
      const batch=Array.from(queue.values())
      queue.clear()
      for(const fn of batch)fn(time)
    }while(time<next)
  }
}
async function exercise({mobile=false,keyboard=false,worlds=false,combo=false,tapLift=false,athlete='male',web=!mobile}={}){
  const errors=[]
  const page=await browser.newPage({deviceScaleFactor:1,hasTouch:!keyboard,isMobile:mobile,
    viewport:mobile?{width:393,height:852}:{width:1180,height:720}})
  try{
    const protocol=await page.context().newCDPSession(page)
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(clock)
    const url=new URL(web?'../../web/dmt/index.html':'build/DoubleMini.html',import.meta.url)
    if(athlete==='female')url.searchParams.set('athlete',athlete)
    if(worlds)url.searchParams.set('bed','worlds')
    if(combo==='quad')url.searchParams.set('arena','pamplona-2025')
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
      if(capture&&!keyboard)await page.screenshot({path:capture+'/'+(athlete==='female'?'female-':'')+(worlds?'worlds-':'')+(combo?combo+'-':'')+(web?(mobile?'web-phone':'desktop'):'ios')+'-'+n+'.png'})
    }
    const actionName=()=>page.locator(web?'#action':primary).innerText().then(x=>x.trim())
    const liftLit=(replay=false)=>page.locator(web&&replay?
      '#replayKeys [data-replay-key=Space].active':'[data-key=Space][aria-pressed=true]').count()
    const scrub=at=>page.locator('#seek').evaluate((el,i)=>{
      el.value=i
      el.dispatchEvent(new Event('input'))
    },at)
    const checkFlight=async(at,name)=>{
      await tick(at)
      assert.equal(await page.locator('#cue,#advice,#runCue,#kick,#target,#marker,[data-go],[data-charged]').count(),0)
      assert.doesNotMatch(await page.locator('body').innerText(),/tap lift|hold |release |kick out|jump now/i)
      await snap(name)
    }
    if(mobile)assert.equal(await page.locator(primary).isVisible(),false,'Run must wait for the 3D view')
    await tick(0)
    assert.ok((await page.locator('canvas').first().getAttribute('aria-label')).toLowerCase().startsWith(athlete+' gymnast'))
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
    if(combo==='quad'){
      // Too early to select a shape. Keep a trace for feedback without
      // inserting a pike into the replay.
      if(keyboard)await page.keyboard.press('d')
      else{
        await touch(await centre('[data-key=KeyD]'))
        await touch()
      }
    }
    await tick(500)
    assert.equal(await actionName(),'Jump','Lifting a finger should not jump')
    assert.deepEqual(await centre(primary),run)
    await tick(554)
    await snap('jump')
    await tick(556)
    await press()
    await tick(563)
    await release()
    if(combo==='quad'){
      // A first jump still earns a badge, without a flash during flight.
      assert.equal(await page.locator('.arena-controls .earned').count(),1)
      assert.equal(await page.locator('.arena-controls.awarded').count(),0)
      assert.equal(await page.locator('#chooseArena .arena-mark svg:last-child').isVisible(),false)
      if(keyboard){
        await page.setViewportSize({width:320,height:568})
        // The optional Puck control stays in the DOM while hidden.
        const pads=page.locator('.pads button:visible')
        assert.equal(await pads.count(),7)
        assert.ok(await pads.evaluateAll(keys=>keys.every(k=>k.scrollWidth<=k.clientWidth+1)))
        await page.setViewportSize({width:1180,height:720})
      }
    }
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
      if(combo==='quad'){
        await tick(release+4)
        const charge=web?await page.locator('[data-key=ArrowRight]').evaluate(el=>el.style.getPropertyValue('--charge')):
          await page.locator('#rightCharge').innerText()
        assert.equal(charge,'100%')
        await checkFlight(twist-2,'half-out')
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
    if(combo)await halfOut(566,690,'KeyD',932)
    else if(mobile){
      await tick(worlds?613:566)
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
      const twist=worlds?921:833
      await tick(twist)
      await touch(pike,await centre('[data-key=ArrowUp]',1))
      await tick(twist+7)
      await snap('twist')
      await tick(twist+9)
      await touch()
    }
    await tick(combo?945:worlds?942:859)
    assert.equal(await actionName(),'Lift')
    if(tapLift){
      await press()
      await release()
    }
    if(combo){
      const tuck=combo==='quad'||combo==='puck'||combo==='single'
      const shape=tuck?'KeyS':'KeyD',key=tuck?'s':'d'
      await tick(combo==='single'?1026:948)
      if(keyboard)await page.keyboard.down('ArrowRight')
      else await touch(await centre('[data-key=ArrowRight]',1))
      if(combo==='quad'){
        await tick(1000)
        assert.equal(await liftLit(),Number(tapLift))
      }
      await tick(1052)
      const hold=mobile&&await centre('[data-key='+shape+']')
      if(keyboard){
        await page.keyboard.up('ArrowRight')
        await page.keyboard.down(key)
      }else{
        if(!web)assert.equal(await page.locator('#rightFlip').innerText(),'Back')
        await touch()
        await touch(hold)
      }
      async function twist(at){
        await tick(at)
        const pad=mobile&&await centre('[data-key=ArrowUp]',1)
        if(keyboard)await page.keyboard.down('ArrowUp')
        else await touch(hold,pad)
        await tick(at+8)
        if(keyboard)await page.keyboard.up('ArrowUp')
        else{
          // Lift just the twisting thumb. The other stays on the shape.
          await protocol.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[pad]})
        }
      }
      if(combo!=='quad')await twist(1063)
      await tick(1079)
      await snap('takeoff')
      assert.equal(await liftLit(),0,'Lift has already powered the flat bed')
      if(combo!=='quad')await twist(combo==='split'?1311:1093)
      else await checkFlight(1320,'kick-out')
      await tick({quad:1324,split:1320,full:1369,puck:1308,single:1308}[combo])
      if(keyboard)await page.keyboard.up(key)
      else await touch()
    }
    else{
      await tick(1008)
      await snap('lift')
    }
    await tick(1670)
    await snap('result')
    const result=await page.locator('#result').innerText()
    assert.match(result,/Zone A/i)
    assert.match(result,/Stuck it/i)
    const skills=web?await page.locator('#skillTally').innerText():result
    if(combo){
      assert.match(skills,/Triff half out pike/i)
      assert.match(skills,{quad:/Quad back tuck/i,full:/Full in triple pike/i,
        split:/Triff half in half out pike/i,puck:/Full in triple puck/i,single:/Full puck/i}[combo])
    }else if(mobile)assert.match(skills,/Half out pike/i)
    if(combo==='quad'){
      assert.ok(await page.locator('#chooseArena .arena-mark svg:last-child').isVisible())
      // Exercise the file fallback even on systems with a native share sheet.
      await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{value:()=>false}))
      const download=async selector=>{
        const {x,y}=await centre(selector)
        const [file]=await Promise.all([page.waitForEvent('download',{timeout:5000}),
          mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y)])
        assert.match(file.suggestedFilename(),/^double-mini-.*\.jsonl$/)
        return readFile(await file.path(),'utf8')
      }
      const text=await download('#saveRun')
      const rows=text.trimEnd().split('\n').map(JSON.parse)
      assert.equal(rows[0].layout,mobile?'touch':'desktop')
      if(web){
        assert.equal(rows[0].athlete,athlete)
        const samples=rows.filter(row=>row.type==='mountFrame')
        assert.ok(samples.some(row=>row.phase==='air'&&row.leg==='Mount'))
        assert.ok(samples.every(row=>[...row.hipMm,...row.hipPx].every(Number.isFinite)))
      }
      assert.equal(rows[0].settings.flatBed,'worlds')
      assert.equal(rows[0].settings.auto,true)
      assert.deepEqual(rows.filter(r=>r.type==='input'&&r.key==='Space').map(r=>r.control),
        tapLift?['Run','Jump','Lift']:['Run','Jump'])
      assert.deepEqual(rows.filter(r=>r.type==='takeoff').map(r=>r.powered),[true,true])
      assert.ok(rows.some(r=>r.type==='ignored'&&r.key==='KeyD'&&r.phase==='run'))
      assert.deepEqual(rows.filter(r=>r.type==='input'&&r.key==='KeyD').map(r=>r.at),[690,941])
      assert.deepEqual(rows.at(-1).skills.map(s=>s.name),['3× Front pike ½ out','4× Back tuck'])
      await page.locator('#review').evaluate(el=>el.click())
      await tick(1671)
      assert.equal(await download('#saveReplay'),text)
      let now=1671
      for(const [at,lit] of [[1100,0],[1000,Number(tapLift)],[1100,0]]){
        await scrub(at)
        await tick(++now)
        assert.equal(await liftLit(true),lit,'replay Lift at '+at)
      }
    }
    if(mobile&&combo==='full'){
      // Both turn angles used to stretch the badge over the gymnast's
      // head on a short portrait screen. Check the player's own replay.
      await page.setViewportSize({width:320,height:568})
      await page.locator('#review').evaluate(el=>el.click())
      await tick(1671)
      await scrub(1221)
      await tick(1672)
      assert.match(await page.locator('#metric').innerText(),/360°/)
      const badge=await page.locator('#badge').boundingBox()
      assert.ok(badge.x+badge.width<140,'replay badge covers the dismount')
      await snap('portrait')
    }
    if(web&&combo!=='quad'){
      assert.ok(await page.locator('#skillTally li').count())
      await page.locator('#review').evaluate(button=>button.click())
      await tick(1671)
      assert.ok(await page.locator('#transport').isVisible())
      await page.locator('#closeReplay').evaluate(button=>button.click())
      await tick(1672)
      await page.locator('#retry').evaluate(button=>button.click())
      await tick(1673)
      assert.equal(await actionName(),'Run')
      assert.equal(await page.locator('#skillTally li').count(),0)
    }
    console.log(athlete,worlds?'Worlds':'Current',!web?'iOS offline':mobile?'Web touch':keyboard?'Space':'Browser tap',result.replaceAll('\n',' '))
    assert.deepEqual(errors,[])
  }finally{await page.close()}
}
try{
  await exercise({mobile:true})
  await exercise({mobile:true,athlete:'female'})
  await exercise({mobile:true,athlete:'female',web:true})
  await exercise()
  await exercise({keyboard:true})
  await exercise({mobile:true,worlds:true})
  await exercise({keyboard:true,worlds:true})
  for(const combo of ['quad','split','full','puck','single']){
    await exercise({mobile:true,worlds:true,combo})
    await exercise({keyboard:true,worlds:true,combo})
  }
  await exercise({mobile:true,worlds:true,combo:'quad',tapLift:true})
  await exercise({keyboard:true,worlds:true,combo:'quad',tapLift:true})
  await exercise({mobile:true,worlds:true,combo:'quad',web:true})
  await exercise({mobile:true,worlds:true,combo:'quad',athlete:'female'})
}finally{await browser.close()}
