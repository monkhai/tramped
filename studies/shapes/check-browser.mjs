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
    console.log(athlete + ' · ' + count + ' rendered Free Play samples matched 18 joint transforms and bed depth')
    await page.close()
  }
}

const read = recordings(await savedClips())
const frame = page => role(page, 'slider', 'Frame').getAttribute('aria-valuenow').then(Number)
const direction = (page, mode) => role(page, 'radio', mode)
const current = (page, mode) => direction(page, mode).getAttribute('aria-checked')
const waitView = page => page.locator('canvas[data-mode="3d"]').waitFor()
const lastFrame = page => role(page, 'slider', 'Frame').getAttribute('aria-valuemax').then(Number)
const keyPress = page => role(page, 'slider', 'Key press')
const keyFrame = page => keyPress(page).getAttribute('aria-valuenow').then(Number)
const waitFrame = (page, tick) => page.waitForFunction(value =>
  document.querySelector('[aria-label="Frame"]')?.ariaValueNow === String(value), tick)

async function copyFrameLink(page) {
  await role(page, 'button', 'Copy frame link').click()
  await page.getByText('Frame link copied').waitFor()
  return page.evaluate(() => window.copied)
}

function checkCamera(actual, expected) {
  assert.ok(actual && expected)
  for (const axis of ['azimuth', 'polar', 'zoom']) {
    assert.ok(Math.abs(actual[axis] - expected[axis]) < 1e-9, axis)
  }
}

async function checkSingleMotion(page) {
  assert.equal(await page.locator('.contact-poses').count(), 0)
  assert.equal(await page.getByRole('radio', {name: /^(Free Play|Draft\b)/i}).count(), 0)
  assert.doesNotMatch(await page.title(), /\bDraft\b/i)
}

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
    assert.equal(await lastFrame(page), take.frames.length - 1)
    await checkSingleMotion(page)
    if (id === 'entry') {
      await mark('Prep start', 0)
      await snap(page, side)
      await mark('First contact', take.contact)
      await mark('Full compression', take.frames.length - 1)
      await snap(page, side + '-bottom')
    } else {
      await mark(side === 'backward' ? 'Liftoff · Peak arch' : 'Liftoff', take.lift)
      await mark('Full compression', 0)
      await drag(page, role(page, 'slider', 'Frame'), -30, 0)
      assert.ok(await frame(page) > 0 && await frame(page) < take.lift)
      await snap(page, side + '-exit')
    }
    await key('t')
    assert.equal(await frame(page), take.contact ?? take.lift)
    await key('ArrowLeft')
    await key('p')
    assert.equal(new URL(page.url()).hash, '#' + route)
    const {frame: cursor, camera, ...link} = readPosition(new URL(await copyFrameLink(page)).hash)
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
  await waitFrame(page, 43)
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

