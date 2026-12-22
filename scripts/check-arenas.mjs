// Optional end-to-end check. Run after npm run build:site with playwright-core
// and its Chromium runtime installed. Exercise the published site routes.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {gameServer} from '../web/serve.mjs'
import {arenas,championships,gym} from '../web/arenas/catalog.js'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-unsafe-swiftshader']})
const server=gameServer({site:true})
try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const page=await browser.newPage({viewport:{width:1160,height:720}})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const toggle=page.locator('[aria-controls=arenas]')
  const modal=page.locator('#arenas')
  const choice=entry=>modal.locator('.arena-option').filter({hasText:entry.city+(entry.year?' '+entry.year:'')})
  const ready=()=>page.locator('canvas[data-phase],body[data-view=ready]').first().waitFor()
  const drawn=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  async function verify(entry){
    await drawn()
    assert.equal(await modal.isVisible(),false)
    assert.equal(await choice(entry).getAttribute('aria-pressed'),'true')
    assert.equal(new URL(page.url()).searchParams.get('arena'),entry===gym?null:entry.id)
    assert.deepEqual(errors,[])
  }
  async function pick(entry){
    await toggle.click()
    await choice(entry).click()
    await verify(entry)
  }
  await page.goto(base+'/trampoline.html?stats=max&arena=invalid#practice')
  await ready()
  await verify(gym)
  await toggle.click()
  assert.equal(await modal.locator('.arena-option').count(),arenas.length)
  await page.keyboard.press('Escape')
  await verify(gym)
  assert.equal(await page.locator('#menu').isVisible(),false)
  const next=page.getByRole('button',{name:'Next arena'})
  for(const entry of [...championships,gym]){
    await next.click()
    await verify(entry)
  }
  await page.getByRole('button',{name:'Previous arena'}).click()
  await verify(arenas.at(-1))
  await pick(championships[0])
  assert.equal(new URL(page.url()).searchParams.get('stats'),'max')
  assert.equal(new URL(page.url()).hash,'#practice')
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
  await choice(championships[4]).click()
  await verify(championships[4])
  assert.ok(Number(await bounce())>=Number(frozen))
  console.log('Trampoline · all competitions, wraparound, fallback, share URL, live bounce')

  for(const [sport,slider] of [['dmt','seek'],['tumbling','timeline']]){
    await toggle.click()
    const destination=new URL(await modal.locator('[data-sport='+sport+']').getAttribute('href'))
    assert.equal(destination.pathname,'/'+sport+'/')
    assert.equal(destination.searchParams.get('arena'),new URL(page.url()).searchParams.get('arena'))
    await modal.locator('[data-sport='+sport+']').click()
    await ready()
    await page.locator('#watch').click()
    await page.locator('body[data-view=replay]').waitFor()
    const progress=page.locator('#'+slider)
    const index=await progress.evaluate(el=>{
      el.value=Math.round(Number(el.max)*.6)
      el.dispatchEvent(new Event('input',{bubbles:true}))
      return el.value
    })
    await page.keyboard.press('c')
    for(const entry of [championships[3],championships[7],gym]){
      await pick(entry)
      assert.equal(await progress.inputValue(),index)
    }
    await page.keyboard.press('Escape')
    await ready()
    await page.setViewportSize({width:390,height:844})
    await pick(championships[6])
    assert.ok(await toggle.isVisible())
    await page.setViewportSize({width:1160,height:720})
    console.log(sport+' · cross-game link, camera, paused replay, portrait selection')
  }
  // The hosted poster also has a separate Double Mini layout for touch.
  await page.setViewportSize({width:390,height:844})
  await page.locator('.games-link').click()
  const suffix='?arena='+championships[6].id
  await page.locator('.poster').first().waitFor()
  assert.equal(new URL(page.url()).search,suffix)
  assert.equal(await page.locator('.trampoline').getAttribute('href'),'/trampoline.html'+suffix)
  await page.locator('#settings').click()
  await page.locator('input[value=touch]').click()
  await page.locator('.done').click()
  assert.equal(await page.locator('.mini').getAttribute('href'),'/dmt/touch.html'+suffix)
  await page.locator('.mini').click()
  await ready()
  await verify(championships[6])
  await page.locator('#watch').click()
  await page.locator('body[data-view=demo]').waitFor()
  await page.locator('#playback').click()
  const paused=await page.locator('#seek').inputValue()
  await page.setViewportSize({width:852,height:393})
  await pick(championships[1])
  assert.equal(await page.locator('#seek').inputValue(),paused)
  await toggle.click()
  await modal.locator('[data-sport=trampoline]').click()
  await ready()
  assert.equal(new URL(page.url()).pathname,'/trampoline.html')
  await verify(championships[1])
  await toggle.click()
  assert.equal(new URL(await modal.locator('[data-sport=dmt]').getAttribute('href')).pathname,'/dmt/touch.html')
  console.log('Poster · selected venue, touch controls, landscape replay, return to Trampoline')
  assert.deepEqual(errors,[])
}finally{
  server.close()
  await browser.close()
}
