// Optional. Run after build:shapes with playwright-core and a Chromium browser.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir, readFile} from 'node:fs/promises'
import {gameServer} from '../../web/serve.mjs'
import {label, pairs, startingDraft} from './motion.js'
import {parseFile} from './drafts.js'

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
async function desktop() {
  const page = await open()
  const button = name => role(page, 'button', name)
  const field = name => role(page, 'spinbutton', name)
  const click = name => button(name).click()
  const set = async (name, n) => {
    await field(name).fill(String(n))
    await field(name).press('Enter')
  }
  const frame = () => field('Current frame').inputValue().then(Number)
  const length = () => field('Duration in frames').inputValue().then(Number)
  await page.goto(url)
  await page.locator('canvas[data-mode="3d"]').waitFor()
  assert.equal(await page.locator('nav .catalog button').count(), 12)
  assert.equal(await page.getByText(/puck/i).count(), 0)
  await snap(page, 'studio')
  for (const id of pairs) {
    await click(label(id))
    assert.equal(await button(label(id)).getAttribute('aria-current'), 'true')
    assert.equal(await length(), startingDraft(id).frames)
  }
  await click('Twist → Tuck')
  await page.setViewportSize({width: 1024, height: 768})
  const angleBox = await field('Twist angle in degrees').boundingBox()
  const resetBox = await button('Reset transition').boundingBox()
  assert.ok(angleBox.y + angleBox.height < resetBox.y, 'twist angle is visible without scrolling')
  await page.setViewportSize({width: 1440, height: 900})
  await snap(page, 'twist')
  await set('Twist angle in degrees', 270)
  await set('Duration in frames', 48)
  await role(page, 'radio', 'Backward').click()
  assert.equal(await length(), 30)
  assert.equal(await field('Twist angle in degrees').inputValue(), '180')
  await set('Duration in frames', 36)
  await click('Reverse transition')
  assert.equal(await button('Tuck → Twist').getAttribute('aria-current'), 'true')
  await click('Reverse transition')
  assert.equal(await length(), 36)
  await role(page, 'radio', 'Forward').click()
  assert.equal(await length(), 48)
  await page.reload()
  await page.locator('canvas[data-mode="3d"]').waitFor()
  assert.equal(await length(), 48)
  assert.equal(await field('Twist angle in degrees').inputValue(), '270')
  await click('Reset transition')
  assert.equal(await length(), 30)
  await click('Undo')
  assert.equal(await length(), 48)
  await click('Redo')
  assert.equal(await length(), 30)
  await drag(page, button('Start easing handle'), -39, -22)
  assert.equal(await role(page, 'combobox', 'Easing').inputValue(), 'Custom')
  await click('Undo')
  assert.equal(await role(page, 'combobox', 'Easing').inputValue(), 'Ease in-out')
  await drag(page, role(page, 'slider', 'Arms start'), 55, 0)
  assert.ok(+(await role(page, 'slider', 'Arms start').getAttribute('aria-valuenow')) > 10)
  await page.keyboard.press('Control+z')
  assert.equal(await role(page, 'slider', 'Arms start').getAttribute('aria-valuenow'), '0')
  await click('First frame')
  await click('Next frame')
  assert.equal(await frame(), 1)
  await page.keyboard.press('ArrowRight')
  assert.equal(await frame(), 2)
  await click('Previous frame')
  assert.equal(await frame(), 1)
  await click('Last frame')
  await click('Loop playback')
  await role(page, 'combobox', 'Playback speed').selectOption('1')
  await click('Play')
  await button('Pause').waitFor()
  await button('Play').waitFor()
  assert.equal(await frame(), 30)
  await click('Loop playback')
  await click('Play')
  await page.waitForFunction(() => +document.querySelector('[aria-label="Current frame"]').value > 0)
  await role(page, 'combobox', 'Easing').selectOption('Ease out')
  await set('Duration in frames', 45)
  await role(page, 'slider', 'Arms start').press('ArrowRight')
  await click('Reverse transition')
  assert.ok(await button('Pause').isVisible(), 'timing and pair changes keep the loop playing')
  await click('Pause')
  await click('Reverse transition')
  assert.equal(await length(), 45)
  await click('Reset transition')
  await click('Preview flip')
  await click('Preview flip')
  await click('Zoom in')
  assert.notEqual(await button('Reset zoom').innerText(), '100%')
  await click('Reset camera')
  assert.equal(await button('Reset zoom').innerText(), '100%')
  await click('Straight → Pike')
  await set('Current frame', 13)
  await click('Add key')
  const key = page.locator('.key[data-frame="13"]')
  await drag(page, key, 72, 0)
  assert.ok(await frame() > 13)
  await click('Undo')
  assert.ok(await key.isVisible())
  assert.equal(await frame(), 13)
  await click('Undo')
  assert.equal(await key.count(), 0)
  await role(page, 'slider', 'Timeline').click({position: {x: 415, y: 51}})
  assert.equal(await frame(), 13)
  await role(page, 'tab', 'Pose').click()
  const hip = await field('Hips bend in degrees').inputValue()
  await drag(page, button('Drag Hips'), 34, -21)
  assert.notEqual(await field('Hips bend in degrees').inputValue(), hip)
  assert.equal(await key.count(), 1)
  await click('Undo')
  assert.equal(await field('Hips bend in degrees').inputValue(), hip)
  await set('Hips bend in degrees', 90)
  await set('Shoulders bend in degrees', 74)
  await click('Unpin Hips bend')
  assert.equal(await field('Hips bend in degrees').inputValue(), hip)
  assert.equal(await field('Shoulders bend in degrees').inputValue(), '74')
  await click('Undo')
  await snap(page, 'pose')
  await click('Copy pose')
  await click('Pike → Tuck')
  await click('Paste pose')
  assert.equal(await field('Hips bend in degrees').inputValue(), '90')
  assert.equal(await field('Shoulders bend in degrees').inputValue(), '74')
  await click('Undo')
  await click('Straight → Pike')
  await click('Compare')
  await role(page, 'tab', 'Timing').click()
  await page.locator('.toast').waitFor({state: 'hidden'})
  await snap(page, 'comparison')
  const download = page.waitForEvent('download')
  await click('Export JSON')
  const file = await (await download).path()
  const draft = parseFile(await readFile(file, 'utf8'))
  assert.equal(draft.keys[13].hip, 90)
  await role(page, 'radio', 'Side').click()
  await click('Zoom in')
  await click('Copy link')
  const href = await page.evaluate(() => window.copied)
  assert.ok(href.startsWith(url + '?athlete=male#review='))
  await click('Reset transition')
  await page.goto(href)
  await page.locator('canvas[data-mode="3d"]').waitFor()
  assert.equal(await role(page, 'radio', 'Side').getAttribute('aria-checked'), 'true')
  assert.equal(await button('Reset zoom').innerText(), '118%')
  assert.equal(await button('Compare').getAttribute('aria-pressed'), 'true')
  assert.equal(await role(page, 'combobox', 'Playback speed').inputValue(), '1')
  assert.equal(await frame(), 13)
  assert.ok(await button('Remove key').isDisabled())
  await click('Dismiss')
  assert.equal(await key.count(), 0)
  await page.goto(href)
  await click('Use draft')
  assert.equal(await key.count(), 1)
  await click('Reset transition')
  await page.locator('input[type=file]').setInputFiles(file)
  await click('Use draft')
  assert.equal(await key.count(), 1)
  await page.locator('input[type=file]').setInputFiles({
    name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}')
  })
  await page.getByText(/No drafts changed/).waitFor()
  assert.equal(await key.count(), 1)
  await page.close()
  console.log('Desktop · all pairs, directions, persistence, playback, curves, joint drag, keys, compare and sharing')
}