async function blindApproach() {
  const page = await open()
  const button = name => role(page, 'button', name)
  const key = k => page.keyboard.press(k)
  const time = () => page.locator('.timing').textContent()
  await page.goto(url + '#entry/blind')
  await waitView(page)
  assert.equal(await frame(page), 43)
  assert.equal(await time(), '-160 ms')
  await snap(page, 'blind-contact')
  await key('Space')
  await button('Pause').waitFor()
  assert.ok(await frame(page) < 43)
  await button('Play').waitFor()
  assert.equal(await frame(page), 75)
  assert.equal(await time(), '0 ms')
  await snap(page, 'blind-compression')
  await drag(page, page.locator('.scene canvas'), 60, 12)
  await key('t')
  const link = await copyFrameLink(page)
  const saved = readPosition(new URL(link).hash)
  assert.match(new URL(link).hash, /^#entry\/blind\/43\/0\.1\//)
  assert.equal(saved.frame, 43)
  assert.ok(Math.abs(saved.camera.azimuth) > .01)
  await page.goto(link)
  await waitView(page)
  assert.equal(await frame(page), 43)
  checkCamera(readPosition(new URL(await copyFrameLink(page)).hash).camera, saved.camera)
  await page.close()
  console.log('Blind entry · playback, first contact, full compression and camera links')
}

async function visibleApproach() {
  const page = await open()
  const key = k => page.keyboard.press(k)
  const button = name => role(page, 'button', name)
  await page.goto(url + '#entry/visible')
  await waitView(page)
  assert.equal(await frame(page), 43)
  assert.equal(await page.locator('.timing').textContent(), '-170 ms')
  await snap(page, 'visible-contact')
  await key('Space')
  await button('Pause').waitFor()
  assert.ok(await frame(page) < 43)
  await button('Play').waitFor()
  assert.equal(await frame(page), 77)
  await snap(page, 'visible-compression')
  await key('t')
  await key('ArrowRight')
  assert.equal(await frame(page), 44)
  const link = await copyFrameLink(page)
  assert.match(new URL(link).hash, /^#entry\/visible\/44\/0\.1\//)
  await key('d')
  await key('End')
  await key('d')
  assert.equal(new URL(page.url()).hash, '#entry/visible')
  assert.equal(await frame(page), 44)
  await page.goBack()
  await page.waitForURL(({hash}) => hash === '#entry/blind')
  await waitFrame(page, 75)
  await page.goto(link)
  await waitView(page)
  assert.equal(await frame(page), 44)
  await page.close()
  console.log('Visible entry · continuous playback, independent entry positions, history and links')
}

async function openLegacyMotion(page, link, version) {
  const legacy = new URL(link)
  const [id, side, tick, rate, orbit] = legacy.hash.slice(1).split('/')
  legacy.hash = [id, side, version, tick, rate, orbit].join('/')
  await page.goto(legacy.href)
  await page.waitForURL(link)
  await waitFrame(page, Number(tick))
  await page.locator('canvas:is([data-mode="3d"], [data-mode="joints"])').waitFor()
  assert.equal(await role(page, 'combobox', 'Playback speed').inputValue(), rate)
  const copied = new URL(await copyFrameLink(page))
  assert.ok(copied.hash.startsWith('#' + [id, side, tick, rate].join('/') + '/'))
  const [azimuth, polar, zoom] = orbit.split(',').map(Number)
  checkCamera(readPosition(copied.hash).camera, {azimuth, polar, zoom})
}

async function backwardTakeoffs() {
  const page = await open()
  const speed = role(page, 'combobox', 'Playback speed')
  const key = k => page.keyboard.press(k)

  for (const shape of ['straight', 'pike', 'tuck', 'twist']) {
    const id = 'takeoff-' + shape
    const route = '#' + id + '/backward'
    await page.goto(url + route)
    await waitView(page)
    await role(page, 'button', label(id)).and(page.locator('[aria-current=true]')).waitFor()
    assert.equal(await current(page, 'Backward'), 'true')
    assert.equal(await speed.inputValue(), '0.1')
    await checkSingleMotion(page)
    if (shape === 'straight') {
      assert.equal(await frame(page), 68)
      await key('t')
      assert.equal(await frame(page), 38)
      await snap(page, 'straight-arch')
    }
    await speed.selectOption('0.25')
    await drag(page, page.locator('.scene canvas'), 34, 15)
    const arch = role(page, 'button', 'Liftoff · Peak arch')
    await arch.click()
    assert.equal(await frame(page), 38)
    assert.equal(await page.getByTitle('Time relative to liftoff').textContent(), '0 ms')
    assert.equal(await arch.getAttribute('aria-current'), 'step')
    await role(page, 'slider', 'Frame').focus()
    await key('Home')
    await key('t')
    assert.equal(await frame(page), 38)
    const end = await lastFrame(page)
    const original = read(id, 'backward')
    assert.ok(end - 38 > original.frames.length - 1 - original.lift, id + ' should have more airborne ticks')

    await key('ArrowRight')
    const before = await copyFrameLink(page)
    await key('p')
    assert.equal(await frame(page), 39)
    assert.equal(new URL(page.url()).hash, route)
    assert.equal(await copyFrameLink(page), before)

    await key('End')
    assert.equal(await frame(page), end)
    const link = await copyFrameLink(page)
    const {camera, ...position} = readPosition(new URL(link).hash)
    assert.deepEqual(position, {id, direction: 'backward', frame: end, rate: .25})
    assert.ok(new URL(link).hash.startsWith(route + '/' + end + '/0.25/'))

    if (shape === 'straight') {
      const shared = await open()
      await shared.goto(link)
      await waitView(shared)
      assert.equal(shared.url(), link)
      assert.equal(await frame(shared), end)
      const sharedSpeed = role(shared, 'combobox', 'Playback speed')
      assert.equal(await sharedSpeed.inputValue(), '0.25')
      checkCamera(readPosition(new URL(await copyFrameLink(shared)).hash).camera, camera)

      await drag(shared, shared.locator('.scene canvas'), -28, 18)
      const live = readPosition(new URL(await copyFrameLink(shared)).hash).camera
      assert.notDeepEqual(live, camera)
      await shared.keyboard.press(']')
      await shared.waitForURL(({hash}) => hash === '#takeoff-pike/backward')
      await role(shared, 'button', label('takeoff-pike')).and(shared.locator('[aria-current=true]')).waitFor()
      await shared.keyboard.press('t')
      assert.equal(await frame(shared), 38)
      assert.equal(await sharedSpeed.inputValue(), '0.25')
      checkCamera(readPosition(new URL(await copyFrameLink(shared)).hash).camera, live)
      await shared.goBack()
      await waitFrame(shared, end)
      checkCamera(readPosition(new URL(await copyFrameLink(shared)).hash).camera, live)
      await shared.goForward()
      await waitFrame(shared, 38)
      assert.equal(await sharedSpeed.inputValue(), '0.25')

      await shared.setViewportSize({width: 620, height: 604})
      await shared.keyboard.press('h')
      await shared.locator('header').waitFor({state: 'hidden'})
      await shared.keyboard.press('h')
      await shared.locator('header').waitFor()
      await shared.setViewportSize({width: 1440, height: 900})
      await direction(shared, 'Forward').click()
      assert.equal(await role(shared, 'button', 'Liftoff · Peak arch').count(), 0)
      await role(shared, 'button', 'Liftoff').click()
      assert.equal(await frame(shared), 36)
      assert.equal(await sharedSpeed.inputValue(), '1')
      await checkSingleMotion(shared)
      await shared.close()
    }

    await key('Home')
    await key('c')
    await speed.selectOption('0.5')
    await openLegacyMotion(page, link, 'v1')
  }
  await page.close()
  console.log('Backward takeoffs · arch, liftoff, longer flight, links, sibling settings, history and narrow focus')
}

async function timingMarker() {
  const page = await open()
  await page.goto(url + '#takeoff-straight/backward/68/0.1/0,1.48,1.24?key=75')
  await waitView(page)
  const grip = keyPress(page)
  const stage = page.locator('.scene canvas')
  const rail = await page.locator('.key-rail').boundingBox()
  const head = await page.locator('.playhead').boundingBox()
  const end = await lastFrame(page)
  const pixels = rail.width / end
  const start = await grip.boundingBox()
  const x = start.x + start.width / 2, y = start.y + start.height / 2
  assert.equal(await keyFrame(page), 53)
  await page.mouse.move(x, y)
  await page.mouse.down()
  async function hold(tick) {
    await page.mouse.move(x + (tick - 53) * pixels, y, {steps: 4})
    assert.equal(await keyFrame(page), tick)
    assert.equal(await frame(page), 68)
    assert.equal(await lastFrame(page), end)
    assert.deepEqual(await page.locator('.playhead').boundingBox(), head)
  }
  await hold(38)
  const early = await stage.screenshot()
  await hold(68)
  assert.ok(!early.equals(await stage.screenshot()), 'the gymnast changes during the drag, before release')
  await page.mouse.up()
  const link = await copyFrameLink(page)
  const saved = readPosition(new URL(link).hash)
  assert.equal(saved.frame, 68)
  assert.equal(saved.keyMs, 150)
  checkCamera(saved.camera, {azimuth: 0, polar: 1.48, zoom: 1.24})
  assert.equal(new URL(page.url()).hash, new URL(link).hash)
  await page.goto(link)
  await waitView(page)
  assert.equal(await frame(page), 68)
  assert.equal(await keyFrame(page), 68)
  await grip.dblclick()
  assert.equal(await keyFrame(page), 38)
  assert.match(await grip.textContent(), /Held · 0 ms/)
  await grip.press('ArrowRight')
  assert.equal(await keyFrame(page), 39)
  await grip.press('Shift+ArrowRight')
  assert.equal(await keyFrame(page), 44)
  await grip.press('End')
  assert.equal(await keyFrame(page), 98)
  await page.mouse.click(rail.x + pixels * 47, y)
  assert.equal(await keyFrame(page), 47)
  assert.equal(await frame(page), 68)
  await page.keyboard.down('Shift')
  await page.mouse.click(rail.x + pixels * 59, rail.y + rail.height / 2)
  await page.keyboard.up('Shift')
  assert.equal(await keyFrame(page), 59)
  assert.equal(await frame(page), 68)
  await role(page, 'button', 'Straight').click()
  assert.equal(await frame(page), 59 + 54)
  await page.keyboard.press(']')
  await page.waitForURL(({hash}) => hash === '#takeoff-pike/backward?key=105')
  assert.equal(await keyFrame(page), 59)
  await direction(page, 'Forward').click()
  assert.equal(await grip.count(), 0)
  await page.close()
  console.log('Shape key · live drag at fixed frame, keyboard, placement, arrival, camera, links and siblings')
}

async function twistArms() {
  const page = await open()
  // Older browsers support the parameter iterator but omit .size.
  await page.addInitScript(() => { delete URLSearchParams.prototype.size })
  await page.goto(url + '#takeoff-twist/backward/43/0.1')
  await waitView(page)
  const angle = page.locator('.twist-angle')
  assert.equal(await angle.textContent(), '7° twist')
  await keyPress(page).press('End')
  assert.equal(await frame(page), 43)
  assert.equal(await angle.textContent(), '0° twist')
  await keyPress(page).press('Home')
  assert.equal(await angle.textContent(), '7° twist')
  await page.goto(url + '#takeoff-twist/backward/49/0.1')
  await page.waitForFunction(() => document.querySelector('.twist-angle').textContent === '17° twist')
  await page.goto(url + '#takeoff-twist/backward/77/0.25/0.7,1.43,1.21?key=75')
  await waitView(page)
  const canvas = page.locator('.scene canvas')
  const loop = role(page, 'button', 'Loop')
  const eighth = role(page, 'button', 'Eighth twist')
  const quarter = role(page, 'button', 'Quarter twist')
  const half = role(page, 'button', 'Half twist')
  const full = role(page, 'button', 'Full twist')
  assert.equal(await current(page, 'Bent arms'), 'true')
  await loop.click()
  await drag(page, canvas, -17, 12)
  const before = readPosition(new URL(await copyFrameLink(page)).hash)
  const bent = await canvas.screenshot()
  await role(page, 'radio', 'Straight arms').click()
  assert.equal(await current(page, 'Straight arms'), 'true')
  assert.ok(!bent.equals(await canvas.screenshot()))
  assert.equal(await frame(page), 77)
  assert.equal(await keyFrame(page), 53)
  assert.equal(await loop.getAttribute('aria-pressed'), 'true')
  const link = await copyFrameLink(page)
  const saved = readPosition(new URL(link).hash)
  assert.equal(saved.arms, 'straight')
  assert.equal(saved.rate, .25)
  assert.equal(saved.keyMs, 75)
  checkCamera(saved.camera, before.camera)
  await page.goto(link)
  await page.reload()
  await waitView(page)
  assert.equal(await current(page, 'Straight arms'), 'true')
  assert.equal(await frame(page), 77)
  assert.equal(await keyFrame(page), 53)
  await eighth.click()
  assert.equal(await frame(page), 76)
  await quarter.click()
  assert.equal(await frame(page), 87)
  await half.click()
  assert.equal(await frame(page), 103)
  assert.equal(await angle.textContent(), '181° twist')
  await full.click()
  assert.equal(await frame(page), 134)
  assert.equal(await angle.textContent(), '360° twist')
  await keyPress(page).press('Home')
  assert.equal(await frame(page), 134)
  assert.equal(readPosition(new URL(page.url()).hash).arms, 'straight')
  await eighth.click()
  assert.equal(await frame(page), 61)
  assert.equal(await angle.textContent(), '45° twist')
  await snap(page, 'twist-eighth')
  await quarter.click()
  assert.equal(await frame(page), 72)
  assert.equal(await angle.textContent(), '92° twist')
  await snap(page, 'twist-quarter')
  await full.click()
  assert.equal(await frame(page), 119)
  await half.click()
  assert.equal(await frame(page), 88)
  await page.keyboard.press('[')
  await page.waitForURL(({hash}) => hash === '#takeoff-tuck/backward')
  assert.equal(await role(page, 'radiogroup', 'Twist arms').count(), 0)
  await page.goBack()
  await role(page, 'radio', 'Straight arms').waitFor()
  assert.equal(await current(page, 'Straight arms'), 'true')
  assert.equal(await frame(page), 88)
  await role(page, 'radio', 'Bent arms').click()
  assert.equal(await frame(page), 88)
  assert.equal(await current(page, 'Bent arms'), 'true')
  await page.close()
  console.log('Twist · arm switch, timing, orbit, half and full turns, saved links and history')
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
  const backwardEnd = await lastFrame(page)
  assert.equal(await speed.inputValue(), '0.1')
  assert.equal(await button('Loop').getAttribute('aria-pressed'), 'false')
  assert.equal(await current(page, 'Backward'), 'true')
  assert.equal(new URL(page.url()).hash, '#takeoff-tuck/backward')
  await snap(page, 'backward')
  const other = await copyPosition()
  assert.equal(other.direction, 'backward')
  assert.notDeepEqual(other.camera, original.camera)
  await page.keyboard.press('c')
  await drag(page, track, 90, 0)
  assert.ok(await frame(page) > 0 && await frame(page) < backwardEnd)
  await page.keyboard.press('t')
  await page.keyboard.press('h')
  assert.equal(await page.locator('header').isVisible(), false)
  assert.equal(await page.locator('nav').isVisible(), false)
  assert.equal(await page.locator('footer').isVisible(), false)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  assert.equal(await frame(page), 39)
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
  assert.equal(await frame(page), 39)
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
      const lift = button(mode === 'Backward' ? 'Liftoff · Peak arch' : 'Liftoff')
      assert.equal(new URL(page.url()).hash, '#' + id + '/' + take.direction)
      if (mode === 'Backward' && id.startsWith('takeoff-')) {
        assert.ok(await lastFrame(page) - 38 > take.frames.length - 1 - take.lift)
      } else {
        assert.equal(await lastFrame(page), take.frames.length - 1)
        if (take.lift !== null) {
          await lift.click()
          assert.equal(await frame(page), take.lift)
        }
      }
      assert.equal(await lift.isVisible(), take.lift !== null)
      assert.equal(await button(label(id)).getAttribute('aria-current'), 'true')
    }
  }
  await button('Pike → Tuck').click()
  await page.keyboard.press('Space')
  await waitFrame(page, 21)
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
  await waitFrame(page, 51)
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
  await waitFrame(page, 37)
  await page.goForward()
  await waitFrame(page, 2)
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
  const touch = await page.context().newCDPSession(page)
  const start = await keyPress(page).boundingBox()
  const rail = await page.locator('.key-rail').boundingBox()
  const still = await frame(page)
  const point = {x: start.x + start.width / 2, y: start.y + start.height / 2}
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]})
  point.x += 20 * rail.width / await lastFrame(page)
  await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [point]})
  await page.waitForFunction(() => document.querySelector('.key-grip').ariaValueNow === '58')
  assert.equal(await frame(page), still)
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []})
  await touch.detach()
  assert.equal(await keyFrame(page), 58)
  await snap(page, 'phone-key')
  await pairs.selectOption('takeoff-tuck')
  await role(page, 'button', 'Liftoff · Peak arch').tap()
  await role(page, 'button', 'Next frame').tap()
  assert.equal(await frame(page), 39)
  await direction(page, 'Forward').tap()
  assert.equal(await frame(page), 51)
  await pairs.selectOption('twist-tuck')
  await direction(page, 'Backward').tap()
  assert.equal(await pairs.inputValue(), 'takeoff-tuck')
  assert.equal(await frame(page), 39)
  const end = await lastFrame(page)
  const bar = await role(page, 'slider', 'Frame').boundingBox()
  await page.touchscreen.tap(bar.x + bar.width / 2, bar.y + bar.height / 2)
  assert.ok(Math.abs(await frame(page) - end / 2) <= 1)
  await role(page, 'button', 'Hide controls').tap()
  await page.locator('.scene canvas').tap()
  await waitFrame(page, end)
  await role(page, 'button', 'Show controls').tap()
  assert.equal(await frame(page), end)
  await pairs.selectOption('entry/blind')
  await role(page, 'button', 'Prep start').tap()
  assert.equal(await frame(page), 0)
  await direction(page, 'Visible').tap()
  assert.equal(await frame(page), 43)
  await snap(page, 'phone-visible-contact')
  await role(page, 'button', 'Full compression').tap()
  assert.equal(await frame(page), 77)
  await direction(page, 'Blind').tap()
  assert.equal(await frame(page), 0)
  await role(page, 'button', 'First contact').tap()
  assert.equal(await frame(page), 43)
  await snap(page, 'phone-contact')
  await role(page, 'button', 'Full compression').tap()
  assert.equal(await frame(page), 75)
  for (const [width, height] of [[320, 690], [568, 320], [768, 800], [821, 640], [393, 852]]) {
    await page.setViewportSize({width, height})
    const switcher = await role(page, 'radiogroup', 'Entry').boundingBox()
    const stage = await page.locator('.scene canvas').boundingBox()
    assert.ok(switcher.y + switcher.height <= stage.y && switcher.x + switcher.width <= width)
    assert.equal(await page.locator('header').evaluate(el => el.scrollWidth > el.clientWidth + 1), false)
  }
  assert.equal(await frame(page), 75)
  await direction(page, 'Visible').tap()
  assert.equal(await frame(page), 77)
  await checkSingleMotion(page)
  await pairs.selectOption('exit/forward')
  await direction(page, 'Backward').tap()
  await role(page, 'button', 'Liftoff · Peak arch').tap()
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
    assert.equal(await role(page, 'radiogroup', 'Direction').getByRole('radio').count(), 2)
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
      await pairs.selectOption('takeoff-twist')
      const tick = await frame(page)
      await role(page, 'radio', 'Straight arms').tap()
      assert.equal(await frame(page), tick)
      assert.equal(await current(page, 'Straight arms'), 'true')
      const clipped = await page.locator('header, .twist-options, .landmarks, .transport').evaluateAll(nodes =>
        nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName))
      assert.deepEqual(clipped, [], 'Twist controls at ' + width + ' pixels')
      await role(page, 'radio', 'Bent arms').tap()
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
  const key = value => page.keyboard.press(value)
  await key('End')
  const forward = await pixels()
  await direction(page, 'Backward').click()
  await key('End')
  assert.equal(await frame(page), await lastFrame(page))
  const backward = await pixels()
  assert.notEqual(backward, forward, 'the flips diverge in flight')
  await key('t')
  assert.equal(await frame(page), 38)
  const liftoff = await pixels()
  assert.notEqual(liftoff, backward)
  await key('p')
  assert.equal(await pixels(), liftoff)

  for (const [route, versions] of [
    ['entry/blind', ['v3', 'v2']], ['entry/visible', ['v1']],
    ['exit/forward', ['v1']], ['exit/backward', ['v1']]
  ]) {
    const take = read(...route.split('/'))
    const tick = take.contact ?? take.lift
    const link = new URL(page.url())
    link.hash = route + '/' + tick + '/0.25/0.23,1.43,1.15'
    await page.goto(link.href)
    await waitFrame(page, tick)
    await checkSingleMotion(page)
    const pose = await pixels()
    await key('p')
    assert.equal(await pixels(), pose, route + ' keeps its current pose on P')
    for (const version of versions) {
      await key('Home')
      assert.notEqual(await pixels(), pose)
      await key('c')
      await openLegacyMotion(page, link.href, version)
      assert.equal(await pixels(), pose, route + '/' + version + ' shows the current pose')
    }
  }
  await page.close()
  console.log('Offline · no WebGL or storage, distinct flips and canonical contact poses from old links')
}

