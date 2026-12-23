// Exercise the single-file game, including the embedded worker, offline.
// Observe real Web Audio nodes from the test without adding game telemetry.
import assert from 'node:assert/strict'

const {chromium,firefox,webkit}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const engine={chromium,firefox,webkit}[process.argv[2]??'chromium']
assert.ok(engine,'Expected chromium, firefox or webkit')
const browser=await engine.launch(engine===chromium?{args:['--enable-unsafe-swiftshader']}:{})
const url=new URL('../web/index.html',import.meta.url).href
try{
  const page=await browser.newPage({viewport:{width:393,height:852},hasTouch:true,isMobile:engine!==firefox})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>{
    window.contexts=[]
    window.AudioContext=class extends AudioContext{
      constructor(options){
        super(options)
        contexts.push(this)
        this.meter=this.createAnalyser()
        this.levels=[]
        this.sources=[]
      }
      createGain(){
        const volume=super.createGain()
        volume.connect(this.meter)
        this.levels.push(volume.gain)
        return volume
      }
      createBufferSource(){
        const source=super.createBufferSource()
        this.sources.push(source)
        return source
      }
    }
  })
  const ready=()=>page.waitForSelector('canvas[data-phase]')
  const state=value=>page.waitForFunction(v=>contexts.at(-1)?.state===v,value)
  const tap=selector=>page.tap(selector)
  await page.goto(url)
  await ready()
  await tap('#pause')
  const music=page.getByRole('switch',{name:'Music'})
  assert.equal(await music.isChecked(),false)
  assert.equal(await page.evaluate(()=>contexts.length),0)
  await music.tap()
  await state('suspended')
  await page.waitForFunction(()=>contexts[0].sources.length===4)
  assert.equal(await page.evaluate(()=>contexts[0].sources.every(s=>s.loop)),true)
  await tap('#resume')
  await state('suspended')
  await tap('#demo')
  await state('running')
  // A running clock and nonzero gains can still play silence if the
  // browser captured an empty buffer. Check the actual signal.
  await page.waitForFunction(()=>{
    const samples=new Float32Array(2048)
    contexts[0].meter.getFloatTimeDomainData(samples)
    return samples.some(value=>Math.abs(value)>.01)
  })
  assert.equal(page.workers().length,0)
  await page.waitForFunction(()=>contexts[0].levels[1].value>.95)
  await tap('#chooseArena')
  await state('suspended')
  await page.keyboard.press('Escape')
  await state('running')
  await page.waitForFunction(()=>contexts[0].levels.every(gain=>gain.value>.95),null,{timeout:60000})
  assert.deepEqual(await page.evaluate(()=>contexts.map(c=>c.sources.length)),[4])
  await page.waitForSelector('canvas[data-phase=ready]')
  await state('suspended')

  // Reloading an enabled game should wait for a gesture and start only once.
  await page.reload()
  await ready()
  assert.equal(await page.isChecked('#music'),true)
  assert.equal(await page.evaluate(()=>contexts.length),0)
  await page.keyboard.down('Space')
  await state('running')
  await page.keyboard.down('s')
  await page.waitForSelector('canvas[data-phase=miss]')
  await state('suspended')
  await page.keyboard.up('s')
  await page.keyboard.up('Space')
  await tap('[data-key=Space]')
  await state('running')
  await tap('#pause')
  await state('suspended')
  await music.tap()
  await state('closed')
  // Cancel generation in the same task, before the worker can deliver PCM.
  await music.evaluate(button=>{button.click();button.click()})
  await state('closed')
  await tap('#resume')
  assert.deepEqual(await page.evaluate(()=>contexts.map(c=>c.state)),['closed','closed'])
  assert.equal(await page.evaluate(()=>contexts.at(-1).sources.length),0)
  assert.deepEqual(errors,[])
  console.log(engine.name(),'· Offline music, opt-in, audible mix, Height run, arena, idle, reload, miss, retry, pause and mute OK')
}finally{
  await browser.close()
}
