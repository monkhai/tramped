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
  const sizes = mobile ? [[320,480], [320,568], [480,320], [568,320], [852,393], [768,1024], [1024,768], [393,852]]
    : [[viewport.width, viewport.height]]
  const page = await browser.newPage({viewport, hasTouch:mobile, isMobile:mobile})
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => { if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname]) })
  const tap = selector => mobile ? page.tap(selector) : page.click(selector)
  const decode = locator => locator.evaluateAll(images => Promise.all(images.map(img => img.decode())))
  const status = async (selector, text) => {
    await page.waitForFunction(([id, value]) => document.querySelector(id)?.textContent.trim() === value, [selector, text])
  }
  const checkControls = async (panel, width, height) => {
    const fits = await panel.evaluate(dialog => {
      if (dialog.scrollHeight > dialog.clientHeight || dialog.scrollWidth > dialog.clientWidth) return false
      return [...dialog.querySelectorAll('button, label')].every(control => {
        const {x, y, width, height, right, bottom} = control.getBoundingClientRect()
        const hit = document.elementFromPoint(x + width/2, y + height/2)
        return width >= 44 && height >= 44 && x >= 0 && y >= 0 && right <= innerWidth &&
          bottom <= innerHeight && hit?.closest('button, label') === control
      })
    })
    assert.ok(fits, 'Check ' + await panel.getAttribute('id') + ' controls at ' + width + '×' + height)
  }

  try {
    await page.goto(origin)
    await page.waitForSelector('.poster')
    assert.equal(await page.locator('canvas').count(), 0)
    const initialBytes = await page.evaluate(() => performance.getEntriesByType('resource').reduce((a, r) => a + r.decodedBodySize, 0))
    assert.ok(initialBytes < 900000, 'Home should not download a game bundle')
    await page.evaluate(() => Promise.all(Array.from(document.querySelectorAll('img[src]'), image => image.decode())))
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .some(r => r.name.endsWith('.jpg'))), false, 'Wait for Settings to load arena artwork')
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
    const preferences = page.getByRole('dialog', {name:'Settings'})
    const current = page.locator('#choose-arena')
    assert.ok(await preferences.getByRole('button', {name:'Back to games'}).isVisible())
    await decode(current.locator('img'))
    await snap(page, label + '-settings')
    // Include a phone with the browser toolbar visible and a home indicator.
    const insetSizes = [[360,631,34],[375,633,34],[360,640,34],[375,650,34],[375,667,34],[412,690,34],[393,712,34]]
    for (const [width, height, bottom] of mobile ? [...insetSizes, ...sizes] : sizes) {
      await page.setViewportSize({width, height})
      const fits = await preferences.evaluate((dialog, inset) => {
        document.documentElement.style.setProperty('--bottom', inset ? inset + 'px' : '')
        const title = dialog.querySelector('h1').getBoundingClientRect()
        const panel = dialog.querySelector('.preferences-panel').getBoundingClientRect()
        return (title.bottom <= panel.top || title.right <= panel.left) &&
          panel.bottom <= innerHeight - (inset || 0) + 0.5
      }, bottom)
      assert.ok(fits, 'Check Settings heading at ' + width + '×' + height)
      await checkControls(preferences, width, height)
      if (width === 568) await snap(page, 'landscape-settings')
    }
    assert.equal(await page.isChecked('#audio'), false)
    const miniPath = mobile ? '/dmt/touch.html' : '/dmt/'
    const preview = page.getByRole('dialog', {name:'Choose arena'})
    const venue = async name => assert.equal(await preview.locator('h2').textContent(), name)
    assert.equal(await page.getAttribute('.mini', 'href'), miniPath)
    const male = preferences.getByRole('radio', {name:'Male', exact:true})
    const female = preferences.getByRole('radio', {name:'Female'})
    assert.ok(await male.isChecked())
    if (mobile) await female.tap()
    else {
      await page.keyboard.press('Tab')
      assert.ok(await male.evaluate(el => el.matches(':focus-visible')))
      await page.keyboard.press('ArrowRight')
    }
    assert.ok(await female.isChecked())
    await decode(page.locator('.athlete, #choose-arena img'))
    assert.equal(await page.getAttribute('.trampoline .athlete', 'src'), '/assets/tuck-female.webp')
    assert.equal(await page.getAttribute('.mini .athlete', 'src'), '/assets/entry-female.webp')
    assert.equal(await current.locator('.preview-gymnast').getAttribute('src'), '/arenas/female-trampoline-landscape.png')
    await snap(page, label + '-female')
    if (mobile) await tap('#choose-arena')
    else {
      for (const selector of ['#audio', '#reduce', '#choose-arena']) {
        await page.keyboard.press('Tab')
        assert.ok(await page.locator(selector + ':focus-visible').count(), 'Expected focus on ' + selector)
      }
      await page.keyboard.press('Enter')
    }
    await venue('Training gym')
    await tap('[aria-label="Previous arena"]')
    await venue('Valladolid 2016')
    await tap('[data-sport=dmt]')
    assert.equal(await page.getAttribute('[data-sport=dmt]', 'aria-pressed'), 'true')
    assert.match(await preview.locator('.preview-gymnast').getAttribute('src'), /female-dmt-/)
    for (const [width, height] of sizes) {
      await page.setViewportSize({width, height})
      await checkControls(preview, width, height)
    }
    if (mobile) {
      await page.setViewportSize({width:852, height:393})
      await page.waitForFunction(() => document.querySelector('.arena-stage img').src.endsWith('dmt-landscape.jpg'))
      await venue('Valladolid 2016')
      await tap('.arena-back')
      await page.setViewportSize(viewport)
    } else {
      await page.keyboard.press('Escape')
      assert.ok(await page.locator('#choose-arena:focus').count())
    }
    assert.ok(await preferences.isVisible())
    assert.equal(await current.locator('strong').textContent(), 'Training gym')
    await tap('#choose-arena')
    await venue('Training gym')
    assert.equal(await page.getAttribute('[data-sport=trampoline]', 'aria-pressed'), 'true')
    if (mobile) {
      const touch = await page.context().newCDPSession(page)
      const swipe = (type, x) => touch.send('Input.dispatchTouchEvent', {
        type, touchPoints:x ? [{x, y:400}] : []
      })
      await swipe('touchStart', 300)
      await swipe('touchMove', 90)
      await swipe('touchEnd')
    } else await page.keyboard.press('ArrowRight')
    await venue('Pamplona 2025')
    await decode(preview.locator('.arena-stage img'))
    await snap(page, label + '-arena')
    await tap('.arena-use')
    const arenaSearch = '?arena=pamplona-2025&athlete=female'
    assert.equal(await current.locator('strong').textContent(), 'Pamplona 2025')
    assert.equal(new URL(page.url()).searchParams.get('arena'), 'pamplona-2025')
    await tap('#reduce')
    await tap('.done')
    assert.ok(await preferences.isHidden())
    await page.goto(origin + '/')
    await page.waitForSelector('.mini')
    assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false')
    assert.equal(await page.getAttribute('.mini', 'href'), miniPath + arenaSearch)
    assert.equal(await page.getAttribute('.trampoline', 'href'), '/trampoline.html' + arenaSearch)
    assert.equal(await page.isChecked('#reduce'), true)
    await tap('#settings')
    assert.ok(await female.isChecked())
    await decode(current.locator('img'))
    await snap(page, label + '-selected')
    await page.keyboard.press('Escape')
    assert.ok(await preferences.isHidden())
    if (!mobile) assert.ok(await page.locator('#settings:focus').count())
    await tap('#sound')
    if (mobile) await tap('.trampoline')
    else {
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('Enter')
    }
    await page.waitForURL(origin + '/trampoline.html' + arenaSearch)
    await page.waitForFunction(() => document.querySelector('#hint')?.textContent.includes('Hold'))
    assert.equal(await page.textContent('#controlName'), 'High bounce')
    assert.match(await page.locator('canvas').first().getAttribute('aria-label'), /^Female gymnast/)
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
    assert.equal(new URL(page.url()).searchParams.get('athlete'), 'female')
    await tap('.mini')
    await page.waitForSelector('body[data-view=ready]')
    assert.equal(new URL(page.url()).pathname, miniPath)
    assert.equal(new URL(page.url()).search, arenaSearch)
    await status('#action', 'Run')
    assert.match(await page.locator('canvas').first().getAttribute('aria-label'), /^Female gymnast/)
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
    await tap('#settings')
    await male.check()
    await tap('.done')
    await page.reload()
    assert.equal(await page.getAttribute('.mini', 'href'), miniPath + '?arena=pamplona-2025')
    assert.equal(await page.getAttribute('.trampoline .athlete', 'src'), '/assets/tuck.webp')
    assert.ok(await page.isChecked('#reduce'))
    if (!mobile) {
      await page.goto(origin + '/turntable.html?athlete=female&pose=standing&angle=60')
      await page.waitForSelector('#loading', {state:'hidden'})
      assert.equal(await page.getAttribute('#compare', 'aria-pressed'), 'false')
      await page.locator('#more').click()
      assert.equal(new URL(page.url()).searchParams.get('athlete'), 'female')
      assert.equal(new URL(await page.getAttribute('.brand', 'href')).searchParams.get('athlete'), 'female')
      await page.goto(origin + '/?utm_source=test')
      await page.waitForSelector('.poster')
      assert.equal(await page.getAttribute('.trampoline .athlete', 'src'), '/assets/tuck.webp',
        'A shared view must leave the saved preference intact')
      const suffix = '?start=1&feel=spring&bed=return&stats=max&demo=seat#demo'
      await page.goto(origin + '/' + suffix)
      await page.waitForURL(origin + '/trampoline.html' + suffix)
      await status('#mode', 'Seat drop')
    }
    console.log(label, '· Home, venue previews, preferences, High Bounce, Double Mini and return OK')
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