async function contactPreview() {
  const page = await open()
  await page.clock.install()
  await page.goto(new URL('../contact.html?arena=pamplona-2025', url).href)
  await page.locator('canvas[data-phase=ready]').waitFor()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000))

  const canvas = page.locator('canvas[data-phase]')
  const phase = () => canvas.evaluate(el => el.dataset.phase)
  const bounce = () => canvas.evaluate(el => Number(el.dataset.bounce))
  const skills = page.locator('#skillTally .skill-name')
  const original = role(page, 'button', 'Original')
  const contacts = role(page, 'button', 'Studio')
  const demo = page.locator('#demo')
  const rate = page.locator('#rate')
  // A paused clock cannot supply the animation frames used for click stability checks.
  const click = button => button.click({force: true})
  const checkMode = async active => {
    assert.equal(await original.getAttribute('aria-pressed'), String(!active))
    assert.equal(await contacts.getAttribute('aria-pressed'), String(active))
  }
  await checkMode(true)
  await click(original)
  await checkMode(false)
  await click(contacts)
  await checkMode(true)

  assert.equal(await demo.getAttribute('aria-label'), 'Watch sequence')
  await click(demo)
  assert.equal(await demo.getAttribute('aria-label'), 'End demo')
  let count = await bounce(), maxTravel = 0
  for (let elapsed = 0; count < 4 && elapsed < 12_000; elapsed += 100) {
    await page.clock.fastForward(100)
    count = await bounce()
    const x = await canvas.evaluate(el => Number(el.dataset.centerX))
    maxTravel = Math.max(maxTravel, Math.abs(x))
  }
  assert.equal(count, 4, 'The demo reaches its fourth bounce')
  assert.ok(maxTravel < .15, 'Both connected flips stay near the center')
  assert.equal(await phase(), 'air')
  assert.deepEqual(await skills.allTextContents(), ['Front layout', 'Back layout', 'Back layout'])
  assert.equal(await rate.textContent(), '1×')
  await click(rate)
  assert.equal(await rate.textContent(), '0.5×')
  assert.equal(await rate.getAttribute('aria-pressed'), 'true')
  await click(rate)
  assert.equal(await rate.textContent(), '1×')
  assert.equal(await rate.getAttribute('aria-pressed'), 'false')

  await click(demo)
  await page.clock.runFor(100)
  assert.equal(await demo.getAttribute('aria-label'), 'Watch sequence')
  assert.equal(await rate.isHidden(), true)
  assert.equal(await skills.count(), 0)
  assert.equal(await phase(), 'ready')
  await page.keyboard.down('Space')
  await page.clock.runFor(100)
  assert.equal(await phase(), 'air')
  for (let i = 0; i < 16 && !await bounce(); i++) await page.clock.fastForward(100)
  await page.keyboard.up('Space')
  assert.equal(await bounce(), 1)
  assert.equal(await page.evaluate(() => localStorage.getItem('tramped.badges.v1.pamplona-2025')), null,
    'Live contact experiments must not award badges in the main game')
  await page.keyboard.press('r')
  await page.clock.runFor(100)
  assert.equal(await phase(), 'ready')
  assert.equal(await bounce(), 0)
  await page.close()

  for (const demo of ['over', 'under']) {
    const pair = await open()
    await pair.clock.install()
    await pair.goto(new URL('../contact.html?demo=' + demo, url).href)
    await pair.locator('#demo[aria-label="End demo"]').waitFor()
    assert.match(await pair.locator('#mode').textContent(), new RegExp(demo + '-rotated', 'i'))
    await pair.clock.pauseAt(new Date(await pair.evaluate(() => Date.now()) + 1000))
    for (let i = 0; i < 72; i++) {
      await pair.clock.fastForward(100)
      if (await pair.locator('canvas[data-bounce="3"]').count()) break
    }
    assert.deepEqual(await pair.locator('#skillTally .skill-name').allTextContents(), ['Back layout', 'Back layout'])
    assert.equal(await pair.locator('canvas[data-bounce="3"]').count(), 1)
    await pair.close()
  }
  console.log('Contact preview · near-center sequence, over/under links, motion switch, speed, jump and reset')
}

