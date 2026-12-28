// Optional end-to-end check. Run after npm run build:site with playwright-core
// and its Chromium runtime installed. Exercise the published site routes.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {PNG} from 'pngjs'
import {samePixels} from './venue/pixels.mjs'
import {gameServer} from '../web/serve.mjs'
import {arenas,championships,gym} from '../web/arenas/catalog.js'
import {women} from '../web/arenas/finals.js'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-unsafe-swiftshader']})
const server=gameServer({site:true})
try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  await checkLoading(base)
  const page=await browser.newPage({viewport:{width:1160,height:720}})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const toggle=page.locator('[aria-controls=arenas]')
  const modal=page.locator('#arenas')
  const choice=entry=>modal.locator('.arena-option').filter({hasText:entry.city+(entry.year?' '+entry.year:'')})
  async function checkBadges(entries){
    assert.equal(await modal.locator('.arena-book b').textContent(),entries.length+'/'+championships.length)
    assert.equal(await modal.locator('.arena-option.earned').count(),entries.length)
    for(const entry of entries)assert.match(await choice(entry).getAttribute('aria-label'),/badge earned/)
  }
  const ready=()=>page.locator('canvas[data-phase],body[data-view=ready]').first().waitFor()
  const drawn=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  async function verify(entry){
    await page.locator('[aria-controls=arenas][aria-busy=true]').waitFor({state:'detached'})
    await drawn()
    assert.equal(await modal.isVisible(),false)
    assert.equal(await choice(entry).getAttribute('aria-pressed'),'true')
    assert.equal(new URL(page.url()).searchParams.get('arena'),entry===gym?null:entry.id)
    assert.equal(new URL(page.url()).searchParams.get('athlete'),'female')
    assert.deepEqual(errors,[])
  }
  async function dress(entry){
    await toggle.click()
    await modal.locator('#choose-leotard').click()
    const picker=page.locator('#wardrobe')
    const buttons=picker.locator('.kit-strip button')
    const female=new URL(page.url()).searchParams.get('athlete')==='female'
    function credit(item){
      const source=female?women[item.id]:item
      return (female?source.finalist:source.winner)+' · '+source.team
    }
    const labels=await buttons.evaluateAll(items=>items.map(el=>el.getAttribute('aria-label')))
    assert.equal(labels.length,arenas.length)
    for(const item of championships)assert.ok(labels[arenas.indexOf(item)].endsWith(credit(item)),item.id)
    await buttons.nth(arenas.indexOf(entry)).click()
    if(entry!==gym)assert.equal(await picker.locator('.kit-caption span').textContent(),credit(entry))
    await picker.locator('.kit-use').click()
    await drawn()
    assert.equal(new URL(page.url()).searchParams.get('leotard'),entry===gym?null:entry.id)
    assert.equal(await modal.isVisible(),false)
  }
  // Compare the same stance or frozen replay on each side of the swap.
  // A print must change actual pixels without moving the rest of the scene.
  async function frame(selector){
    await page.mouse.move(1,1)
    await drawn()
    // A ready pose can be drawn under the loader's fading canvas. Compare
    // the final composite even when the first frame arrives in under 200 ms.
    await page.waitForFunction(s=>getComputedStyle(document.querySelector(s)).opacity==='1',selector)
    return PNG.sync.read(await page.locator(selector).screenshot())
  }
  async function checkPrint(selector,entry){
    const before=await frame(selector),original=before.data
    await dress(entry)
    const {data:printed}=await frame(selector)
    assert.equal(printed.length,original.length)
    let changed=0
    for(let i=0;i<printed.length;i+=4){
      if(Math.abs(original[i]-printed[i])+Math.abs(original[i+1]-printed[i+1])+Math.abs(original[i+2]-printed[i+2])>30)changed++
    }
    assert.ok(changed>20&&changed<printed.length/400,'Expected a localised outfit change, got '+changed+' pixels')
    return before
  }
  async function pick(entry){
    await toggle.click()
    await choice(entry).click()
    await verify(entry)
  }
  for(const path of ['/tumbling','/tumbling/','/tumbling/index.html']){
    assert.equal((await page.request.get(base+path)).status(),404)
  }
  async function athletePreloads(){
    const paths=await page.locator('link[rel="preload"]').evaluateAll(links=>links.map(link=>new URL(link.href).pathname))
    return paths.map(path=>path.match(/^\/game\/(male|female|elbow|womens-arm|knee)-[A-Z0-9]+\.(?:bin|webp)$/)?.[1])
      .filter(Boolean).sort()
  }
  await page.goto(base+'/trampoline.html?athlete=male#practice')
  await ready()
  assert.deepEqual(await athletePreloads(),['elbow','male'])
  const singlet=await checkPrint('canvas[data-phase]',championships[0])
  await dress(gym)
  assert.ok(samePixels(singlet,await frame('canvas[data-phase]')),'Tramped did not restore the original singlet')
  console.log('Male gymnast · restored the Tramped singlet after a competition print')
  await page.goto(base+'/trampoline.html?stats=max&arena=invalid&athlete=female#practice')
  await ready()
  assert.deepEqual(await athletePreloads(),['female','knee','womens-arm'])
  await verify(gym)
  await toggle.click()
  assert.equal(await modal.locator('.arena-option').count(),arenas.length)
  assert.deepEqual(await modal.locator('[data-sport]').allTextContents(),['Trampoline','Double Mini'])
  await checkBadges([])
  await page.keyboard.press('Escape')
  await verify(gym)
  assert.equal(await page.locator('#menu').isVisible(),false)
  const controls=page.getByRole('group',{name:'Arenas',exact:true})
  const {width}=await controls.boundingBox()
  assert.equal(await toggle.locator(':scope > svg').count(),0)
  const next=page.getByRole('button',{name:'Next arena'})
  for(const entry of [...championships,gym]){
    await next.click()
    await verify(entry)
    assert.equal((await controls.boundingBox()).width,width,'Selector resized in '+entry.id)
  }
  await page.getByRole('button',{name:'Previous arena'}).click()
  await verify(arenas.at(-1))
  await pick(championships[0])
  const outfit=championships.find(a=>a.id==='sofia-2013')
  await checkPrint('canvas[data-phase]',outfit)
  await verify(championships[0])
  await pick(arenas.at(-1))
  assert.equal(new URL(page.url()).searchParams.get('leotard'),outfit.id)
  await pick(championships[0])
  assert.equal(new URL(page.url()).searchParams.get('stats'),'max')
  assert.equal(new URL(page.url()).hash,'#practice')
  await page.locator('#demo').click()
  await page.waitForFunction(()=>Number(document.querySelector('canvas').dataset.bounce)>=1)
  await toggle.click()
  await checkBadges([])
  await page.reload()
  await ready()
  await verify(championships[0])
  await page.keyboard.down('Space')
  await page.waitForFunction(()=>Number(document.querySelector('canvas').dataset.bounce)>=1)
  await toggle.click()
  const bounce=()=>page.locator('canvas[data-phase]').getAttribute('data-bounce')
  const frozen=await bounce()
  await page.keyboard.up('Space')
  await page.keyboard.press('r')
  assert.equal(await bounce(),frozen)
  await checkBadges([championships[0]])
  await modal.locator('.arena-book').click()
  await modal.locator('.arena-back').click()
  await modal.locator('.arena-book').click()
  assert.equal(await modal.locator('.arena-option:visible').count(),championships.length)
  assert.ok(await modal.locator('.arena-option img').evaluateAll(pins=>pins.every(p=>p.naturalWidth>0)))
  await choice(championships[4]).click()
  await verify(championships[4])
  assert.ok(Number(await bounce())>=Number(frozen))
  // A jump started in one venue cannot earn a second badge after switching.
  await page.waitForFunction(n=>Number(document.querySelector('canvas').dataset.bounce)>n,Number(frozen))
  await toggle.click()
  await checkBadges([championships[0]])
  console.log('Trampoline · all competitions, visible leotard swap, wraparound, fallback, share URL, demo, live bounce and first badge')

  const mini=modal.locator('[data-sport=dmt]')
  const destination=new URL(await mini.getAttribute('href'))
  assert.equal(destination.pathname,'/dmt/')
  assert.equal(destination.searchParams.get('arena'),championships[4].id)
  assert.equal(destination.searchParams.get('athlete'),'female')
  assert.equal(destination.searchParams.get('leotard'),outfit.id)
  await mini.click()
  await ready()
  await page.locator('#watch').click()
  await page.locator('body[data-view=replay]').waitFor()
  const progress=page.locator('#seek')
  const index=await progress.evaluate(el=>{
    el.value=Math.round(Number(el.max)*.45)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    return el.value
  })
  await checkPrint('#stage > canvas',championships[3])
  assert.equal(await progress.inputValue(),index)
  await page.keyboard.press('c')
  await verify(championships[4])
  for(const entry of [championships[3],championships[7],gym]){
    await pick(entry)
    assert.equal(await progress.inputValue(),index)
  }
  await page.keyboard.press('Escape')
  await ready()
  await page.setViewportSize({width:390,height:844})
  await pick(championships[6])
  await toggle.click()
  await checkBadges([championships[0]])
  // Jump immediately after dismissing the picker. A hidden button must
  // not capture the first Space press.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  assert.equal(await page.locator('.arena-controls .earned').count(),0)
  await page.keyboard.press('Space')
  await toggle.click()
  await checkBadges([championships[0],championships[6]])
  await page.keyboard.press('Escape')
  console.log('Double Mini · shared badges, keyboard jump, camera, visible leotard swap on a paused replay, portrait selection')

  // The touch URL shares the desktop Double Mini page and replay controls.
  await page.setViewportSize({width:390,height:844})
  await page.locator('.games-link').click()
  const suffix='?arena='+championships[6].id+'&athlete=female&leotard='+championships[3].id
  await page.getByRole('link',{name:'Play Trampoline'}).waitFor()
  assert.equal(new URL(page.url()).search,suffix)
  assert.equal(await page.locator('.trampoline').getAttribute('href'),'/trampoline.html'+suffix)
  assert.equal(await page.locator('.mini').getAttribute('href'),'/dmt/'+suffix)
  const device=await page.context().newCDPSession(page)
  await device.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
  await page.waitForFunction(()=>document.querySelector('.mini').pathname==='/dmt/touch.html')
  assert.equal(await page.locator('.mini').getAttribute('href'),'/dmt/touch.html'+suffix)
  await page.locator('.mini').click()
  await ready()
  await verify(championships[6])
  await page.locator('#watch').click()
  await page.locator('body[data-view=replay]').waitFor()
  await page.getByRole('button',{name:'Pause replay'}).click()
  await page.getByRole('button',{name:'Play replay'}).waitFor()
  const paused=await page.locator('#seek').inputValue()
  await page.setViewportSize({width:852,height:393})
  await pick(championships[1])
  assert.equal(new URL(page.url()).searchParams.get('leotard'),championships[3].id)
  await dress(gym)
  await verify(championships[1])
  assert.equal(await page.locator('#seek').inputValue(),paused)
  await toggle.click()
  await checkBadges([championships[0],championships[6]])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await ready()
  const action=page.locator('button[data-key=Space]')
  await action.click()
  await action.click()
  await toggle.click()
  await checkBadges([championships[0],championships[6],championships[1]])
  await modal.locator('[data-sport=trampoline]').click()
  await ready()
  assert.equal(new URL(page.url()).pathname,'/trampoline.html')
  await verify(championships[1])
  await toggle.click()
  await checkBadges([championships[0],championships[6],championships[1]])
  assert.equal(new URL(await modal.locator('[data-sport=dmt]').getAttribute('href')).pathname,'/dmt/touch.html')
  console.log('Poster · selected venue, touch controls, landscape replay, return to Trampoline')
  assert.deepEqual(errors,[])
}finally{
  server.close()
  await browser.close()
}

