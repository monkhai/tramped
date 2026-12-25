// Run against a fresh dist/ or set PREVIEW_URL to check a deployed build.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {gameServer} from '../serve.mjs'

const {chromium} = await import(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const capture = process.env.SITE_SCREENSHOTS
if (capture) await mkdir(capture, {recursive:true})
const browser = await chromium.launch({args:['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']})
const server = process.env.PREVIEW_URL ? null : gameServer({site:true})
const errors = []
const snap = (page, name) => capture && page.screenshot({path:capture + '/' + name + '.png'})
let origin

async function exercise(mobile) {
  const label = mobile ? 'phone' : 'desktop'
  const viewport = mobile ? {width:393, height:852} : {width:1440, height:900}
  const page = await browser.newPage({viewport, hasTouch:mobile, isMobile:mobile})
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => { if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname]) })
  const tap = selector => mobile ? page.tap(selector) : page.click(selector)
  const status = async (selector, text) => {
    await page.waitForFunction(([id, value]) => document.querySelector(id)?.textContent.trim() === value, [selector, text])
  }

  try {
    await page.goto(origin)
    await page.waitForSelector('.poster')
    assert.equal(await page.locator('canvas').count(), 0)
    const initialBytes = await page.evaluate(() => performance.getEntriesByType('resource').reduce((a, r) => a + r.decodedBodySize, 0))
    assert.ok(initialBytes < 900000, 'Home should not download a game bundle')
    await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())))
    await snap(page, label + '-home')
    if (mobile) {
      for (const [width, height] of [[320,568], [568,320], [852,393], [768,1024], [1024,768], [393,852]]) {
        await page.setViewportSize({width, height})
        const clear = await page.evaluate(() => [...document.querySelectorAll('.poster')].every(p => {
          const title = p.querySelector('.title').getBoundingClientRect()
          const play = p.querySelector('.go').getBoundingClientRect()
          const target = document.elementFromPoint(play.x + play.width/2, play.y + play.height/2)
          return title.right < play.left && play.width >= 44 && play.right <= innerWidth &&
            title.left >= 0 && play.bottom < innerHeight && target.closest('a') === p
        }))
        assert.ok(clear, 'Check poster at ' + width + '×' + height)
        if (width === 852) await snap(page, 'landscape-home')
      }
    }
    await tap('#sound')
    await tap('#settings')
    await snap(page, label + '-settings')
    assert.equal(await page.isChecked('#audio'), false)
    await tap('#reduce')
    await tap('input[value=' + (mobile ? 'keyboard' : 'touch') + ']')
    await tap('.done')
    await page.reload()
    assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false')
    assert.equal(await page.getAttribute('.mini', 'href'), mobile ? '/dmt/' : '/dmt/touch.html')
    assert.equal(await page.isChecked('#reduce'), true)
    await tap('#settings')
    await tap('input[value=auto]')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('dialog').isVisible(), false)
    await tap('#sound')
    if (mobile) await tap('.trampoline')
    else {
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('Enter')
    }
    await page.waitForURL('**/trampoline.html')
    await page.waitForSelector('#stage canvas[data-phase=ready]')
    assert.equal(await page.isVisible('#gameStatus'), false)
    const canvas = page.locator('#stage canvas')
    assert.equal(await canvas.getAttribute('data-feel'), 'spring')
    assert.equal(await page.locator('#controlName, .scoreboard, .flight, .telemetry').count(), 0)
    for (const id of ['timer', 'playback', 'charge', 'skillTally']) assert.equal(await page.isVisible('#' + id), false)
    const checkControls = async () => {
      assert.ok(await page.locator('nav > button, .pads button').evaluateAll(buttons => buttons.every(button => {
        const {left,right,top,bottom,height} = button.getBoundingClientRect()
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight && height >= 44 &&
          document.elementFromPoint((left + right)/2, (top + bottom)/2)?.closest('button') === button
      })), 'Game controls fit inside the viewport and can be pressed')
    }
    await checkControls()
    await snap(page, label + '-free-play')
    if (mobile) {
      for (const [width,height] of [[320,568], [568,320], [852,393], [393,852]]) {
        await page.setViewportSize({width,height})
        await checkControls()
        if (width === 852) await snap(page, 'landscape-free-play')
      }
    }
    await tap('#pause')
    assert.deepEqual(await page.locator('#menu .tabs button').allTextContents(), ['Free play', 'Keys'])
    assert.equal(await page.locator('#menu input').count(), 0)
    await tap('[data-page=keys]')
    await tap('[data-edit=KeyC]')
    await page.keyboard.press('KeyV')
    assert.match(await page.textContent('#remapMessage'), /Camera uses V/)
    await tap('#restoreKeys')
    await tap('[data-page=play]')
    await tap('[data-minutes="1"]')
    await tap('#new')
    await page.waitForSelector('#timer')
    await status('#clock', '1:00')
    let releaseJump
    if (mobile) {
      const protocol = await page.context().newCDPSession(page)
      const box = await page.locator('[data-key=Space]').boundingBox()
      await protocol.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{
        x:box.x + box.width/2, y:box.y + box.height/2
      }]})
      releaseJump = () => protocol.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
    } else {
      await page.keyboard.down('Space')
      releaseJump = () => page.keyboard.up('Space')
    }
    await page.keyboard.press('ArrowUp')
    await status('#skillTally li:first-child .skill-name', 'Half twist')
    assert.equal(await page.textContent('#skillTally li:first-child .skill-points'), '+50')
    await page.waitForSelector('#stage canvas[data-bounce="3"]')
    await releaseJump()
    assert.equal(await page.isVisible('#skillTally'), true, 'The tally survives the next plain bounce')
    assert.equal(await page.textContent('#skillTally li:first-child .skill-name'), 'Half twist')
    const tallyFits = async other => {
      const award = await page.locator('#skillTally').boundingBox()
      const stage = await page.locator('#stage').boundingBox()
      const pill = await page.locator(other).boundingBox()
      assert.ok(Math.abs(stage.x + stage.width - award.x - award.width) <= 15 && award.y - stage.y <= 15,
        'The skill tally sits in the top right')
      assert.ok(pill.x + pill.width < award.x, 'The skill tally leaves room for the other status')
    }
    await tallyFits('#timer')
    await page.keyboard.down('ArrowLeft')
    await page.waitForSelector('#charge')
    assert.match(await page.textContent('#chargeTitle'), /^(Charge \d+%|Full power)$/)
    assert.equal(await page.isVisible('#gameStatus'), false)
    assert.equal(await page.isVisible('#skillTally'), true)
    await page.keyboard.up('ArrowLeft')
    await tap('#reset')
    await page.waitForSelector('#charge', {state:'hidden'})
    assert.equal(await page.isVisible('#skillTally'), true, 'Recenter preserves the tally')
    const liveTally = await page.locator('#skillTally li').allTextContents()

    await tap('#pause')
    await tap('#showSeat')
    await status('#mode', 'Seat drop')
    await tap('#rate')
    await status('#rate', '0.5×')
    assert.equal(await page.getAttribute('#rate', 'aria-pressed'), 'true')
    await status('#skillTally li:first-child .skill-name', 'Feet to seat (pike)')
    assert.equal(await page.isVisible('#gameStatus'), false)
    if (mobile) await page.setViewportSize({width:320,height:568})
    await tallyFits('#playback')
    await snap(page, label + '-skill-tally')
    if (mobile) await page.setViewportSize(viewport)
    await page.locator('#demo').evaluate(button => {
      if (button.getAttribute('aria-label') === 'End demo') button.click()
    })
    await page.waitForSelector('#playback', {state:'hidden'})
    await page.waitForFunction(expected => {
      const tally = [...document.querySelectorAll('#skillTally li')]
      return tally.length === expected.length && tally.every((item, i) => item.textContent === expected[i])
    }, liveTally)
    await tap('#pause')
    await tap('#new')
    await page.waitForSelector('#skillTally', {state:'hidden'})
    await page.goto(origin + '/trampoline.html?controls=hold&feel=release&bed=unload&lift=previous')
    await page.waitForSelector('#stage canvas[data-phase=ready]')
    assert.equal(await canvas.getAttribute('data-feel'), 'spring')
    assert.equal(await canvas.getAttribute('data-controls'), 'release')
    assert.equal(await page.isVisible('#timer'), false)
    await tap('.games-link')
    await page.waitForSelector('.mini')
    assert.equal(new URL(page.url()).pathname, '/')
    await tap('.mini')
    await page.waitForSelector('body[data-view=ready]')
    assert.equal(new URL(page.url()).pathname, mobile ? '/dmt/touch.html' : '/dmt/')
    await status('#action', 'Run')
    await snap(page, label + '-double-mini')
    if (mobile) await tap('[data-key=Space]')
    else await page.keyboard.press('Space')
    await status('#action', 'Jump')
    if (mobile) {
      await page.setViewportSize({width:852, height:393})
      await snap(page, 'landscape-run')
    }
    await tap('.games-link')
    await page.waitForSelector('.trampoline')
    if (!mobile) {
      await page.goto(origin + '/?utm_source=test')
      await page.waitForSelector('.poster')
      const suffix = '?start=1&feel=spring&bed=return&stats=max&demo=seat#demo'
      await page.goto(origin + '/' + suffix)
      await page.waitForURL(origin + '/trampoline.html' + suffix)
      await status('#mode', 'Seat drop')
    }
    console.log(label, '· Home, preferences, High Bounce, Double Mini, return and navigation OK')
  } finally {
    await page.close()
  }
}

try {
  if (server) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  origin = process.env.PREVIEW_URL ? new URL(process.env.PREVIEW_URL).origin : 'http://127.0.0.1:' + server.address().port
  await exercise(true)
  await exercise(false)
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
  server?.close()
}
