// Optional. Use playwright-core with a local browser after npm run build:site.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {gameServer} from '../../web/serve.mjs'

const {chromium,webkit}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const server=gameServer({site:true}).listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const browser=process.env.WEBKIT?await webkit.launch():await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']
})

async function exercise(offline) {
  const page=await browser.newPage({viewport:{width:1250,height:820},acceptDownloads:true})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  if(offline){
    // Exercise the joint view on a device without a GPU.
    await page.addInitScript(()=>{
      const get=HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext=function(k,...args){
        return k==='webgl2'?null:get.call(this,k,...args)
      }
    })
    await page.context().setOffline(true)
  }
  // Keep the test independent of OS clipboard contents and permissions.
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{
    value:{writeText:async text=>{window.copied=text}}
  }))
  const click=s=>page.locator(s).click({timeout:6000})
  const range=async(s,v)=>{
    await page.locator(s).evaluate((e,value)=>{
      e.value=value
      e.dispatchEvent(new Event('input',{bubbles:true}))
    },v)
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  }
  const rates=()=>page.locator('.reading>div:first-child strong').allTextContents()
  const state=()=>page.locator('#readings').innerText()
  const url=offline?new URL('../../dist/rotation.html',import.meta.url).href:origin+'/rotation.html'
  await page.goto(url)
  await page.locator('#readings strong').first().waitFor({timeout:8000})
  const [reference,pike]=await rates()
  assert.ok(parseInt(pike)>1.9*parseInt(reference))
  await range('#shape-depth',100)
  const [steady,full]=await rates()
  assert.equal(steady,reference)
  assert.ok(parseInt(full)>parseInt(pike))
  await click('#pin')
  assert.deepEqual(await rates(),[full,full])
  await click('#reset')
  assert.deepEqual(await rates(),[reference,pike])
  await range('#seek',595)
  await page.locator('#measure').selectOption('torsoRate')
  assert.equal(await page.locator('[data-view=side]').getAttribute('aria-pressed'),'true')
  assert.equal(await page.locator('.trunk:visible').count(),2)
  const torso=await page.locator('#values span').allTextContents()
  assert.equal(torso[0],reference)
  assert.ok(parseInt(torso[1])>parseInt((await rates())[1])+300)
  await page.locator('#measure').selectOption('rate')
  assert.equal(await page.locator('.trunk:visible').count(),0)

  await click('#evidence')
  assert.match(await page.locator('#body').innerText(),/Yan/)
  await click('#fit')
  assert.equal(await page.locator('[data-id=depth]').getAttribute('aria-pressed'),'true')
  await click('[data-id=takeoff]')
  await range('#takeoff-push',115)
  await click('#zoom')
  await range('#seek',-150)
  assert.match(await page.locator('#curves').textContent(),/Push B/)
  await click('#arrival summary')
  await click('[data-entry=front]')
  assert.equal(await page.locator('#arrival-incoming').inputValue(),'60')
  await click('#summary')
  assert.match(await page.locator('#body').innerText(),/Launch momentum/)
  await click('#close')

  await click('[data-id=twist]')
  await range('#twist-sweep',-80)
  await range('#seek',1820)
  assert.match(await state(),/\n1\.00$/)
  await click('[data-view=side]')
  await click('#copy')
  const href=await page.evaluate(()=>window.copied)
  assert.match(href,/b.sweep=-80/)
  const before=await state()
  await click('[data-id=shape]')
  await page.goto(href)
  await page.waitForFunction(()=>document.querySelector('[data-id=twist]').getAttribute('aria-pressed')==='true')
  assert.equal(await state(),before)
  await page.reload()
  assert.equal(await state(),before)
  const download=page.waitForEvent('download',{timeout:8000})
  await click('#save')
  const file=await download
  const rows=(await readFile(await file.path(),'utf8')).trim().split('\n')
  assert.ok(rows.length>1500)
  assert.match(rows[1],/^A,/)
  assert.match(rows.at(-1),/^B,/)
  for(const [width,height] of [[1024,768],[768,900],[390,844],[568,320],[320,568]]){
    await page.setViewportSize({width,height})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  }
  assert.deepEqual(errors,[])
  await page.close()
  console.log(offline?'Offline joints':'Hosted viewer','· pairs, arrival, zoom, negative sweep, shared link, CSV and compact layouts passed')
}

try{
  await exercise(false)
  await exercise(true)
}finally{
  await browser.close()
  server.close()
}
