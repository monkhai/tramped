// Optional. Run after build:shapes with playwright-core and a Chromium browser.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {PNG} from 'pngjs'
import {gameServer} from '../../web/serve.mjs'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {engineBundle} from '../../engine/bundle.mjs'
import {embedArtwork} from '../../scripts/venue/embed.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'
import {label, pairs, recordings, studies} from './motion.js'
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
    plugins: [embedArtwork], loader: {...engineBundle.loader, '.webp': 'dataurl'},
    define: {__FILM_CAST__: 'true', __CLIPS__: JSON.stringify(await savedClips())}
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

async function checkBackdrop(page) {
  // Look through an empty corner of the WebGL layer before any user input.
  const {x, y} = await page.locator('.scene canvas').boundingBox()
  const corner = await page.screenshot({clip: {x: x + 10, y: y + 10, width: 4, height: 4}})
  const {data} = PNG.sync.read(corner)
  assert.ok(data[2] > 0, 'the stage backdrop must be visible on the first frame')
}

async function bedStudies() {
  const page = await open()
  const button = name => role(page, 'button', name)
  const key = value => page.keyboard.press(value)
  const speed = role(page, 'combobox', 'Playback speed')
  const mark = async (name, target) => {
    await button(name).click()
    assert.equal(await frame(page), target)
    assert.equal(await button(name).getAttribute('aria-current'), 'step')
  }
  await page.goto(url + '#entry/blind')
  await waitView(page)
  await checkBackdrop(page)
  assert.equal(await frame(page), 43)
  await snap(page, 'contact')
  await button('Play').click()
  await button('Pause').waitFor()
  await button('Pause').click()
  assert.ok(await frame(page) < 43, 'first play starts at prep')
  for (const route of studies) {
    const [id, side] = route.split('/')
    const name = label(id, side)
    const take = read(id, side)
    await button(name).click()
    assert.equal(new URL(page.url()).hash, '#' + route)
    assert.equal(await button(name).getAttribute('aria-current'), 'true')
    assert.equal(await speed.inputValue(), '0.1')
    assert.equal(+(await role(page, 'slider', 'Frame').getAttribute('aria-valuemax')), take.frames.length - 1)
    if (id === 'entry') {
      await mark('Prep start', 0)
      await snap(page, side)
      await mark('First contact', take.contact)
      await mark('Full compression', take.frames.length - 1)
      await snap(page, side + '-bottom')
    } else {
      await mark('Liftoff', take.lift)
      await mark('Full compression', 0)
      await drag(page, role(page, 'slider', 'Frame'), -30, 0)
      assert.ok(await frame(page) > 0 && await frame(page) < take.lift)
      await snap(page, side + '-exit')
    }
    await key('t')
    assert.equal(await frame(page), take.contact ?? take.lift)
    await key('ArrowLeft')
    await button('Copy frame link').click()
    await page.getByText('Frame link copied').waitFor()
    const {frame: cursor, camera, ...link} = readPosition(new URL(await page.evaluate(() => window.copied)).hash)
    assert.equal(cursor, (take.contact ?? take.lift) - 1)
    assert.deepEqual(link, {id, direction: side, rate: .1})
    assert.ok(camera)
  }
  await speed.selectOption('0.25')
  await key('d')
  assert.equal(await frame(page), read('exit', 'forward').lift - 1)
  assert.equal(await speed.inputValue(), '0.1')
  await key(']')
  assert.equal(await frame(page), read('exit', 'backward').lift - 1)
  assert.equal(await speed.inputValue(), '0.25')
  await key(']')
  assert.equal(new URL(page.url()).hash, '#entry/blind')
  await key('ArrowRight')
  await key('d')
  assert.equal(new URL(page.url()).hash, '#entry/visible')
  assert.equal(await frame(page), 42)
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '43')
  await direction(page, 'Forward').click()
  assert.equal(new URL(page.url()).hash, '#takeoff-tuck/forward')
  await direction(page, 'Backward').click()
  await button('Straight → Pike').click()
  await key('End')
  await button('Blind entry').click()
  await direction(page, 'Backward').click()
  assert.equal(new URL(page.url()).hash, '#straight-pike/backward')
  assert.equal(await frame(page), 21)
  await page.close()
  console.log('Bed contact · four independent studies, first touch, full compression, liftoff, speed, links and history')
}

