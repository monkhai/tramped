// Build dist/ before running. Set BASELINE_ROOT to another built checkout
// to compare first frames as well as cold and repeat navigation costs.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {PNG} from 'pngjs'
import {gameServer} from '../web/serve.mjs'

const {chromium} = await import(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const {BASELINE_ROOT, SITE_SCREENSHOTS, CHROMIUM_PATH} = process.env
const baseline = BASELINE_ROOT && await import(pathToFileURL(resolve(BASELINE_ROOT,'web/serve.mjs')))
if (SITE_SCREENSHOTS) await mkdir(SITE_SCREENSHOTS, {recursive:true})
const browser = await chromium.launch({executablePath:CHROMIUM_PATH,
  args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
const servers = []
async function serve(create) {
  const server = create({site:true}).listen(0, '127.0.0.1')
  servers.push(server)
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

async function visit(origin, route, athlete, before) {
  const comparing = route === 'turntable.html' && athlete === 'male'
  const page = await browser.newPage({viewport:{width:960,height:620}, reducedMotion:'reduce'})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()) })
  const network = await page.context().newCDPSession(page)
  await network.send('Network.enable')
  // The local preview sends uncompressed HTTP. Keep network conditions and
  // browser version identical for both checkouts and use a fresh cache per pair.
  await network.send('Network.emulateNetworkConditions', {
    offline:false, latency:30, downloadThroughput:2_500_000, uploadThroughput:1_250_000
  })
  await page.addInitScript(comparing => {
    const observer = new MutationObserver(() => {
      if (comparing && !document.querySelector('#painting[width]')) return
      if (document.querySelector('#stage canvas[data-phase=ready],body[data-view=ready],#loading[hidden]')) {
        window.firstScene = performance.now()
        observer.disconnect()
      }
    })
    observer.observe(document, {attributes:true, subtree:true, childList:true})
  }, comparing)
  const name = (before ? 'before-' : 'after-') + route.split(/[./]/)[0] + '-' + athlete
  let pixels
  try {
    for (const visit of ['cold','repeat']) {
      await page.goto(origin + '/' + route + '?athlete=' + athlete + '&visit=' + visit, {timeout:60000})
      await page.waitForFunction(() => window.firstScene, null, {timeout:60000})
      const {ms,bytes,art,gameBytes} = await page.evaluate(() => {
        const resources = performance.getEntriesByType('resource')
        const game = resources.filter(r => new URL(r.name).pathname.startsWith('/game/'))
        const total = entries => entries.reduce((sum,r) => sum + r.transferSize, 0)
        return {
          ms:Math.round(window.firstScene),
          bytes:total(performance.getEntriesByType('navigation')) + total(resources),
          art:game.filter(r => !r.name.endsWith('.js')).map(r => new URL(r.name).pathname
            .slice(6).replace(/-[A-Z0-9]{8}\./,'.')).sort(),
          gameBytes:total(game)
        }
      })
      console.log(name, visit, ms + ' ms', bytes + ' B', gameBytes + ' B from /game/')
      assert.deepEqual(errors, [])
      if (!before) {
        const prefix = athlete === 'female' ? 'female-' : ''
        const expected = ['weave.webp', prefix+'fiber.webp', prefix+'shading.bin']
        if (comparing) expected.push('seat.webp')
        assert.deepEqual(art, expected.sort())
        if (visit === 'repeat') assert.equal(gameBytes, 0, 'reuse immutable assets')
        else assert.ok(bytes < 5_250_000, 'cold navigation exceeded its budget')
      }
      if (visit === 'cold') {
        const shot = await page.screenshot({animations:'disabled',
          path:SITE_SCREENSHOTS && resolve(SITE_SCREENSHOTS,name+'.png')})
        pixels = PNG.sync.read(shot).data
      }
    }
    return pixels
  } finally {
    await page.close()
  }
}

try {
  const current = await serve(gameServer)
  const old = baseline && await serve(baseline.gameServer)
  console.log('Chromium', browser.version(), '20 Mbps, 30 ms latency, uncompressed HTTP')
  for (const [route,athlete] of [['trampoline.html','male'], ['dmt/','female'], ['turntable.html','female'], ['turntable.html','male']]) {
    const original = old && await visit(old, route, athlete, true)
    const pixels = await visit(current, route, athlete, false)
    if (original) {
      let changed = 0
      for (let i=0; i<pixels.length; i+=4) {
        if (pixels.readUInt32LE(i) !== original.readUInt32LE(i)) changed++
      }
      assert.equal(changed, 0, route + ' changed ' + changed + ' pixels')
      console.log(route, 'identical first frame')
    }
  }
} finally {
  await browser.close()
  for (const server of servers) server.close()
}