async function narrow() {
  const page = await open(true)
  await page.goto(url + '?athlete=female')
  await page.locator('canvas[data-mode="3d"]').waitFor()
  await role(page, 'combobox', 'Transition').selectOption('twist-pike')
  await role(page, 'radio', 'Backward').tap()
  await role(page, 'button', 'Next frame').tap()
  await role(page, 'tab', 'Pose').tap()
  await snap(page, 'phone')
  const knee = role(page, 'spinbutton', 'Knees bend in degrees')
  await knee.scrollIntoViewIfNeeded()
  assert.ok((await page.locator('.scene').boundingBox()).y >= 0)
  await role(page, 'tab', 'Timing').tap()
  for (const width of [320, 375, 430, 660, 768, 921, 1024]) {
    await page.setViewportSize({width, height: 768})
    const overflow = await page.locator('header, .stage-heading, .transport, .stage-tools').evaluateAll(list =>
      list.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName))
    assert.deepEqual(overflow, [], 'Controls overflow at ' + width + 'px: ' + overflow)
  }
  await page.close()
  console.log('Narrow · touch editing, female model, mobile and tablet layouts')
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
  await page.goto(new URL('../../dist/shapes.html', import.meta.url).href + '#review=bad')
  await page.locator('canvas[data-mode="joints"]').waitFor()
  await page.getByText(/This link is invalid/).waitFor()
  await role(page, 'button', 'Pike → Tuck').click()
  await role(page, 'button', 'Add key').click()
  await page.getByText(/Storage unavailable/).waitFor()
  assert.equal(await page.locator('.key').count(), 3)

  // In the fallback view we can inspect the two halves of the canvas
  // directly. At frame 10 the short draft should already be in pike.
  // When the original finishes at 26 the two end poses should match.
  await role(page, 'button', 'Straight → Pike').click()
  const duration = role(page, 'spinbutton', 'Duration in frames')
  await duration.fill('10')
  await duration.press('Enter')
  await role(page, 'button', 'Compare').click()
  const difference = () => page.locator('canvas[data-mode="joints"]').evaluate(canvas => {
    const ctx = canvas.getContext('2d')
    const w = canvas.width / 2, h = canvas.height
    const left = ctx.getImageData(0, 0, w, h).data
    const right = ctx.getImageData(w, 0, w, h).data
    let pixels = 0
    for (let i = 3; i < left.length; i += 4) if (Math.abs(left[i] - right[i]) > 32) pixels++
    return pixels
  })
  await role(page, 'button', 'Last frame').click()
  assert.ok(await difference() > 1000, 'different durations must produce different poses at frame 10')
  await role(page, 'button', 'Loop playback').click()
  await role(page, 'button', 'Play').click()
  await role(page, 'button', 'Play').waitFor()
  assert.ok(await difference() < 100, 'the shorter draft holds while the original finishes')
  await page.close()
  console.log('Offline · joint preview, shared timing, invalid links and in-memory editing with storage blocked')
}

try {
  await desktop()
  await narrow()
  await offline()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