async function desktop() {
  const page = await open()
  const button = name => role(page, 'button', name)
  const track = role(page, 'slider', 'Frame')
  const speed = role(page, 'combobox', 'Playback speed')
  async function copyPosition() {
    await button('Copy frame link').click()
    await page.getByText('Frame link copied').waitFor()
    return readPosition(new URL(await page.evaluate(() => window.copied)).hash)
  }
  // A browser with old editor data must still show unmodified Free Play.
  await page.addInitScript(() => localStorage.setItem('tramped.shapes.v1.takeoff-tuck/forward', '{"frames":5}'))
  await page.goto(url)
  await waitView(page)
  await checkBackdrop(page)
  assert.equal(await current(page, 'Forward'), 'true')
  assert.equal(await page.getByRole('radio').count(), 2)
  assert.equal(await speed.inputValue(), '1')
  assert.equal(await page.locator('input,[role=tab],aside').count(), 0)
  assert.equal(await page.locator('nav .catalog button').count(), 16)
  assert.equal(await page.locator('nav .studies button').count(), 4)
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
  await page.keyboard.press('End')
  assert.equal(await frame(page), 56)
  await snap(page, 'tuck')
  await button('Loop').click()
  await speed.selectOption('0.1')
  await drag(page, page.locator('.scene canvas'), 34, 15)
  const original = await copyPosition()
  assert.equal(original.direction, 'forward')
  await direction(page, 'Backward').click()
  assert.equal(await frame(page), 51)
  assert.equal(await speed.inputValue(), '1')
  assert.equal(await button('Loop').getAttribute('aria-pressed'), 'false')
  assert.equal(await current(page, 'Backward'), 'true')
  assert.equal(new URL(page.url()).hash, '#takeoff-tuck/backward')
  await snap(page, 'backward')
  const other = await copyPosition()
  assert.equal(other.direction, 'backward')
  assert.notDeepEqual(other.camera, original.camera)
  await page.keyboard.press('c')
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
  await button('Straight → Pike').click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('d')
  assert.equal(await current(page, 'Forward'), 'true')
  assert.equal(await frame(page), 56)
  assert.equal(await speed.inputValue(), '0.1')
  assert.equal(await button('Loop').getAttribute('aria-pressed'), 'true')
  const restored = await copyPosition()
  for (const key of ['azimuth', 'polar', 'zoom']) {
    assert.ok(Math.abs(restored.camera[key] - original.camera[key]) < 1e-9)
  }
  await button('Play').click()
  await button('Pause').waitFor()
  await page.keyboard.press('d')
  assert.equal(await current(page, 'Backward'), 'true')
  assert.equal(await button('Play').isVisible(), true)
  assert.equal(await frame(page), 1)
  assert.equal(new URL(page.url()).hash, '#straight-pike/backward')
  await button('Takeoff → Tuck').click()
  assert.equal(await frame(page), 37)
  assert.ok(Math.abs((await copyPosition()).camera.azimuth) < 1e-9)
  await page.keyboard.press('?')
  await page.locator('dialog[open]').waitFor()
  await page.keyboard.press('Escape')

  for (const mode of ['Forward', 'Backward']) {
    await direction(page, mode).click()
    assert.equal(await current(page, mode), 'true')
    assert.equal(await role(page, 'navigation', mode + ' transitions').count(), 1)
    for (const id of pairs) {
      await button(label(id)).click()
      const take = read(id, mode.toLowerCase())
      assert.equal(new URL(page.url()).hash, '#' + id + '/' + take.direction)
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
  await speed.selectOption('0.25')
  await button('Play').click()
  await button('Pause').waitFor()
  await button('Pause').click()
  await button('Loop').click()
  await button('Twist → Pike').click()
  assert.equal(await speed.inputValue(), '1')
  await speed.selectOption('0.25')
  await track.focus()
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
  assert.equal(position.direction, 'backward')
  assert.equal(position.frame, 2)
  assert.equal(position.rate, .25)
  assert.ok(position.camera && !link.includes('review='))
  await page.goto(link)
  await waitView(page)
  assert.equal(await frame(page), 2)
  assert.equal(await current(page, 'Backward'), 'true')
  assert.equal(await speed.inputValue(), '0.25')
  await button('Copy frame link').click()
  await page.getByText('Frame link copied').waitFor()
  const again = readPosition(new URL(await page.evaluate(() => window.copied)).hash)
  for (const key of ['azimuth', 'polar', 'zoom']) {
    assert.ok(Math.abs(again.camera[key] - position.camera[key]) < 1e-9)
  }
  // Keep the athlete query so the legacy hash opens in the existing tab
  // without replacing the whole document and its independent review history.
  const legacy = new URL(link)
  legacy.hash = 'takeoff-tuck/both/51'
  await page.goto(legacy.href)
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '51')
  assert.equal(await current(page, 'Forward'), 'true')
  await page.waitForURL(u => u.hash === '#takeoff-tuck/forward/51')
  assert.equal(await direction(page, 'Both').count(), 0)
  await page.keyboard.press('d')
  assert.equal(await current(page, 'Backward'), 'true')
  assert.equal(await frame(page), 2)
  await page.keyboard.press('d')
  await button('Hide controls').click()
  await snap(page, 'focus')
  await button('Show controls').click()
  assert.equal(await frame(page), 51)
  legacy.hash = 'takeoff-tuck/both/36/0.1'
  await page.goto(legacy.href)
  await page.waitForURL(u => u.hash === '#takeoff-tuck/forward/36/0.1')
  assert.equal(await frame(page), 36)
  assert.equal(await speed.inputValue(), '0.1')
  await page.keyboard.press('ArrowRight')
  assert.equal(await frame(page), 37)
  await page.keyboard.press('d')
  assert.equal(await frame(page), 2)
  assert.equal(await speed.inputValue(), '0.25')
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '37')
  await page.goForward()
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '2')
  assert.equal(await current(page, 'Backward'), 'true')
  assert.equal(await page.evaluate(() => localStorage.getItem('tramped.shapes.v1.takeoff-tuck/forward')), '{"frames":5}')
  await page.close()
  console.log('Desktop · 32 independent takes, direction history, scrubbing, speed, focus, looping and camera links')
}