async function tuneEntry() {
  const page = await open()
  await page.goto(url + '#entry/visible')
  await role(page, 'button', 'Tune entry').click()
  const time = role(page, 'slider', 'Time to contact')
  const angle = role(page, 'slider', 'Start angle')
  const limit = role(page, 'slider', 'Landing limit')
  const cue = page.locator('.entry-phase')
  const result = page.locator('.entry-result')
  const trial = () => readPosition(new URL(page.url()).hash).trial
  assert.deepEqual(trial(), {sample: 'short', time: 220, start: 62, limit: 25})
  await role(page, 'button', 'Entry starts').click()
  assert.match(await cue.textContent(), /155 ms to contact.*Entry from key/)
  await page.keyboard.press('ArrowLeft')
  assert.match(await cue.textContent(), /Waiting for angle/)
  await time.press('Home')
  assert.match(await cue.textContent(), /Waiting for time/)
  await angle.press('ArrowRight')
  assert.equal(trial().start, 63)
  await limit.press('ArrowLeft')
  assert.match(await result.textContent(), /Outside limit/)
  const miss = await page.locator('.entry-actions a').getAttribute('href')
  await limit.press('ArrowRight')
  assert.match(await result.textContent(), /Feet landing/)
  const land = await page.locator('.entry-actions a').getAttribute('href')
  await role(page, 'button', 'Reset entry').click()
  await role(page, 'radio', 'High layout').click()
  await role(page, 'button', 'Entry starts').click()
  assert.match(await cue.textContent(), /95 ms to contact.*Entry from key/)
  await page.keyboard.press('ArrowLeft')
  assert.match(await cue.textContent(), /100 ms to contact.*Layout held/)
  await snap(page, 'entry-layout-held')
  await role(page, 'button', 'Copy frame link').click()
  const copy = new URL(await page.evaluate(() => window.copied))
  assert.deepEqual(readPosition(copy.hash).trial, trial())
  await page.setViewportSize({width: 393, height: 852})
  await page.goto(copy.href)
  await page.getByText(/Layout held/).waitFor()
  await page.locator('canvas[data-mode="3d"]').waitFor()
  await snap(page, 'entry-tune-phone')
  await role(page, 'button', 'Return to reference').click()
  assert.equal(trial(), undefined)
  await page.close()

  // Follow both links in real Free Play. An angle change in Studio
  // should affect the spring verdict, not just the label on the slider.
  for (const [link, accepted] of [[miss, false], [land, true]]) {
    const game = await open()
    await game.clock.install()
    await game.goto(new URL(link, url).href)
    await game.locator('canvas[data-phase]').waitFor()
    await game.clock.pauseAt(new Date(await game.evaluate(() => Date.now()) + 500))
    const editor = new URL(await game.locator('#entryEditor').getAttribute('href'), url)
    assert.deepEqual(readPosition(editor.hash).trial, {sample: 'short', time: 80, start: 63, limit: accepted ? 25 : 24})
    const canvas = game.locator('canvas[data-phase]')
    for (let i = 0; i < 50; i++) {
      await game.clock.fastForward(80)
      const phase = await canvas.getAttribute('data-phase')
      if (phase === 'miss' || (phase === 'bed' && await canvas.getAttribute('data-bounce') === '1')) break
    }
    assert.equal(await canvas.getAttribute('data-phase'), accepted ? 'bed' : 'miss')
    await game.close()
  }
  console.log('Entry · timing, angle, held layout, saved frame, phone and live 24°/25° outcomes')
}

