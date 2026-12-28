// Optional. Run after build:shapes with playwright-core and a Chromium browser.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {gameServer} from '../../web/serve.mjs'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'
import {label, pairs, recordings} from './motion.js'
import {readPosition} from './links.js'

const {chromium} = await import(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const capture = process.env.SHAPE_SCREENSHOTS
if (capture) await mkdir(capture, {recursive: true})
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
})
const server = gameServer({site: true, db: null}).listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/shapes.html'
const errors = []

async function open(mobile = false) {
  const page = await browser.newPage({
    viewport: mobile ? {width: 393, height: 852} : {width: 1440, height: 900},
    isMobile: mobile, hasTouch: mobile, acceptDownloads: true, locale: 'en-US'
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', err => errors.push(err.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('response', r => { if (r.status() >= 400) errors.push([r.status(), r.url()]) })
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: {writeText: async text => {window.copied = text}}
  }))
  return page
}
const role = (page, type, name) => page.getByRole(type, {name, exact: true})
async function snap(page, name) {
  if (!capture) return
  await page.mouse.move(1, 1)
  await page.screenshot({path: capture + '/' + name + '.png', animations: 'disabled'})
}
async function drag(page, target, dx, dy) {
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, {steps: 5})
  await page.mouse.up()
}
async function compareGame() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('check-scene.js', import.meta.url))],
    bundle: true, write: false, format: 'iife', globalName: 'testScene', ...engineBundle,
    define: {__CLIPS__: JSON.stringify(await savedClips())}
  })
  for (const athlete of ['male', 'female']) {
    const page = await open()
    await page.addScriptTag({content: result.outputFiles[0].text})
    const count = await page.evaluate(name => window.testScene.compareScene(name), athlete)
    assert.ok(count > 20)
    console.log(athlete + ' · ' + count + ' rendered Free Play samples matched all 17 joint transforms and bed depth')
    await page.close()
  }
}

const read = recordings(await savedClips())
const frame = page => role(page, 'slider', 'Frame').getAttribute('aria-valuenow').then(Number)
const direction = (page, mode) => role(page, 'radio', mode)
const current = (page, mode) => direction(page, mode).getAttribute('aria-checked')
const waitView = page => page.locator('canvas[data-mode="3d"]').waitFor()

async function desktop() {
  const page = await open()
  const button = name => role(page, 'button', name)
  const track = role(page, 'slider', 'Frame')
  // A browser with old editor data must still show unmodified Free Play.
  await page.addInitScript(() => localStorage.setItem('tramped.shapes.v1.takeoff-tuck/forward', '{"frames":5}'))
  await page.goto(url)
  await waitView(page)
  assert.equal(await current(page, 'Forward'), 'true')
  assert.equal(await role(page, 'combobox', 'Playback speed').inputValue(), '1')
  assert.equal(await page.locator('input,[role=tab],aside').count(), 0)
  assert.equal(await page.locator('nav section button').count(), 16)
  assert.equal(await track.getAttribute('aria-valuemax'), '56')
  await snap(page, 'default')
  await button('Liftoff').click()
  assert.equal(await frame(page), 36)
  await button('Previous frame').click()
  assert.equal(await frame(page), 35)
  await page.keyboard.press('ArrowRight')
  assert.equal(await frame(page), 36)
  await page.keyboard.press('Home')
  assert.equal(await frame(page), 0)
  await snap(page, 'compression')
  await page.keyboard.press('t')
  assert.equal(await frame(page), 36)
  await snap(page, 'liftoff')
  await direction(page, 'Both').click()
  assert.equal(await page.locator('.comparison span').count(), 2)
  await page.keyboard.press('End')
  assert.equal(await frame(page), 56)
  await snap(page, 'tuck')
  await page.keyboard.press('d')
  assert.equal(await current(page, 'Forward'), 'true')
  await direction(page, 'Backward').click()
  assert.equal(await frame(page), 56)
  await page.keyboard.press('d')
  assert.equal(await current(page, 'Both'), 'true')
  await drag(page, track, 90, 0)
  assert.ok(await frame(page) > 28 && await frame(page) < 56)
  await page.keyboard.press('t')
  await page.keyboard.press('h')
  assert.equal(await page.locator('header').isVisible(), false)
  assert.equal(await page.locator('nav').isVisible(), false)
  assert.equal(await page.locator('footer').isVisible(), false)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  assert.equal(await frame(page), 37)
  await page.keyboard.press('d')
  assert.equal(await current(page, 'Backward'), 'true')
  await page.keyboard.press('?')
  await page.locator('dialog[open]').waitFor()
  await page.keyboard.press('Escape')

  for (const id of pairs) {
    await button(label(id)).click()
    for (const mode of ['Forward', 'Backward']) {
      const take = read(id, mode.toLowerCase())
      await direction(page, mode).click()
      assert.equal(await current(page, mode), 'true')
      assert.equal(+await track.getAttribute('aria-valuemax'), take.frames.length - 1)
      assert.equal(await button('Liftoff').isVisible(), take.lift !== null)
      assert.equal(await button(label(id)).getAttribute('aria-current'), 'true')
    }
  }
  await button('Pike → Tuck').click()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '21')
  assert.equal(await frame(page), 21)
  assert.equal(await button('Next frame').isDisabled(), true)
  await page.keyboard.press('l')
  await role(page, 'combobox', 'Playback speed').selectOption('0.25')
  await button('Play').click()
  await button('Pause').waitFor()
  await button('Pause').click()
  await button('Loop').click()
  await button('Twist → Pike').click()
  await direction(page, 'Both').click()
  await page.keyboard.press('Home')
  await snap(page, 'wrap')
  await page.keyboard.press('ArrowRight')
  await button('Next frame').click()
  assert.equal(await frame(page), 2)
  await drag(page, page.locator('.scene canvas'), 46, -24)
  await button('Copy frame link').click()
  await page.getByText('Frame link copied').waitFor()
  const link = await page.evaluate(() => window.copied)
  const position = readPosition(new URL(link).hash)
  assert.equal(position.id, 'twist-pike')
  assert.equal(position.mode, 'both')
  assert.equal(position.frame, 2)
  assert.equal(position.rate, .25)
  assert.ok(position.camera && !link.includes('review='))
  await page.goto(link)
  await waitView(page)
  assert.equal(await frame(page), 2)
  assert.equal(await current(page, 'Both'), 'true')
  assert.equal(await role(page, 'combobox', 'Playback speed').inputValue(), '0.25')
  await button('Copy frame link').click()
  await page.getByText('Frame link copied').waitFor()
  const again = readPosition(new URL(await page.evaluate(() => window.copied)).hash)
  for (const key of ['azimuth', 'polar', 'zoom']) {
    assert.ok(Math.abs(again.camera[key] - position.camera[key]) < 1e-9)
  }
  await page.goto(url + '#takeoff-tuck/both/51')
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '51')
  await snap(page, 'directions')
  await button('Hide controls').click()
  await snap(page, 'focus')
  await button('Show controls').click()
  assert.equal(await frame(page), 51)
  assert.equal(await page.evaluate(() => localStorage.getItem('tramped.shapes.v1.takeoff-tuck/forward')), '{"frames":5}')
  await page.close()
  console.log('Desktop · 32 takes, frame stepping, scrubbing, speed, focus, loop and frame link with camera')
}

