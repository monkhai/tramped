// Run after npm run offline. Optionally supply a freshly extracted Tramped
// directory to check exactly what the recipient will open on disk.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {arenas,gym} from '../../web/arenas/catalog.js'
import {kitCredit} from '../../web/arenas/finals.js'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const start=process.argv[2]?pathToFileURL(resolve(process.argv[2],'Start.html')):
  new URL('../../web/offline/Tramped/Start.html',import.meta.url)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-gpu',...process.platform==='darwin'?['--use-angle=metal']:[]]})
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
  page.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))errors.push(r.url().slice(0,120))})
  await page.context().setOffline(true)
  const ready=()=>page.waitForFunction(()=>document.querySelector('#loading')?.hidden&&!document.querySelector('#women').disabled)
  const rendered=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  await page.goto(start.href)
  await ready()
  const buttons=page.locator('.kits button')
  assert.equal(await buttons.count(),arenas.length)
  assert.equal(await page.locator('#title').textContent(),'Pamplona')
  assert.equal(await page.locator('#women').getAttribute('aria-pressed'),'true')
  const model=page.locator('#model')
  const profile=await model.screenshot()
  await page.click('#rotate')
  await rendered()
  assert.ok(!profile.equals(await model.screenshot()),'Turn must rotate the model')
  await page.click('#detail')
  await model.press('Home')
  await rendered()
  await buttons.nth(2).focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('#title').textContent(),'Birmingham')
  for(const female of [true,false]){
    if(!female){await page.click('#men');await ready()}
    for(const [i,entry] of arenas.entries()){
      await buttons.nth(i).click()
      await rendered()
      const links=await page.locator('nav a').evaluateAll(anchors=>anchors.map(a=>a.href))
      assert.equal(links.length,2)
      for(const href of links){
        assert.deepEqual(Object.fromEntries(new URL(href).searchParams),
          {athlete:female?'female':'male',arena:entry.id,leotard:entry.id})
      }
      if(entry.year)assert.ok((await page.textContent('#credit')).endsWith(kitCredit(entry,female)))
      assert.equal(await model.evaluate(c=>c.getContext('webgl2').getError()),0)
    }
  }
  async function openArenas(){
    await page.waitForFunction(()=>document.querySelector('canvas[data-phase],body[data-view=ready]'))
    if(new URL(page.url()).pathname.endsWith('/dmt/index.html')){
      assert.equal(await page.locator('#camera,#replayCamera').count(),0)
      assert.equal(await page.locator('#stage canvas').getAttribute('data-view'),'0')
    }else assert.match(await page.locator('#camera').getAttribute('aria-label'),/view Wide$/)
    await page.click('#chooseArena')
  }
  // Check the actual fitted kit, both game paths, and both ways back.
  for(const [sport,athlete,entry] of [['trampoline','women','birmingham-2023'],['dmt','men','tokyo-2019']]){
    await page.click('#'+athlete)
    await ready()
    const i=arenas.findIndex(e=>e.id===entry)
    await buttons.nth(i).click()
    await page.click('#'+sport)
    await openArenas()
    assert.equal(new URL(page.url()).pathname,new URL(sport==='dmt'?'games/dmt/index.html':'games/index.html',start).pathname)
    await page.click('#choose-leotard')
    assert.equal(await page.locator('.kit-caption span').textContent(),kitCredit(arenas[i],athlete==='women'))
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    if(sport==='trampoline')await page.goBack()
    else await page.locator('.brand').click()
    await ready()
    assert.equal(await page.locator('#'+athlete).getAttribute('aria-pressed'),'true')
    assert.equal(await buttons.nth(i).getAttribute('aria-pressed'),'true')
  }
  // A kit changed in play must replace the selection on the logo link.
  // Leave that print saved on the Trampoline page before switching sports.
  await page.click('#women')
  await ready()
  await buttons.nth(arenas.findIndex(e=>e.id==='pamplona-2025')).click()
  await page.click('#trampoline')
  await openArenas()
  await page.click('#choose-leotard')
  const sofia=arenas.findIndex(e=>e.id==='sofia-2022')
  await page.locator('.kit-strip button').nth(sofia).click()
  await page.click('.kit-use')
  await page.locator('.brand').click()
  await ready()
  assert.equal(await page.locator('#women').getAttribute('aria-pressed'),'true')
  assert.equal(await buttons.nth(sofia).getAttribute('aria-pressed'),'true')

  // Explicit defaults must survive the trip via Double Mini even if
  // Trampoline remembers the previous event and the wardrobe defaults
  // to the women's Pamplona kit.
  await page.click('#men')
  await ready()
  await buttons.nth(arenas.indexOf(gym)).click()
  await page.click('#dmt')
  await openArenas()
  const other=page.locator('a[data-sport="trampoline"]')
  const url=new URL(await other.evaluate(a=>a.href))
  assert.deepEqual(Object.fromEntries(url.searchParams),{athlete:'male',leotard:gym.id,arena:gym.id})
  await other.click()
  await openArenas()
  assert.equal(await page.locator('#choose-leotard strong').textContent(),'Tramped')
  assert.equal(await page.locator('#chooseArena strong').textContent(),gym.city)
  await page.keyboard.press('Escape')
  await page.locator('.brand').click()
  await ready()
  assert.equal(await page.locator('#men').getAttribute('aria-pressed'),'true')
  assert.equal(await buttons.nth(arenas.indexOf(gym)).getAttribute('aria-pressed'),'true')
  assert.deepEqual(errors,[])
  console.log('Offline archive passed for both gymnasts, '+arenas.length+' kits each, in-game changes, switching sports and return navigation.')
}finally{
  await browser.close()
}
