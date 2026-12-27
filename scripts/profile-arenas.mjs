// Optional memory check after npm run build:site. Each route gets a fresh
// browser so a previous game cannot warm the next game's process caches.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {gameServer} from '../web/serve.mjs'
import {arenas} from '../web/arenas/catalog.js'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const server=gameServer({site:true})
const mib=n=>Number((n/1048576).toFixed(2))

// Optional on macOS and Linux. Only ask for the isolated test browser's
// processes. Their combined RSS can count shared pages more than once.
async function resident(system){
  if(!system)return ''
  const {processInfo}=await system.send('SystemInfo.getProcessInfo')
  const ids=processInfo.map(p=>p.id).join(',')
  const rows=execFileSync('ps',['-o','rss=','-p',ids],{encoding:'utf8'}).trim().split(/\s+/)
  return ', browser RSS '+mib(rows.reduce((sum,kib)=>sum+Number(kib)*1024,0))+' MiB'
}

async function profile(route){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
  try{
    const page=await browser.newPage({viewport:route==='/'?{width:393,height:852}:{width:1160,height:720}})
    const cdp=await page.context().newCDPSession(page)
    const system=process.env.ARENA_RSS?await browser.newBrowserCDPSession():null
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    async function sample(step){
      assert.deepEqual(errors,[])
      await cdp.send('HeapProfiler.collectGarbage')
      const {usedSize,backingStorageSize}=await cdp.send('Runtime.getHeapUsage')
      const live=await page.evaluate(()=>window.liveGL??{
        backgrounds:document.querySelectorAll('.arena-stage [data-src]').length
      })
      console.log(route,step,live,'heap',mib(usedSize),'MiB, backing storage',mib(backingStorageSize),'MiB'+await resident(system))
      return live
    }
    console.log('Chromium',browser.version(),arenas.length,'choices per tour')
    if(route!=='/')await page.addInitScript(trackGraphics)
    await page.goto('http://127.0.0.1:'+server.address().port+route)
    if(route==='/')await previewTours(page,sample)
    else await gameTours(page,sample,route)
  }finally{
    await browser.close()
  }
}

async function previewTours(page,sample){
  await page.locator('#settings').click()
  await page.locator('#choose-arena img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())))
  await sample('settings')
  for(let pass=1;pass<=2;pass++){
    await page.locator('#choose-arena').click()
    for(const [view,width,height] of [['portrait',393,852],['landscape',852,393]]){
      await page.setViewportSize({width,height})
      for(const sport of ['trampoline','dmt']){
        await page.locator('[data-sport='+sport+']').click()
        for(const entry of [...arenas.slice(1),arenas[0]]){
          await page.locator('[aria-label="Next arena"]').evaluate(b=>b.click())
          await page.waitForFunction(path=>{
            const stage=document.querySelector('.arena-stage')
            return stage.firstElementChild.dataset.src?.split('?')[0]===path&&stage.querySelectorAll('[data-src]').length===3
          },'/arenas/'+[entry.id,sport,view].join('-')+'.webp')
        }
        await sample([pass,sport,view].join(' '))
      }
    }
    await page.locator('.arena-back').click()
    await page.waitForFunction(()=>!document.querySelector('.arena-stage canvas, .arena-stage img[src]'))
    assert.equal((await sample('closed '+pass)).backgrounds,0)
  }
}

// Keep counters only. Holding onto GL handles would bias the measurement.
function trackGraphics(){
  const prototype=WebGL2RenderingContext.prototype
  const counts=window.liveGL={}
  for(const resource of ['Buffer','Texture','Program']){
    counts[resource]=0
    for(const op of ['create','delete']){
      const key=op+resource,original=prototype[key]
      prototype[key]=function(...args){
        const result=original.apply(this,args)
        if(op==='create'&&result)counts[resource]++
        if(op==='delete'&&args[0])counts[resource]--
        return result
      }
    }
  }
}

async function gameTours(page,sample,route){
  await page.locator('canvas[data-phase],body[data-view=ready]').first().waitFor()
  if(route==='/dmt/'){
    // Pause mid-run so the athlete and leotard are actually on screen.
    await page.locator('#watch').click()
    await page.locator('body[data-view=replay]').waitFor()
    await page.locator('#seek').evaluate(input=>{
      input.value=Math.round(Number(input.max)*.45)
      input.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  }
  const initial=await sample('gym')
  let warm
  for(let pass=1;pass<=2;pass++){
    await page.evaluate(async count=>{
      const click=selector=>document.querySelector(selector).click()
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
      for(let i=1;i<=count;i++){
        click('[aria-label="Next arena"]')
        click('#chooseArena')
        click('#choose-leotard')
        click('#wardrobe .kit-strip button:nth-child('+(1+i%count)+')')
        click('#wardrobe .kit-use')
        await frame()
        await frame()
      }
    },arenas.length)
    assert.equal(new URL(page.url()).search,'')
    assert.equal(await page.locator('#wardrobe').count(),0)
    const live=await sample('tour '+pass)
    assert.ok(live.Texture<=initial.Texture+1,'Only the print map may remain after returning to training')
    if(warm)assert.deepEqual(live,warm,'Repeated tours should not retain more GPU objects')
    warm=live
  }
}

try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  for(const route of ['/','/trampoline.html','/dmt/'])await profile(route)
}finally{
  server.close()
}
