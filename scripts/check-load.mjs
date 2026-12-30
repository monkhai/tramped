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
  args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist',
      // SwiftShader selects WebGL only. Keep CSS and filtered posters on
      // one raster path too, including the first page of a cold browser.
      ...process.argv.includes('--software')?['--use-angle=swiftshader','--disable-gpu-rasterization']:[]]})
const servers = []
async function serve(create) {
  const server = create({site:true}).listen(0, '127.0.0.1')
  servers.push(server)
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

// Use the same navigation path even when Wasm is blocked. Unthrottled
// Chromium can rasterize the rounded HUD borders in different tiles.
async function testPage() {
  const page = await browser.newPage({viewport:{width:960,height:620}, reducedMotion:'reduce'})
  const network = await page.context().newCDPSession(page)
  await network.send('Network.enable')
  // The local preview sends uncompressed HTTP. Keep network conditions and
  // browser version identical for both checkouts and use a fresh cache per pair.
  await network.send('Network.emulateNetworkConditions', {
    offline:false, latency:30, downloadThroughput:2_500_000, uploadThroughput:1_250_000
  })
  return page
}

// Filtered posters and rounded game controls can finish in different
// raster tiles. Repaint each page after timing readiness, without masking
// pixels or relaxing the comparison.
async function capture(page, path) {
  await page.evaluate(async () => {
    const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    document.documentElement.style.visibility = 'hidden'
    await paint()
    document.documentElement.style.removeProperty('visibility')
    await paint()
  })
  const shot = await page.screenshot({animations:'disabled', path})
  return PNG.sync.read(shot).data
}

async function visit(origin, route, athlete, before, comparing = false) {
  const home = route === ''
  const page = await testPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()) })
  await page.addInitScript(({home,comparing}) => {
    const observer = new MutationObserver(() => {
      if (home) {
        const posters = document.querySelectorAll('main:not([inert]) .poster .athlete[src]')
        if (posters.length !== 2) return
        observer.disconnect()
        Promise.all([...posters].map(image => image.decode())).then(() => { window.firstScene = performance.now() })
        return
      }
      if (comparing && !document.querySelector('#painting[width]')) return
      if (document.querySelector('#stage canvas[data-phase=ready],body[data-view=ready],#loading[hidden]')) {
        window.firstScene = performance.now()
        observer.disconnect()
      }
    })
    observer.observe(document, {attributes:true, subtree:true, childList:true})
  }, {home,comparing})
  const name = (before ? 'before-' : 'after-') + (home ? 'home' : route.split(/[./]/)[0]) + '-' + athlete + (comparing ? '-art' : '')
  let pixels
  try {
    for (const visit of ['cold','repeat']) {
      // Keep preview-only timings out of screenshots of the release UI.
      await page.goto(origin + '/' + route + '?athlete=' + athlete + (comparing ? '&pose=seat&compare=1' : '') + '&perf=0&visit=' + visit, {timeout:60000})
      await page.waitForFunction(() => window.firstScene, null, {timeout:60000})
      const {ms,bytes,art,gameBytes,staticBytes} = await page.evaluate(() => {
        const resources = performance.getEntriesByType('resource')
        const game = resources.filter(r => new URL(r.name).pathname.startsWith('/game/'))
        const total = entries => entries.reduce((sum,r) => sum + r.transferSize, 0)
        return {
          ms:Math.round(window.firstScene),
          bytes:total(performance.getEntriesByType('navigation')) + total(resources),
          art:game.filter(r => /\.(webp|png|bin)$/.test(r.name)).map(r => new URL(r.name).pathname
            .slice(6).replace(/-[A-Z0-9]{8}\./,'.')).sort(),
          gameBytes:total(game),
          staticBytes:total(resources.filter(r => {
            const path = new URL(r.name).pathname
            // Chrome may probe for a favicon even without a link. Count the
            // empty response in total bytes, outside the game asset cache.
            if (path === '/favicon.ico' && r.responseStatus === 204 && r.encodedBodySize === 0) return false
            return !path.startsWith('/api/')
          }))
        }
      })
      console.log(name, visit, ms + ' ms', bytes + ' B', gameBytes + ' B from /game/')
      assert.deepEqual(errors, [])
      if (!before) {
        const kit = athlete === 'female' ? ['female.bin','womens-arm.webp','knee.webp'] : ['male.bin','elbow.webp']
        const expected = home ? [] : ['textile.webp','lighting.bin',...kit]
        if (!home && route !== 'turntable.html') expected.push('gym.webp','storage.bin','floor.webp')
        if (comparing) expected.push('seat.webp')
        assert.deepEqual(art, expected.sort())
        if (visit === 'repeat') {
          assert.equal(staticBytes, 0, 'reuse all versioned styles, scripts and images')
          assert.ok(bytes < 30_000, 'repeat visit should only transfer entry HTML')
        } else assert.ok(bytes < (home ? 650_000 : 6_500_000), 'cold navigation exceeded its budget')
      }
      if (visit === 'cold') {
        pixels = await capture(page, SITE_SCREENSHOTS && resolve(SITE_SCREENSHOTS,name+'.png'))
      }
    }
    return pixels
  } finally {
    await page.close()
  }
}

// Exercise both ways the shared engine can fall back to JavaScript.
// Each context must paint the same first frame as the WebAssembly build.
async function fallback(origin, route, athlete, reference, mode) {
  const page = await testPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(mode => {
    if (mode === 'blocked') {
      window.rejections = 0
      WebAssembly.Module = class {
        constructor() {
          window.rejections++
          throw new WebAssembly.CompileError('Blocked by policy')
        }
      }
    } else window.WebAssembly = undefined
  }, mode)
  try {
    await page.goto(origin + '/' + route + '?athlete=' + athlete + '&perf=0&visit=cold', {timeout:60000})
    await page.waitForSelector('#stage canvas[data-phase=ready],body[data-view=ready]')
    const pixels = await capture(page)
    assert.deepEqual(errors, [])
    if (mode === 'blocked') assert.ok(await page.evaluate(() => window.rejections > 0), 'compilation was attempted')
    assert.ok(pixels.equals(reference), route + ' ' + mode + ' fallback changed the scene')
    console.log(route, mode, 'fallback, identical first frame')
  } finally {
    await page.close()
  }
}

try {
  const current = await serve(gameServer)
  const old = baseline && await serve(baseline.gameServer)
  console.log('Chromium', browser.version(), '20 Mbps, 30 ms latency, uncompressed HTTP')
  const games = [['trampoline.html','male'], ['dmt/','female']]
  const studies = [['turntable.html','female'], ['turntable.html','male'], ['turntable.html','male',true]]
  for (const [route,athlete,comparing] of [['','male'], ...games, ...studies]) {
    const original = old && await visit(old, route, athlete, true, comparing)
    const pixels = await visit(current, route, athlete, false, comparing)
    if (process.argv.includes('--fallbacks') && games.some(([game]) => game === route)) {
      const modes = ['blocked','unavailable']
      for (const mode of modes) await fallback(current, route, athlete, pixels, mode)
    }
    if (original) {
      let changed = 0
      for (let i=0; i<pixels.length; i+=4) {
        if (pixels.readUInt32LE(i) !== original.readUInt32LE(i)) changed++
      }
      assert.equal(changed, 0, (route || 'Home') + ' changed ' + changed + ' pixels')
      console.log(route ? route + ' identical first frame' : 'Home identical after full repaint')
    }
  }
} finally {
  await browser.close()
  for (const server of servers) server.close()
}