async function playableShapes() {
  const page = await open()
  await page.clock.install()
  await page.goto(new URL('../contact.html?demo=shapes', url).href)
  await page.locator('#demo[aria-label="End demo"]').waitFor()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
  const canvas = page.locator('canvas[data-phase]')
  const skills = page.locator('#skillTally .skill-name')
  const labels = new Set()
  for (let i = 0; i < 145; i++) {
    labels.add(await page.locator('#mode').textContent())
    await page.clock.fastForward(100)
    if (await canvas.getAttribute('data-bounce') === '5') break
  }
  assert.deepEqual([...labels], ['Pike', 'Tuck', 'Straight', 'Twist'])
  assert.deepEqual(await skills.allTextContents(), ['Double back pike', 'Double back tuck', 'Double back layout', 'Full layout'])
  await role(page, 'button', 'End demo').click({force: true})
  await role(page, 'button', 'Watch triff').click({force: true})
  let held = false
  for (let i = 0; i < 115; i++) {
    await page.clock.fastForward(100)
    const count = await canvas.getAttribute('data-bounce')
    if (count === '3' && await canvas.getAttribute('data-exit-held') === 'true') held = true
    if (count === '4') break
  }
  assert.ok(held)
  assert.deepEqual(await skills.allTextContents(), ['Triff half in half out tuck'])
  await snap(page, 'free-play-triff')
  await page.close()
  console.log('Free Play · four connected landings and a triff from two height bounces')
}