async function mobile() {
  const page = await open(true)
  await page.goto(url + '?athlete=female#takeoff-pike/backward')
  await waitView(page)
  await checkBackdrop(page)
  const pairs = role(page, 'combobox', 'Transition')
  assert.equal(await current(page, 'Backward'), 'true')
  await pairs.selectOption('takeoff-tuck')
  await role(page, 'button', 'Liftoff').tap()
  await role(page, 'button', 'Next frame').tap()
  assert.equal(await frame(page), 37)
  await direction(page, 'Forward').tap()
  assert.equal(await frame(page), 51)
  await pairs.selectOption('twist-tuck')
  await direction(page, 'Backward').tap()
  assert.equal(await pairs.inputValue(), 'takeoff-tuck')
  assert.equal(await frame(page), 37)
  const bar = await role(page, 'slider', 'Frame').boundingBox()
  await page.touchscreen.tap(bar.x + bar.width / 2, bar.y + bar.height / 2)
  assert.equal(await frame(page), 28)
  await role(page, 'button', 'Hide controls').tap()
  await page.locator('.scene canvas').tap()
  await page.waitForFunction(() => document.querySelector('[role=slider]').ariaValueNow === '56')
  await role(page, 'button', 'Show controls').tap()
  assert.equal(await frame(page), 56)
  await pairs.selectOption('entry/blind')
  await role(page, 'button', 'Prep start').tap()
  assert.equal(await frame(page), 0)
  await direction(page, 'Visible').tap()
  assert.equal(await frame(page), 43)
  await role(page, 'button', 'Full compression').tap()
  assert.equal(await frame(page), 78)
  await direction(page, 'Blind').tap()
  assert.equal(await frame(page), 0)
  await role(page, 'button', 'First contact').tap()
  await snap(page, 'phone-contact')
  await pairs.selectOption('exit/forward')
  await direction(page, 'Backward').tap()
  await role(page, 'button', 'Liftoff').tap()
  assert.equal(await frame(page), read('exit', 'backward').lift)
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
    assert.equal(await page.getByRole('radio').count(), 2)
    assert.equal(await current(page, 'Backward'), 'true')
    assert.equal(await page.locator('.scene canvas').count(), 1)
    if (width === 393) await snap(page, 'phone')
    if (await pairs.isVisible()) {
      await pairs.selectOption('entry/visible')
      const overlap = await page.locator('.landmarks button').evaluateAll(nodes => {
        const boxes = nodes.map(el => el.getBoundingClientRect())
        return boxes.some((box, i) => box.left < 0 || box.right > innerWidth || (i && box.left < boxes[i-1].right))
      })
      assert.equal(overlap, false, 'Bed markers overlap at ' + width + ' pixels')
      await pairs.selectOption('takeoff-pike')
    }
  }
  await page.close()
  console.log('Touch · independent directions, female gymnast, portrait and landscape layouts')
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
  const pixels = () => page.locator('.scene canvas').evaluate(canvas => canvas.toDataURL())
  await page.keyboard.press('Home')
  const compression = await pixels()
  await page.keyboard.press('End')
  const finish = await pixels()
  await direction(page, 'Backward').click()
  await page.keyboard.press('Home')
  assert.ok(await pixels() === compression, 'Free Play has one common push-off')
  await page.keyboard.press('End')
  assert.ok(await pixels() !== finish, 'the actual flips diverge in flight')
  await role(page, 'button', 'Blind entry').click()
  await page.keyboard.press('End')
  const bottom = await pixels()
  await role(page, 'button', 'Forward exit').click()
  assert.equal(await frame(page), 0)
  assert.ok(await pixels() === bottom, 'both studies meet at the same loaded pose')
  await page.keyboard.press('End')
  assert.ok(await pixels() !== bottom)
  await page.close()
  console.log('Offline · old drafts ignored, no WebGL or storage, identical push and distinct flips')
}

try {
  await compareGame()
  await bedStudies()
  await desktop()
  await mobile()
  await offline()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
