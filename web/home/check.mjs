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
  const sizes = mobile ? [[320,568], [480,320], [568,320], [852,393], [768,1024], [1024,768], [393,852]]
    : [[viewport.width, viewport.height]]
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
      for (const [width, height] of sizes) {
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
    for (const [width, height] of sizes) {
      await page.setViewportSize({width, height})
      const fits = await page.locator('#preferences').evaluate(dialog =>
        dialog.scrollHeight <= dialog.clientHeight && dialog.scrollWidth <= dialog.clientWidth &&
        [...dialog.querySelectorAll('button, label')].every(control => {
          const {x, y, width, height} = control.getBoundingClientRect()
          const hit = document.elementFromPoint(x + width/2, y + height/2)
          return width >= 44 && height >= 44 && hit?.closest('button, label') === control
        }))
      assert.ok(fits, 'Settings should fit without scrolling at ' + width + '×' + height)
      if (width === 568) await snap(page, 'landscape-settings')
    }
    assert.equal(await page.isChecked('#audio'), false)
    assert.equal(await page.getByRole('radio', {name:'Auto'}).isChecked(), true)
    assert.match(await page.textContent('#controls-note'), mobile ? /Tap Run/ : /Space/)
    if (mobile) await tap('input[value=keyboard]')
    else {
      await page.keyboard.press('Tab')
      await page.keyboard.press('ArrowRight')
    }
    assert.match(await page.textContent('#controls-note'), mobile ? /Space/ : /Tap Run/)
    await tap('#reduce')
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
    await page.waitForFunction(() => document.querySelector('#hint')?.textContent.includes('Hold'))
    assert.equal(await page.textContent('#controlName'), 'High bounce')
    await snap(page, label + '-free-play')
    if (mobile) {
      const protocol = await page.context().newCDPSession(page)
      const box = await page.locator('[data-key=Space]').boundingBox()
      await protocol.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{
        x:box.x + box.width/2, y:box.y + box.height/2
      }]})
      await page.waitForFunction(() => Number(document.querySelector('#jumpNo').textContent) >= 2)
      await protocol.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
    } else {
      await page.keyboard.down('Space')
      await page.waitForFunction(() => Number(document.querySelector('#jumpNo').textContent) >= 2)
      await page.keyboard.up('Space')
    }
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