async function playableTwists(touch) {
  const page = await open(touch)
  await page.clock.install()
  await page.goto(new URL('../contact.html?demo=' + (touch ? 'twist' : 'set'), url).href)
  await page.locator('#demo[aria-label="End demo"]').waitFor()
  await page.locator('canvas[data-phase]').waitFor()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
  const watch = role(page, 'button', 'Watch twists')
  const mode = page.locator('#mode')
  const canvas = page.locator('canvas[data-phase]')
  const setKey = touch ? 'Shift' : 'KeyA'
  const setPad = page.locator('button[data-key="Shift"]')
  assert.equal(await setPad.locator('span').textContent(), 'Set')
  assert.match(await setPad.getAttribute('title'), /Hold A for Set.*tuck or pike/)
  const keys = page.locator('.pads kbd')
  assert.deepEqual(await keys.allTextContents(), ['A', 'S', 'D', 'F', 'Space', '←', '↑', '→'])
  if (!touch) {
    assert.equal(await mode.textContent(), 'Forward set')
    for (let i = 0; i < 40 && await canvas.getAttribute('data-bounce') !== '2'; i++) {
      await page.clock.fastForward(100)
    }
    assert.equal(await canvas.getAttribute('data-exit-held'), 'true')
    assert.deepEqual(await page.locator('#skillTally .skill-name').allTextContents(), ['Front layout'])
    await role(page, 'button', 'End demo').click({force: true})
    await role(page, 'button', 'Watch sequence').click({force: true})
    assert.equal(await mode.textContent(), 'Forward set')
    await role(page, 'button', 'End demo').click({force: true})
    await watch.click({force: true})
  }
  assert.equal(await mode.textContent(), 'Bent arms')
  assert.equal(await watch.isHidden(), true)
  if (!touch) {
    for (let i = 0; i < 72; i++) {
      await page.clock.fastForward(100)
      if (await canvas.getAttribute('data-bounce') === '3') break
    }
    assert.equal(await mode.textContent(), 'Straight arms')
    assert.deepEqual(await page.locator('#skillTally .skill-name').allTextContents(), ['Full layout', 'Full layout'])
    await role(page, 'button', 'End demo').click({force: true})
    await watch.click({force: true})
  }

  // A real key or finger takes over immediately. Keep Jump held while
  // the other finger releases Flip left and taps Twist twice.
  const device = touch && await page.context().newCDPSession(page)
  async function key(code, down) {
    if (!touch) return down ? page.keyboard.down(code) : page.keyboard.up(code)
    const {x, y, width, height} = await page.locator('button[data-key="' + code + '"]').boundingBox()
    const id = code === 'Space' ? 1 : code === 'Shift' ? 3 : 2
    await device.send('Input.dispatchTouchEvent', {
      type: down ? 'touchStart' : 'touchEnd', touchPoints: [{id, x: x + width / 2, y: y + height / 2}]
    })
  }
  const wait = async ms => {
    while (ms > 0) {
      const dt = Math.min(ms, 65)
      await page.clock.fastForward(dt)
      ms -= dt
    }
  }
  await key('Space', true)
  await wait(65)
  assert.ok(await watch.isVisible())
  assert.equal(await page.locator('#playback').isHidden(), true)
  await key('ArrowLeft', true)
  await wait(690)
  assert.equal(await canvas.getAttribute('data-phase'), 'bed')
  await key('ArrowLeft', false)
  for (const gap of [42, 68]) {
    await wait(gap)
    await key('ArrowUp', true)
    await wait(35)
    await key('ArrowUp', false)
  }
  await wait(245)
  assert.equal(await canvas.getAttribute('data-bounce'), '1')
  assert.ok(Number(await canvas.getAttribute('data-flip-rate')) > 0)
  assert.equal(await canvas.getAttribute('data-twist-shape'), 'straight')
  await wait(90)
  await snap(page, touch ? 'free-play-touch-twist' : 'free-play-twist')
  await wait(275)
  assert.equal(await canvas.getAttribute('data-twist'), '360')
  await key('Space', false)

  // Compare at the same point on the rise with the same half-second charge.
  async function launch(shape, arrow = 'ArrowLeft') {
    await page.keyboard.press('KeyR')
    await key('Space', true)
    await wait(255)
    await key(arrow, true)
    await wait(500)
    await key(arrow, false)
    if (shape) await key(shape, true)
    await wait(375)
    return Number(await canvas.getAttribute('data-flip-rate'))
  }
  const layoutRate = await launch('KeyF')
  await key('KeyF', false)
  await key('Space', false)
  let openRate
  for (const arrow of ['ArrowLeft', 'ArrowRight']) {
    const rate = await launch(null, arrow)
    openRate = Math.abs(rate)
    assert.equal(await canvas.getAttribute('data-exit-held'), 'false')
    assert.ok(Math.abs(rate) > 0 && Math.abs(rate) < layoutRate)
    await key(setKey, true)
    await wait(150)
    assert.equal(await canvas.getAttribute('data-exit-held'), 'true')
    await key(setKey, false)
    await wait(200)
    assert.equal(await canvas.getAttribute('data-exit-held'), 'false')
    await key('Space', false)
  }
  const setRate = await launch(setKey)
  assert.equal(await canvas.getAttribute('data-exit-held'), 'true')
  assert.ok(setRate < layoutRate && Math.abs(setRate / openRate - 1.2) < 1e-6)
  await snap(page, touch ? 'free-play-touch-exit' : 'free-play-exit')
  await key('ArrowUp', true)
  await wait(30)
  await key('ArrowUp', false)
  await wait(460)
  assert.equal(await canvas.getAttribute('data-twist'), '180')
  await key(setKey, false)
  await wait(35)
  assert.equal(await canvas.getAttribute('data-exit-held'), 'false')
  await key('Space', false)
  // Keep Set held through the single, the loaded bed and the next takeoff.
  await launch(setKey)
  await wait(2025)
  assert.equal(await canvas.getAttribute('data-phase'), 'bed')
  assert.equal(await canvas.getAttribute('data-exit-held'), 'true')
  await wait(450)
  assert.equal(await canvas.getAttribute('data-bounce'), '2')
  assert.equal(await canvas.getAttribute('data-phase'), 'air')
  assert.equal(await canvas.getAttribute('data-exit-held'), 'true')
  assert.deepEqual(await page.locator('#skillTally .skill-name').allTextContents(), ['Back layout'])
  await key(setKey, false)
  await key('Space', false)
  // Repeat the same half-second charge facing forward, on keys and pads.
  const frontRate = await launch(setKey, 'ArrowRight')
  assert.ok(Math.abs(frontRate / setRate + 1) < 1e-6)
  await wait(250)
  await snap(page, touch ? 'free-play-touch-forward-exit' : 'free-play-forward-exit')
  await wait(2225)
  assert.equal(await canvas.getAttribute('data-bounce'), '2')
  assert.equal(await canvas.getAttribute('data-exit-held'), 'true')
  assert.deepEqual(await page.locator('#skillTally .skill-name').allTextContents(), ['Front layout'])
  await key(setKey, false)
  await key('Space', false)
  // Pull at the same point on the rise. One finger can switch shape pads.
  async function pull(hold, shape) {
    await launch(hold)
    await key(hold, false)
    await key(shape, true)
    await wait(225)
    const speed = Number(await canvas.getAttribute('data-flip-rate'))
    await key(shape, false)
    await key('Space', false)
    return speed
  }
  for (const shape of ['KeyS', 'KeyD', 'KeyF']) {
    const set = await pull(setKey, shape)
    const straight = await pull('KeyF', shape)
    assert.ok(Math.abs(set - straight) < .01, shape + ' from Set ' + set + ', from layout ' + straight)
    if (shape === 'KeyF') assert.ok(Math.abs(set - layoutRate) < .1)
    else assert.ok(set > layoutRate)
  }
  if (!touch) {
    for (const shift of ['ShiftLeft', 'ShiftRight']) {
      await key(shift, true)
      await wait(45)
      assert.equal(await canvas.getAttribute('data-exit-held'), 'false')
      await key(shift, false)
    }
    await page.keyboard.press('Escape')
    await page.locator('[data-page="keys"]').click({force: true})
    await role(page, 'button', 'Assign Set').click({force: true})
    await page.keyboard.press('KeyS')
    assert.deepEqual((await keys.allTextContents()).slice(0, 2), ['S', 'A'])
    assert.match(await setPad.getAttribute('title'), /Hold S for Set/)
    assert.ok((await page.locator('#help').textContent()).includes(await setPad.getAttribute('title')))
    assert.match(await page.locator('#watchTriff').getAttribute('title'), /^Hold S,/)
    await page.locator('#restoreKeys').click({force: true})
    assert.deepEqual((await keys.allTextContents()).slice(0, 2), ['A', 'S'])
    assert.match(await page.locator('#watchTriff').getAttribute('title'), /^Hold A,/)
  }
  await page.close()
}