// Serve the selected interior on demand, including a failed transfer
// followed by a slow retry. Keep the player in control of the current
// hall and ignore the late response when a newer choice has finished.
async function checkLoading(base){
  const page=await browser.newPage({viewport:{width:1160,height:720}})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  const picker=page.locator('#chooseArena')
  const busy=page.locator('#chooseArena[aria-busy=true]')
  const status=page.locator('.arena-controls [role=status]')
  const choose=async city=>{
    await picker.click()
    await page.locator('.arena-option').filter({hasText:city}).first().click()
  }
  const current=()=>new URL(page.url()).searchParams.get('arena')
  let release,requests=0,portraits=0,staff=0,skyline=0
  page.on('request',request=>{
    if(request.url().includes('/game/gallery-'))portraits++
    if(request.url().includes('/game/officials-'))staff++
    if(request.url().includes('/game/petersburg-'))skyline++
  })
  const hold=new Promise(resolve=>{release=resolve})
  const pattern='**/game/timber-seats-*.bin'
  try{
    await page.addInitScript(()=>localStorage.setItem('tramped.arena.v1','tokyo-2019'))
    await page.route(pattern,async route=>{
      if(++requests===1)return route.fulfill({status:404})
      await hold
      await route.continue()
    })
    await page.goto(base+'/trampoline.html')
    await page.waitForSelector('canvas[data-phase]')
    assert.equal(requests,0)
    assert.equal(portraits,0,'the training gym has no audience')
    assert.equal(staff,0,'the training gym downloads no competition officials')
    assert.match(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--venue-still')),
      /gym-trampoline-landscape/)
    await choose('Tokyo 2019')
    await busy.waitFor({state:'detached'})
    assert.match(await status.textContent(),/Could not load Tokyo/)
    assert.equal(current(),null)
    const pending=page.waitForRequest(pattern)
    await choose('Tokyo 2019')
    await pending
    assert.equal(await busy.count(),1)
    const finished=page.waitForEvent('requestfinished',r=>r.url().includes('/game/timber-seats-'))
    await choose('Birmingham 2023')
    await busy.waitFor({state:'detached'})
    assert.equal(current(),'birmingham-2023')
    release()
    await finished
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
    assert.equal(current(),'birmingham-2023')
    await choose('Tokyo 2019')
    await busy.waitFor({state:'detached'})
    assert.equal(current(),'tokyo-2019')
    assert.equal(requests,2)
    assert.equal(portraits,1,'all competition rooms share one sheet')
    assert.equal(staff,1,'both halls use the same officials after a failed switch')
    assert.equal(skyline,0,'the skyline is not shared by other venues')
    await choose('St. Petersburg 2018')
    await busy.waitFor({state:'detached'})
    assert.equal(current(),'st-petersburg-2018')
    assert.equal(skyline,1,'the mural is fetched with its hall')
    assert.deepEqual(errors,[])
    console.log('Arena loading · initial hall, failed switch, retry, late response and reuse')
  }finally{
    release()
    await page.close()
  }
}