async function mobile() {
  const page = await open(true)
  await page.goto(url + '?athlete=female#takeoff-pike/backward')
  await waitView(page)
  const pairs = role(page, 'combobox', 'Transition')
  assert.equal(await current(page, 'Backward'), 'true')
  await pairs.selectOption('takeoff-tuck')
  await direction(page, 'Both').tap()
  await role(page, 'button', 'Liftoff').tap()
  await role(page, 'button', 'Next frame').tap()
  assert.equal(await frame(page), 37)
  const bar = await role(page, 'slider', 'Frame').boundingBox()
  await page.touchscreen.tap(bar.x + bar.width / 2, bar.y + bar.height / 2)
  assert.equal(await frame(page), 28)
  await role(page, 'button', 'Hide controls').tap()
  await page.locator('.scene canvas').tap()
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '56')
  await role(page, 'button', 'Show controls').tap()
  assert.equal(await frame(page), 56)
  await pairs.selectOption('takeoff-pike')
  for (const [width, height] of [[320, 690], [393, 852], [768, 800], [844, 390], [568, 320], [834, 1194], [1024, 768]]) {
    await page.setViewportSize({width, height})
    await page.waitForFunction(w => {
      const c = document.querySelector('canvas[data-mode="3d"]')
      const ratio = Math.min(2, devicePixelRatio)
      return innerWidth === w && c.width === Math.floor(c.clientWidth * ratio) &&
        c.height === Math.floor(c.clientHeight * ratio)
    }, width)
    const overflows = await page.locator('header, main, .transport, footer, .workspace').evaluateAll(nodes =>
      nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName))
    assert.deepEqual(overflows, [], 'Overflow at ' + width + ' pixels')
    const {width: w, height: h} = await page.locator('.scene').boundingBox()
    const labels = await page.locator('.comparison span').evaluateAll(nodes =>
      nodes.map(n => n.getBoundingClientRect().top))
    assert.equal(labels[1] > labels[0], h > w)
    if (width === 393) await snap(page, 'phone')
  }
  await page.close()
  console.log('Touch · frame selection, female gymnast, portrait and landscape comparisons')
}

async function offline() {
  const page = await open()
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (name, ...args) {
      return name === 'webgl2' ? null : get.call(this, name, ...args)
    }
    Object.defineProperty(window, 'localStorage', {get() { throw Error('disabled') }})
  })
  await page.context().setOffline(true)
  await page.goto(new URL('../../dist/shapes.html', import.meta.url).href + '#review=old')
  await page.locator('canvas[data-mode="joints"]').waitFor()
  await page.getByText(/This link is outdated/).waitFor()
  await direction(page, 'Both').click()
  const difference = () => page.locator('.scene canvas').evaluate(canvas => {
    const ctx = canvas.getContext('2d')
    const w = canvas.width / 2, h = canvas.height
    const left = ctx.getImageData(0, 0, w, h).data
    const right = ctx.getImageData(w, 0, w, h).data
    let pixels = 0
    for (let i = 3; i < left.length; i += 4) if (Math.abs(left[i] - right[i]) > 32) pixels++
    return pixels
  })
  await page.keyboard.press('Home')
  assert.equal(await difference(), 0, 'Free Play has one common push-off')
  await page.keyboard.press('End')
  assert.ok(await difference() > 1000, 'the actual flips diverge in flight')
  await page.close()
  console.log('Offline · old drafts ignored, no WebGL or storage, identical push and distinct flips')
}

try {
  await compareGame()
  await desktop()
  await mobile()
  await offline()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