// Keep the exported review on disk only for the life of the first browser
// context. Reopen it on a separate phone with no shared keys or state.
async function reviewRun() {
  async function boot(touch) {
    const page = await open(touch)
    await page.clock.install()
    await page.goto(new URL('../contact.html?perf=0', url).href)
    await page.locator('canvas[data-phase=ready]').waitFor()
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
    const draw = () => page.clock.runFor(42)
    const button = async id => {
      const control = page.locator('#' + id)
      if (touch) await control.tap({force: true})
      else await control.click({force: true})
      await draw()
    }
    const canvas = page.locator('canvas[data-phase]')
    const data = () => canvas.evaluate(c => ({...c.dataset}))
    const picture = async () => {
      const s = await data()
      return [s.reviewMode, s.reviewFrame, s.reviewX, s.reviewY, s.reviewFoot]
    }
    const input = async (id, file) => {
      const picker = page.waitForEvent('filechooser')
      await button(id)
      await (await picker).setFiles(file)
      await page.locator('main.reviewing').waitFor()
      await draw()
    }
    const download = async id => {
      const event = page.waitForEvent('download')
      await button(id)
      return (await event).path()
    }
    const press = async code => {
      await page.keyboard.press(code)
      await draw()
    }
    return {page, canvas, data, picture, button, input, press, draw, download}
  }

  const run = await boot(false)
  const {page, canvas, data, picture, button, press, draw, download} = run
  await page.keyboard.down('Space')
  for (let i = 0; i < 136; i++) await page.clock.fastForward(27)
  const live = await data()
  assert.equal(live.bounce, '2')
  await press('KeyV')
  await page.keyboard.up('Space')
  assert.equal((await data()).reviewMode, 'screen')
  assert.equal(await page.locator('#reviewRange').inputValue(), '1')
  await page.locator('#reviewRange').selectOption('-1')
  await press('End')
  const last = await data()
  for (const [a, b] of [['centerX', 'reviewX'], ['centerY', 'reviewY'], ['footX', 'reviewFoot']]) {
    assert.equal(Number(last[b]).toFixed(5), live[a])
  }
  const trail = page.locator('#reviewTrail')
  assert.equal(await trail.isVisible(), false)
  await press('KeyC')
  assert.equal(await trail.isVisible(), true)
  assert.equal(await page.locator('#reviewDelta').textContent(), 'Δx 0.0 cm\nΔy 0.0 cm')
  const readPath = () => trail.locator('polyline').first().getAttribute('points')
  assert.ok((await readPath()).split(' ').length > 2)
  await button('reviewTick')
  const path = await readPath()
  assert.equal(path.split(' ').length, 41)
  assert.doesNotMatch(path, /NaN|Infinity/)
  await press('ArrowLeft')
  assert.notEqual(await readPath(), path)
  await press('ArrowRight')
  assert.equal(await readPath(), path)
  await snap(page, 'review-center')
  await button('reviewScreen')
  await button('reviewMass')
  assert.equal(await trail.isVisible(), false)
  await press('BracketLeft')
  await press('ArrowRight')
  const marked = await picture()
  await press('ArrowLeft')
  await press('ArrowRight')
  assert.deepEqual(await picture(), marked)
  await snap(page, 'review-contact')

  const box = await canvas.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * .77)
  const note = 'Watch the planted foot on the next push'
  await page.locator('#reviewNote').focus()
  await page.keyboard.type(note)
  await press('Enter')
  await snap(page, 'review-marker')
  assert.equal(await page.locator('#reviewPoint').isVisible(), true)
  await button('reviewTick')
  await press('ArrowRight')
  const tick = await picture()
  assert.equal(tick[0], 'tick')
  await press('KeyM')
  await page.locator('#reviewNote').fill('Check the hips')
  await press('Enter')
  await button('reviewMarks')
  assert.equal(await page.locator('#reviewItems li').count(), 2)
  await button('reviewCopy')
  assert.match(await page.evaluate(() => window.copied), /Screen .*Watch the planted foot.*\n.*Frame .*Check the hips/)
  await page.locator('#reviewItems button').first().click({force: true})
  await draw()
  assert.deepEqual(await picture(), marked)
  const saved = await download('reviewSave')
  await press('Space')
  await page.clock.fastForward(275)
  await press('Space')
  assert.notDeepEqual(await picture(), marked)
  assert.equal((await data()).bounce, live.bounce)
  await press('Escape')
  const original = await download('savePaused')
  await button('resume')
  await page.clock.fastForward(80)
  await press('KeyV')
  assert.equal(await page.locator('#reviewMarks b').textContent(), '2')

  const phone = await boot(true)
  const mobile = phone.page
  async function checkImage() {
    // A ResizeObserver running after a paused draw can erase the entire
    // WebGL buffer, while the DOM still reports the correct pose.
    const box = await phone.canvas.boundingBox()
    const clip = {x: box.x + .43 * box.width, y: box.y + .41 * box.height,
      width: .14 * box.width, height: .22 * box.height}
    const {data} = PNG.sync.read(await mobile.screenshot({clip}))
    const shades = new Set()
    for (let i = 0; i < data.length; i += 4) shades.add(data[i])
    assert.ok(shades.size > 24, 'Visible gymnast in the paused review')
  }
  await phone.button('pause')
  await phone.input('reviewOpen', saved)
  assert.deepEqual(await phone.picture(), marked)
  assert.equal(await mobile.locator('#reviewNote').inputValue(), note)
  assert.equal(await mobile.locator('#reviewPoint').isVisible(), true)
  await checkImage()
  await phone.button('reviewMass')
  assert.equal(await mobile.locator('#reviewTrail').isVisible(), true)
  await snap(mobile, 'review-phone-center')
  await phone.button('reviewMass')
  await snap(mobile, 'review-phone')
  await phone.button('reviewNext')
  await phone.button('reviewPrev')
  assert.deepEqual(await phone.picture(), marked)
  // A note needs its own row in landscape. Toggling it while stepping
  // must leave the foot and the transport controls in the same place.
  await mobile.setViewportSize({width: 667, height: 375})
  await phone.draw()
  const field = await mobile.locator('#reviewNote').boundingBox()
  const slider = await mobile.locator('#reviewScrub').boundingBox()
  assert.ok(field.y >= slider.y + slider.height && field.y + field.height <= 375)
  const markedBox = await phone.canvas.boundingBox()
  await phone.button('reviewNext')
  assert.deepEqual(await phone.canvas.boundingBox(), markedBox)
  await phone.button('reviewPrev')
  assert.deepEqual(await phone.picture(), marked)
  await mobile.setViewportSize({width: 393, height: 852})
  await phone.draw()
  await phone.button('reviewMarks')
  await mobile.locator('#reviewItems button').last().tap({force: true})
  await phone.draw()
  assert.deepEqual(await phone.picture(), tick)
  await phone.button('reviewRemove')
  assert.equal(await mobile.locator('#reviewMarks b').textContent(), '1')
  await phone.input('reviewImport', original)
  await mobile.locator('#reviewScreen:disabled').waitFor()
  await phone.draw()
  assert.equal((await phone.data()).reviewMode, 'tick')
  assert.equal(await mobile.locator('#reviewMarks b').textContent(), '0')
  await phone.button('reviewPrevBed')
  await phone.button('reviewNextBed')
  assert.equal(await mobile.locator('#reviewRange').inputValue(), '1')
  await mobile.setViewportSize({width: 852, height: 393})
  await phone.draw()
  await phone.button('reviewNext')
  await checkImage()
  await snap(mobile, 'review-landscape')
  await phone.input('reviewImport', {name: 'broken.jsonl', mimeType: 'text/plain', buffer: Buffer.from('{')})
  await mobile.locator('#reviewMessage').filter({hasText: 'Choose a Trampoline'}).waitFor()
  assert.equal((await phone.data()).reviewMode, 'tick')
  await mobile.close()
  await page.close()

  const example = await open()
  await example.goto(new URL('../contact.html?perf=0&review=example&mass=1', url).href)
  await example.locator('canvas[data-review-mode="tick"]').waitFor()
  assert.equal(await example.locator('#reviewTrail').isVisible(), true)
  assert.equal(await example.locator('#reviewDelta').textContent(), 'Δx 0.0 cm\nΔy 0.0 cm')
  const dots = await example.locator('#reviewTrail polyline').first().getAttribute('points')
  assert.equal(dots.split(' ').length, 41)
  await snap(example, 'review-mass-example')
  await example.close()
  console.log('Review · captured pose, 5 ms steps, pin, notes, resume, desktop to touch, old and invalid files')
}

try {
  await compareGame()
  await bedStudies()
  await blindApproach()
  await visibleApproach()
  await backwardTakeoffs()
  await timingMarker()
  await twistArms()
  await desktop()
  if (!process.argv.includes('--desktop')) await mobile()
  await offline()
  if (process.argv.includes('--play')) {
    await contactPreview()
    await tuneEntry()
    await playableShapes()
    await playableTwists(false)
    await playableTwists(true)
    console.log('Live flips · arrows alone, manual Set on keyboard and touch, two full twists, replay and key swaps')
    await reviewRun()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
