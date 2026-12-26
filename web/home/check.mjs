// Run against a fresh dist/ or set PREVIEW_URL to check a deployed build.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {gameServer} from '../serve.mjs'

const {chromium} = await import(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const capture = process.env.SITE_SCREENSHOTS
if (capture) await mkdir(capture, {recursive:true})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']})
const server = process.env.PREVIEW_URL ? null : gameServer({site:true})
const errors = []
const snap = (page, name) => capture && page.screenshot({path:capture + '/' + name + '.png'})
let origin

async function exercise(mobile) {
  const label = mobile ? 'phone' : 'desktop'
  const viewport = mobile ? {width:393, height:852} : {width:1440, height:900}
  const sizes = mobile ? [[320,480], [320,568], [480,320], [568,320], [667,375], [852,393], [768,1024], [1024,768], [393,852]]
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
      // The card clips its background. Long names must still fit inside it.
      for (const caption of dialog.querySelectorAll('.arena-caption, .kit-choice span')) {
        const button = caption.closest('button').getBoundingClientRect()
        const text = caption.getBoundingClientRect()
        if (text.top < button.top || text.bottom > button.bottom ||
            text.left < button.left || text.right > button.right) return false
      }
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
      .some(r => new URL(r.name).pathname.startsWith('/arenas/'))), false, 'Wait for Settings to load arena artwork')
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
    const painted = async (id, sport) => {
      const view = page.viewportSize().width > page.viewportSize().height ? 'landscape' : 'portrait'
      await page.waitForFunction(path => {
        const stage = document.querySelector('.arena-stage')
        return stage.firstElementChild.dataset.src === path && stage.querySelectorAll('[data-src]').length === 3
      }, '/arenas/' + [id, sport, view].join('-') + '.webp')
      await preview.locator('.arena-athlete').evaluate(img => img.decode())
    }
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
    assert.equal(await page.getAttribute('.vault .athlete', 'src'), '/assets/vault-female.webp')
    assert.equal(await current.locator('.arena-athlete').getAttribute('src'), '/arenas/gym-trampoline-female.webp')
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
    await venue('St. Petersburg 2012')
    await tap('[data-sport=dmt]')
    assert.equal(await page.getAttribute('[data-sport=dmt]', 'aria-pressed'), 'true')
    assert.match(await preview.locator('.arena-athlete').getAttribute('src'), /gym-dmt-female/)
    for (const [width, height] of sizes) {
      await page.setViewportSize({width, height})
      await checkControls(preview, width, height)
    }
    if (mobile) {
      await page.setViewportSize({width:852, height:393})
      await painted('st-petersburg-2012', 'dmt')
      await venue('St. Petersburg 2012')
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
    await venue('Nanjing 2026')
    await painted('nanjing-2026', 'trampoline')
    await snap(page, label + '-arena')
    await tap('[data-sport=vault]')
    await painted('nanjing-2026', 'vault')
    assert.equal(await page.getAttribute('[data-sport=vault]', 'aria-pressed'), 'true')
    assert.match(await preview.locator('.arena-athlete').getAttribute('src'), /gym-dmt-female/)
    await snap(page, label + '-vault-arena')
    await tap('.arena-use')
    const venueSearch = '?arena=nanjing-2026&athlete=female'
    const selectionMatches = search => assert.deepEqual(
      Object.fromEntries(new URL(page.url()).searchParams), Object.fromEntries(new URLSearchParams(search)))
    assert.equal(await current.locator('strong').textContent(), 'Nanjing 2026')
    selectionMatches(venueSearch)
    const picker = page.locator('#wardrobe')
    const selection = page.locator('#choose-leotard strong')
    const leotard = async name => assert.equal(await picker.locator('.kit-caption strong').textContent(), name)
    await tap('#choose-leotard')
    await leotard('Tramped')
    await tap('[aria-label="Previous leotard"]')
    await leotard('St. Petersburg 2012')
    for (const [width, height] of sizes) {
      await page.setViewportSize({width, height})
      // Let layout and the ResizeObserver re-centre the selected swatch.
      await page.waitForFunction(() => {
        const dialog = document.querySelector('#wardrobe')
        const hero = dialog.querySelector('.kit-stage canvas').getBoundingClientRect()
        const active = dialog.querySelector('.kit-strip [aria-pressed=true]')
        return dialog.scrollWidth <= dialog.clientWidth && dialog.scrollHeight <= dialog.clientHeight &&
          hero.width > 60 && hero.height > 60 && [...dialog.querySelectorAll('.kit-toolbar button, .kit-stage button'),active]
            .every(control => {
              const {x,y,width,height} = control.getBoundingClientRect()
              return width >= 44 && height >= 44 && document.elementFromPoint(x+width/2,y+height/2)?.closest('button') === control
            })
      }, null, {timeout:3000})
      if (width === 852) await snap(page, 'landscape-leotards')
    }
    if (mobile) await tap('#wardrobe [aria-label=Back]')
    else await page.keyboard.press('Escape')
    assert.equal(await selection.textContent(), 'Tramped')
    selectionMatches(venueSearch)
    await tap('#choose-leotard')
    if (mobile) {
      const touch = await page.context().newCDPSession(page)
      const swipe = (type, x) => touch.send('Input.dispatchTouchEvent', {
        type, touchPoints:x ? [{x, y:320}] : []
      })
      await swipe('touchStart', 280)
      await swipe('touchMove', 90)
      await swipe('touchEnd')
      await leotard('Nanjing 2026')
      await tap('#wardrobe [aria-label="Sofia 2022, Dylan Schmidt"]')
    } else {
      for (let i=0; i<4; i++) await page.keyboard.press('ArrowRight')
    }
    await leotard('Sofia 2022')
    await snap(page, label + '-leotards')
    await tap('.kit-use')
    const arenaSearch = venueSearch + '&leotard=sofia-2022'
    assert.equal(await selection.textContent(), 'Sofia 2022')
    assert.equal(await current.locator('strong').textContent(), 'Nanjing 2026')
    selectionMatches(arenaSearch)
    await tap('#reduce')
    await tap('.done')
    assert.ok(await preferences.isHidden())
    await page.goto(origin + '/')
    await page.waitForSelector('.mini')
    assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false')
    assert.equal(await page.getAttribute('.mini', 'href'), miniPath + arenaSearch)
    assert.equal(await page.getAttribute('.vault', 'href'), '/vault/' + arenaSearch)
    assert.equal(await page.getAttribute('.trampoline', 'href'), '/trampoline.html' + arenaSearch)
    assert.equal(await page.isChecked('#reduce'), true)
    await tap('#settings')
    assert.ok(await female.isChecked())
    await decode(current.locator('img'))
    assert.equal(await selection.textContent(), 'Sofia 2022')
    assert.ok((await current.locator('.arena-athlete').getAttribute('src')).endsWith('sofia-2022-trampoline-female.webp'))
    await snap(page, label + '-selected')
    await tap('#choose-arena')
    await venue('Nanjing 2026')
    await tap('[data-sport=dmt]')
    await painted('nanjing-2026', 'dmt')
    const wearer = preview.locator('.arena-athlete')
    assert.ok((await wearer.getAttribute('src')).endsWith('sofia-2022-dmt-female.webp'))
    const neighbour = await preview.locator('.arena-stage > :nth-child(3)').elementHandle()
    await tap('[aria-label="Next arena"]')
    await venue('Pamplona 2025')
    assert.ok((await wearer.getAttribute('src')).endsWith('sofia-2022-dmt-female.webp'))
    await painted('pamplona-2025', 'dmt')
    assert.ok(await neighbour.evaluate(node => node === document.querySelector('.arena-stage > :first-child')))
    await snap(page, label + '-cross-preview')
    await tap('[data-sport=vault]')
    await painted('pamplona-2025', 'vault')
    assert.ok((await wearer.getAttribute('src')).endsWith('sofia-2022-dmt-female.webp'))
    await tap('.arena-back')
    assert.equal(await current.locator('strong').textContent(), 'Nanjing 2026')
    await page.waitForFunction(() => !document.querySelector('.arena-stage canvas, .arena-stage img[src]'))
    assert.equal(await neighbour.evaluate(node => node.width), 0)
    await neighbour.dispose()
    for (const [width, height] of sizes) {
      await page.setViewportSize({width, height})
      await checkControls(preferences, width, height)
      if (width === 480 || width === 320 && height === 480) await snap(page, 'compact-' + width)
    }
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
    await page.waitForSelector('#stage canvas[data-phase=ready]')
    assert.equal(await page.isVisible('#gameStatus'), false)
    const canvas = page.locator('#stage canvas')
    assert.equal(await canvas.getAttribute('data-feel'), 'spring')
    assert.match(await canvas.getAttribute('aria-label'), /^Female gymnast/)
    assert.equal(await page.locator('#controlName, .scoreboard, .flight, .telemetry').count(), 0)
    for (const id of ['loader', 'timer', 'playback', 'skillTally']) assert.equal(await page.isVisible('#' + id), false)
    assert.equal(await page.locator('#charge').count(), 0)
    const pad = key => `[data-key=${key}]`
    const color = selector => page.locator(selector).evaluate(button => getComputedStyle(button).backgroundColor)
    const idleColor = await color(pad('KeyS'))
    assert.equal(await color(pad('Space')), idleColor, 'Jump uses the standard idle style')
    const protocol = mobile ? await page.context().newCDPSession(page) : null
    const contacts = new Map()
    let nextContact = 0
    const holdPad = async key => {
      if (!protocol) {
        await page.keyboard.down(key)
        return () => page.keyboard.up(key)
      }
      const box = await page.locator(pad(key)).boundingBox()
      const point = {x:box.x + box.width/2, y:box.y + box.height/2, id:++nextContact}
      contacts.set(key, point)
      await protocol.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[...contacts.values()]})
      return () => {
        contacts.delete(key)
        return protocol.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[point]})
      }
    }
    const chargeOf = key => page.locator(pad(key)).evaluate(button => parseFloat(button.style.getPropertyValue('--charge')))
    for (const [key, other] of [['ArrowLeft','ArrowRight'], ['ArrowRight','ArrowLeft']]) {
      const release = await holdPad(key)
      await page.waitForFunction(selector => {
        const percent = parseFloat(document.querySelector(selector).style.getPropertyValue('--charge'))
        return percent > 0
      }, pad(key))
      assert.equal(await chargeOf(other), 0, 'Only the held direction fills')
      await page.waitForSelector(pad(key) + '.full-charge')
      assert.equal(await chargeOf(key), 100)
      await release()
      await page.waitForFunction(selector => document.querySelector(selector).style.getPropertyValue('--charge') === '0%', pad(key))
      assert.equal(await page.isVisible('#gameStatus'), false)
    }
    const checkGameControls = async () => {
      assert.ok(await page.locator('nav > button, .pads button').evaluateAll(buttons => buttons.every(button => {
        const {left,right,top,bottom,height} = button.getBoundingClientRect()
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight && height >= 44 &&
          document.elementFromPoint((left + right)/2, (top + bottom)/2)?.closest('button') === button
      })), 'Game controls fit inside the viewport and can be pressed')
    }
    await checkGameControls()
    await snap(page, label + '-free-play')
    if (mobile) {
      for (const [width,height] of [[320,568], [568,320], [852,393], [393,852]]) {
        await page.setViewportSize({width,height})
        await checkGameControls()
        if (width === 852) await snap(page, 'landscape-free-play')
      }
    }
    await tap('#pause')
    assert.equal(await page.isVisible('#pausedSkillTally'), false)
    assert.deepEqual(await page.locator('#menu .tabs button').allTextContents(), ['Free play', 'Keys'])
    assert.equal(await page.locator('#menu input').count(), 0)
    assert.doesNotMatch(await page.locator('#menu').innerText(), /Watch a run|Inspect the 3D athlete/)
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
    const waitForBounce = async (minimum, twist) => (await page.waitForFunction(({minimum, twist}) => {
      const {bounce, phase} = document.querySelector('#stage canvas').dataset
      if (phase !== 'air' || Number(bounce) < minimum) return false
      // Send the input in the frame we observed. A round trip to the
      // driver can carry us into the next bounce and double the twist.
      if (twist) {
        const key = {code:'ArrowUp', shiftKey:twist === 'quarter'}
        dispatchEvent(new KeyboardEvent('keydown', key))
        dispatchEvent(new KeyboardEvent('keyup', key))
      }
      return Number(bounce)
    }, {minimum, twist})).jsonValue()
    const landTwist = async (minimum, twist) => {
      const rows = page.locator('#skillTally li')
      const before = await rows.count()
      for (let attempt = 0; attempt < 5; attempt++) {
        const sent = await waitForBounce(minimum, twist)
        minimum = await waitForBounce(sent + 1)
        // A slow frame can miss a twist window. Try on the next takeoff.
        if (await rows.count() > before) return minimum
      }
      assert.fail('Expected a landed twist within five bounces')
    }
    const releaseJump = await holdPad('Space')
    await page.waitForSelector(pad('Space') + '.held')
    assert.equal(await color(pad('Space')), 'rgb(255, 197, 82)', 'Jump turns gold while held')
    const nextBounce = await landTwist(1, 'half')
    await status('#skillTally li:first-child .skill-name', 'Half twist')
    assert.equal(await page.textContent('#skillTally li:first-child .skill-difficulty'), '0.1')
    await landTwist(nextBounce + 1, 'quarter')
    await status('#skillTally li:last-child .skill-name', 'Quarter twist')
    await releaseJump()
    await page.waitForSelector(pad('Space') + '.held', {state:'detached'})
    assert.equal(await color(pad('Space')), idleColor)
    assert.deepEqual(await page.locator('#skillTally .skill-name').allTextContents(),
      ['Half twist', 'Quarter twist'], 'The tally survives the plain bounce between skills')
    assert.deepEqual(await page.locator('#skillTally .skill-number').allTextContents(), ['1', '2'])
    assert.deepEqual(await page.locator('#skillTally .skill-difficulty').allTextContents(), ['0.1', '0.0'])
    const tallyFits = async other => {
      const award = await page.locator('.stage-status > .skill-tally').boundingBox()
      const stage = await page.locator('#stage').boundingBox()
      const pill = await page.locator(other).boundingBox()
      assert.ok(Math.abs(stage.x + stage.width - award.x - award.width) <= 15 && award.y - stage.y <= 15,
        'The skill tally sits in the top right')
      assert.ok(pill.x + pill.width < award.x, 'The skill tally leaves room for the other status')
    }
    await tallyFits('#timer')
    await snap(page, label + '-live-tally')
    await tap('#pause')
    const liveTally = await page.locator('#skillTally li').allTextContents()
    assert.ok(await page.isVisible('#pausedSkillTally'))
    assert.deepEqual(await page.locator('#pausedSkillTally li').allTextContents(), liveTally)
    assert.equal(await page.isVisible('#help'), false)
    await tap('#play summary')
    assert.equal(await page.isVisible('#help'), true)
    await tap('#play summary')
    await snap(page, label + '-paused-tally')

    await tap('#resume')
    await tap('#demo')
    await status('#mode', 'Height run')
    await tap('#rate')
    await status('#rate', '0.5×')
    assert.equal(await page.getAttribute('#rate', 'aria-pressed'), 'true')
    await tap('#rate')
    await status('#skillTally li:first-child .skill-name', 'Full twist')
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
    await tap('#reset')
    await page.waitForSelector('#skillTally', {state:'hidden'})
    assert.equal(await page.locator('#skillTally li').count(), 0)
    assert.ok(await page.isVisible('#timer'))
    await tap('#pause')
    assert.match(await page.textContent('#sessionScore'), /^Difficulty 0\.1 · Best 0\.1$/)
    assert.deepEqual(await page.locator('#pausedSkillTally li').allTextContents(), liveTally,
      'The pause history survives a recenter')
    await tap('#new')
    await page.waitForSelector('#skillTally', {state:'hidden'})
    await tap('#pause')
    assert.equal(await page.isVisible('#pausedSkillTally'), false, 'A new session clears the pause history')
    await page.goto(origin + '/trampoline.html' + arenaSearch + '&controls=hold&feel=release&bed=unload&lift=previous')
    await page.waitForSelector('#stage canvas[data-phase=ready]')
    assert.equal(await canvas.getAttribute('data-feel'), 'spring')
    assert.equal(await canvas.getAttribute('data-controls'), 'release')
    assert.equal(await page.isVisible('#timer'), false)
    await tap('.games-link')
    await page.waitForSelector('.mini')
    assert.equal(new URL(page.url()).pathname, '/')
    assert.equal(new URL(page.url()).searchParams.get('athlete'), 'female')
    await tap('.mini')
    await page.waitForSelector('body[data-view=ready]')
    assert.equal(new URL(page.url()).pathname, miniPath)
    assert.equal(new URL(page.url()).search, arenaSearch)
    await status('#action', 'Run')
    assert.equal(await page.locator('.pads > button').count(), 7)
    assert.equal(await page.locator('#advice, #flip, #chargeValue').count(), 0)
    assert.equal(await color('#primary'), await color(pad('KeyS')))
    await checkGameControls()
    assert.match(await page.locator('canvas').first().getAttribute('aria-label'), /^Female gymnast/)
    await snap(page, label + '-double-mini')
    if (mobile) await tap('[data-key=Space]')
    else await page.keyboard.press('Space')
    await status('#action', 'Jump')
    assert.ok(await page.isVisible('#runup'))
    if (mobile) {
      await page.setViewportSize({width:852, height:393})
      await snap(page, 'landscape-run')
    }
    await tap('.games-link')
    await page.waitForSelector('.trampoline')
    const vaultStart = Date.now()
    await page.clock.install({time:new Date(vaultStart)})
    if (mobile) {
      await page.setViewportSize(viewport)
      await tap('.vault')
    } else {
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      assert.ok(await page.locator('.vault:focus').count())
      await page.keyboard.press('Enter')
    }
    await page.waitForSelector('body[data-view=ready]')
    assert.equal(new URL(page.url()).pathname, '/vault/')
    selectionMatches(arenaSearch)
    assert.match(await page.locator('canvas').first().getAttribute('aria-label'), /^Female gymnast/)
    assert.equal(await page.locator('#entry option').count(), 9)
    await snap(page, label + '-vault')
    await tap('#chooseArena')
    assert.equal(await page.getAttribute('#arenas [data-sport=vault]', 'aria-current'), 'page')
    assert.equal(new URL(await page.locator('#arenas [data-sport=dmt]').getAttribute('href')).pathname, miniPath)
    await tap('[aria-label="Close arenas"]')
    assert.equal(await page.isVisible('#entry'), false)
    await tap('#examples')
    assert.equal(await page.inputValue('#entry'), 'yurchenko')
    assert.equal(await page.inputValue('#flight'), 'double-pike')
    await page.selectOption('#entry', 'handspring')
    await page.selectOption('#flight', 'double-tuck')
    await tap('#watch')
    await page.waitForSelector('#seek')
    // Pause on the runway and move one physics sample at a time.
    await page.locator('#seek').evaluate(input => {
      input.value = 160
      input.dispatchEvent(new Event('input'))
    })
    await status('#play', 'Play')
    await tap('#next')
    await page.waitForFunction(() => document.querySelector('#seek').value === '161')
    await tap('#exit')
    await status('#action', 'Run')
    // Play an entirely different skill from the one we just watched.
    // Freeze between frames to make the two overlapping holds repeatable
    // on slow renderers. Only read the same timing hints the player sees.
    await page.clock.pauseAt(new Date(vaultStart + 120000))
    const advance = ms => page.clock.fastForward(ms)
    const press = async key => {
      const release = await holdPad(key)
      await release()
      await advance(40)
    }
    // A player coming from Double Mini can use the same control row
    // and the same Run, Jump, Lift rhythm. Only the highlighted pads
    // inform these inputs, with a small reaction delay at each cue.
    assert.deepEqual(await page.locator('.pads [data-key]').evaluateAll(keys => keys.map(k => k.dataset.key)),
      ['KeyA','KeyS','KeyD','KeyF','Space','ArrowLeft','ArrowUp','ArrowRight'])
    const waitForCue = async (key, cue, lead) => {
      for (let remaining = lead; remaining > 0; remaining -= 400) await advance(Math.min(400, remaining))
      for (let i = 0; i < 35; i++) {
        if (await page.isVisible(pad(key) + '.go')) {
          assert.match(await page.innerText('#cue'), cue)
          await advance(180)
          return
        }
        await advance(40)
      }
      assert.fail('Missed ' + key + ' cue, last hint was ' + await page.innerText('#cue'))
    }
    await press('Space')
    assert.equal(await page.innerText('#mount'), 'Handspring')
    assert.equal(await page.innerText('#action'), 'Jump')
    const release = await holdPad('ArrowLeft')
    await advance(200)
    assert.equal(await page.innerText('#mount'), 'Yurchenko')
    await waitForCue('Space', /Jump/, 3100)
    assert.equal(await chargeOf('ArrowLeft'), 100)
    await press('Space')
    assert.equal(await page.innerText('#action'), 'Lift')
    await waitForCue('ArrowLeft', /Release/, 720)
    await release()
    await advance(130)
    const open = await holdPad('KeyD')
    await waitForCue('Space', /Lift/, 40)
    await press('Space')
    assert.equal(await page.getAttribute(pad('KeyD'), 'aria-pressed'), 'true')
    await waitForCue('KeyD', /Release Pike/, 2120)
    await snap(page, label + '-vault-pike')
    await open()
    for (let i = 0; i < 10 && !await page.isVisible('#result'); i++) await advance(400)
    assert.ok(await page.isVisible('#outcome.win'))
    assert.equal(await page.innerText('#detail'), 'Yurchenko · Double back pike')
    await page.clock.resume()
    await tap('.games-link')
    await page.waitForSelector('.trampoline')
    selectionMatches(arenaSearch)
    await tap('#settings')
    await male.check()
    await decode(current.locator('img'))
    assert.equal(await selection.textContent(), 'Sofia 2022')
    assert.equal(await current.locator('.arena-athlete').getAttribute('src'), '/arenas/sofia-2022-trampoline-athlete.webp')
    await tap('.done')
    await page.reload()
    assert.equal(await page.getAttribute('.mini', 'href'), miniPath + '?arena=nanjing-2026&leotard=sofia-2022')
    assert.equal(await page.getAttribute('.trampoline .athlete', 'src'), '/assets/tuck.webp')
    assert.ok(await page.isChecked('#reduce'))
    if (!mobile) {
      await page.goto(origin + '/turntable.html?athlete=female&pose=standing&angle=60')
      await page.waitForSelector('#loading', {state:'hidden'})
      assert.equal(await page.getAttribute('#compare', 'aria-pressed'), 'false')
      assert.match(await page.getAttribute('#model', 'aria-label'), /^Female gymnast\. Standing at 60 degrees/)
      await page.getByRole('button', {name:'Pike', exact:true}).click()
      await page.locator('#more').click()
      await status('#angle', '061°')
      assert.match(await page.getAttribute('#model', 'aria-label'), /^Female gymnast\. Pike at 61 degrees/)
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
      await status('#skillTally li:first-child .skill-name', 'Feet to seat (pike)')
    }
    console.log(label, '· Home, venue previews, independent leotards, preferences, High Bounce, Double Mini, live Yurchenko double pike and return OK')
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
