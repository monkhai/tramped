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
  page.on('console', m => {
    if (m.type() === 'error' && m.text().includes('Shader Error')) errors.push(m.text())
  })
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
    assert.equal(await page.getAttribute('.diving', 'href'), '/diving/')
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
    assert.equal(await page.getAttribute('.diving .athlete', 'src'), '/assets/dive-female.webp')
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
    const holdPad = async (key, box) => {
      if (!protocol) {
        await page.keyboard.down(key)
        return () => page.keyboard.up(key)
      }
      box ??= await page.locator(pad(key)).boundingBox()
      await protocol.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{
        x:box.x + box.width/2, y:box.y + box.height/2
      }]})
      return () => protocol.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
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
    const waitForBounce = async (minimum, key) => (await page.waitForFunction(({minimum, key}) => {
      const {bounce, phase} = document.querySelector('#stage canvas').dataset
      if (phase === 'miss') throw new Error('Missed landing on bounce ' + bounce)
      if (phase !== 'air' || !(Number(bounce) >= minimum)) return false
      // A separate browser round trip can cost most of a flight in software.
      // Send the tap on the same frame that observes the new takeoff.
      if (key) {
        dispatchEvent(new KeyboardEvent('keydown', key))
        dispatchEvent(new KeyboardEvent('keyup', key))
      }
      return Number(bounce)
    }, {minimum, key})).jsonValue()
    const landTwist = async (shiftKey = false) => {
      const rows = page.locator('#skillTally li')
      const before = await rows.count()
      for (let attempt = 0; attempt < 5; attempt++) {
        // Skip any flight already in progress, including the plain bounce
        // between the two scored twists.
        const current = Number(await canvas.getAttribute('data-bounce'))
        const launch = await waitForBounce(current + 1, {code:'ArrowUp', shiftKey})
        await waitForBounce(launch + 1)
        // A slow frame can miss a twist window. Try on the next takeoff.
        if (await rows.count() > before) return
      }
      assert.fail('Expected a landed twist within five bounces')
    }
    const releaseJump = await holdPad('Space')
    await page.waitForSelector(pad('Space') + '.held')
    assert.equal(await color(pad('Space')), 'rgb(255, 197, 82)', 'Jump turns gold while held')
    await landTwist()
    await status('#skillTally li:first-child .skill-name', 'Half twist')
    assert.equal(await page.textContent('#skillTally li:first-child .skill-difficulty'), '0.1')
    await landTwist(true)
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
    // Diving uses the athlete and leotard, with its own pool in place of the arena.
    const pool = '/diving/?athlete=female&leotard=sofia-2022'
    assert.equal(await page.getAttribute('.diving', 'href'), pool)
    if (mobile) await tap('.diving .go')
    else {
      await page.locator('.mini').focus()
      await page.keyboard.press('ArrowRight')
      assert.ok(await page.locator('.diving:focus-visible').count())
      await page.keyboard.press('Enter')
    }
    await page.waitForURL(origin + pool)
    await page.waitForSelector('body[data-view=ready]')
    assert.match(await page.getAttribute('canvas', 'aria-label'), /^Female diver/)
    await status('#level', '10 m platform')
    await status('#paceValue','75%')
    await status('#lockValue','Lock')
    assert.equal(await page.locator('#tuning input').count(),1)
    assert.deepEqual(await page.locator('[data-height]').allTextContents(), ['1 m','3 m','5 m','7.5 m','10 m'])
    assert.deepEqual(await page.locator('.pads span').allTextContents(),
      ['Puck','Tuck','Pike','Layout','Lean','Back','Twist','Front'])
    await checkGameControls()
    if (mobile) {
      await snap(page, 'landscape-diving')
      for (const [width,height] of [[480,320],[320,480],[393,852]]) {
        await page.setViewportSize({width,height})
        await checkGameControls()
        await checkControls(page.locator('#starts'),width,height)
        await checkControls(page.locator('#tuning'),width,height)
      }
    }
    await snap(page, label + '-diving')
    if (!mobile) {
      // Begin a charge in the same task as Resume, before the dialog
      // dispatches its asynchronous close event.
      await tap('#help')
      await page.evaluate(() => {
        document.querySelector('#resume').click()
        document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'ArrowRight',bubbles:true}))
      })
      await status('#motion','Front · 100%')
      await page.evaluate(() =>
        document.body.dispatchEvent(new KeyboardEvent('keyup',{code:'ArrowRight',bubbles:true})))
    }
    // Try a low-clearance back flip. Confirm the platform offers a lift,
    // a clip ends the attempt and the same fall can be scrubbed in replay.
    await page.locator('#pace').fill('45')
    await page.locator('#pace').blur()
    await status('#paceValue','45%')
    // Locate the primary control before timing the presses. Waiting for
    // a stable tap target during a swing can cost several rendered frames.
    const button = await page.locator('#dive').boundingBox()
    const primary = () => mobile ? page.touchscreen.tap(button.x+button.width/2, button.y+button.height/2) :
      page.keyboard.press('Space')
    const releaseBack = await holdPad('ArrowLeft')
    await status('#motion','Back · 100%')
    await releaseBack()
    await primary()
    await page.waitForSelector('canvas[data-phase=lean]')
    await status('#dive span','Lock')
    await status('#reference','29°')
    await snap(page,label+'-diving-lean')
    // Aim at the platform edge on the return swing.
    await page.waitForFunction(() => parseInt(document.querySelector('#aimValue').textContent) <= 6)
    // All three must be present on the same frame. A platform push can
    // finish between sequential browser queries on a software renderer.
    await Promise.all([
      page.waitForFunction(() => document.querySelector('canvas').dataset.phase === 'push' &&
        document.querySelector('#dive span').textContent === 'Lift' &&
        document.querySelector('#timing').offsetWidth>0),
      primary()
    ])
    await page.locator('#pace').fill('80')
    await page.waitForSelector('body[data-view=result]')
    const locked = await page.textContent('#lockValue')
    assert.ok(parseInt(locked) <= 20, locked)
    await status('#verdict','Platform hit')
    await status('#score','0 / 10')
    await tap('#replay')
    await page.waitForSelector('body[data-view=replay]')
    await page.locator('#seek').fill('0')
    await page.waitForSelector('canvas[data-phase=lean]')
    await status('#lockValue','Lock')
    // Scrub to half a second before impact, whether the diver fell
    // into the water or settled entirely on the platform.
    await page.locator('#seek').fill(String(Number(await page.getAttribute('#seek','max'))-320))
    await page.waitForSelector('canvas[data-phase=fall]')
    await status('#lockValue',locked)
    await snap(page,label+'-diving-fall')
    await tap('#reset')
    await page.waitForSelector('body[data-view=ready]')
    await status('#lockValue','Lock')
    await status('#paceValue','80%')
    await page.locator('#pace').fill('75')
    const seekExample = fraction => page.locator('#seek').evaluate((slider,at) => {
      slider.value = Math.floor(slider.max * at)
      slider.dispatchEvent(new Event('input'))
    },fraction)
    // The lesson holds the third press to tuck on the player's chosen
    // height. Look at the release cue near the top of the platform dive.
    await tap('#help')
    await tap('#lesson')
    await status('#source','Forward 2½')
    for (const [at,label] of [[.02,'Hold Front'],[.12,'Release Front'],[.18,'Tap Lean'],[.26,'Tap Lock']]) {
      await seekExample(at)
      await status('#inputs',label)
    }
    await seekExample(.48)
    await status('#inputs','Hold Lift')
    await status('#cue','Release at centre')
    await status('#aimValue','2½ flips')
    await snap(page,label+'-diving-lesson')
    await seekExample(.52)
    await status('#inputs','Release Lift')
    await status('#cue','On time')
    await seekExample(1)
    await page.waitForFunction(() => document.querySelector('#motion').textContent.startsWith('Rip entry'))
    await tap('#exit')
    await tap('[data-height="5"]')
    await status('#level', '5 m platform')
    await tap('#watch')
    await page.waitForSelector('body[data-view=replay]')
    await status('#source', 'Example')
    // An early twist clears the opening cue without flashing Lift again.
    await seekExample(.49)
    await status('#aimValue','1½ flips')
    await seekExample(.51)
    await page.waitForSelector('#timing',{state:'hidden'})
    await seekExample(1)
    await page.waitForFunction(() => document.querySelector('#motion').textContent.startsWith('Rip entry'))
    await tap('#exit')
    await tap('[data-height="3"]')
    await status('#level', '3 m springboard')
    await status('#dive span','Walk')
    await status('#startLabel','Walk')
    await status('#lockValue','Plant')
    assert.equal(new URL(page.url()).searchParams.get('height'), '3')
    await tap('#camera')
    assert.match(await page.getAttribute('#camera', 'aria-label'), /Side/)
    // Walk immediately. Skipping Plant carries the sweep to its far end
    // without stopping the approach or spending the lift.
    await Promise.all([
      page.waitForFunction(() => document.querySelector('canvas').dataset.phase === 'walk' &&
        document.querySelector('#dive span').textContent === 'Plant' &&
        document.querySelector('#reference').textContent === '23°'),
      primary()
    ])
    await status('#dive span','Lift')
    await status('#lockValue','45°')
    await page.waitForSelector('body[data-view=result]')
    await status('#verdict', 'Feet first')
    await status('#skill', 'Jump · Straight')
    assert.match(await page.textContent('#hint'),/Plant on step 3/)
    await status('#liftResult', 'Standard lift')
    // Watching a clean attempt from the same board preserves the miss.
    await tap('#learn')
    await status('#source','Forward 2½')
    await status('#level','3 m springboard')
    await seekExample(.15)
    await status('#inputs','Tap Walk')
    await seekExample(.33)
    await status('#inputs','Tap Plant')
    await status('#cue','Good plant')
    await status('#lockValue','23°')
    await snap(page,label+'-diving-plant')
    await seekExample(1)
    await page.waitForFunction(() => document.querySelector('#motion').textContent.startsWith('Rip entry'))
    await tap('#exit')
    await page.waitForSelector('body[data-view=result]')
    await status('#verdict','Feet first')
    await tap('#replay')
    await status('#source', 'Your dive')
    await tap('#play')
    await page.waitForSelector('#play[aria-label="Play replay"]')
    const before = await page.locator('#seek').evaluate(slider => slider.valueAsNumber)
    await tap('#next')
    await page.waitForFunction(frame => document.querySelector('#seek').valueAsNumber === frame+1, before)
    await tap('#speed')
    await status('#speed', '0.5×')
    await tap('#exit')
    await page.waitForSelector('body[data-view=result]')
    await status('#dive span', 'Ready')
    await primary()
    await page.waitForSelector('body[data-view=ready]')
    await page.waitForTimeout(900)
    assert.equal(await page.getAttribute('canvas','data-phase'), 'ready')
    assert.match(await page.getAttribute('#camera','aria-label'), /Side/)
    await status('#level', '3 m springboard')
    await status('#dive span','Walk')
    // Leave time for separate charge, release and hold inputs even when
    // rendering all three actions in software on a busy runner.
    await page.locator('#pace').fill('30')
    await page.locator('#pace').blur()
    const frontButton = mobile && await page.locator(pad('ArrowRight')).boundingBox()
    const back = await holdPad('ArrowLeft')
    await status('#motion','Back · 100%')
    await back()
    await primary()
    await page.waitForSelector('body[data-view=live]')
    await status('#dive span','Plant')
    await page.waitForFunction(() => parseInt(document.querySelector('#aimValue').textContent) >= 20)
    await primary()
    // The remaining steps and hurdle continue on the same clock. Plant
    // leaves both directions available until the feet leave the board.
    await page.waitForFunction(() => document.querySelector('#dive span').textContent === 'Lift' &&
      document.querySelectorAll('[data-flip]:enabled').length === 2)
    assert.ok(parseInt(await page.textContent('#lockValue')) < 45)
    const front = await holdPad('ArrowRight',frontButton)
    await status('#motion','Front · 100%')
    await front()
    // Hold the third press through takeoff. It is a tuck even when
    // pressed early. Timing the lift only changes the height.
    const openBody = await holdPad('Space',button)
    await page.waitForFunction(() =>
      document.querySelector('canvas').dataset.phase === 'air' &&
      document.querySelector('#dive').classList.contains('held') &&
      ['Hold','Open'].includes(document.querySelector('#dive span').textContent))
    assert.ok(await page.isDisabled(pad('ArrowLeft')))
    assert.ok(await page.isDisabled(pad('ArrowRight')))
    assert.ok(await page.isEnabled(pad('KeyS')))
    await openBody()
    await page.waitForSelector('#dive:not(.held)')
    await tap('#reset')
    await page.waitForSelector('body[data-view=ready]')
    await status('#level', '3 m springboard')
    await page.locator('#pace').fill('75')
    await tap('#watch')
    await page.waitForSelector('body[data-view=replay]')
    await seekExample(.51)
    await status('#cue','Perfect lift · +0.76 m')
    await page.waitForSelector('#timing.perfect')
    if (mobile) {
      for (const [width,height] of [[320,480],[480,320],[393,852]]) {
        await page.setViewportSize({width,height})
        await checkControls(page.locator('#transport'),width,height)
        const meter = await page.locator('#timing').boundingBox()
        assert.ok(meter.x >= 0 && meter.x+meter.width <= width)
      }
    }
    // The example holds through 2½ and 3½. The same projected opening
    // can be inspected or hidden without moving the replay cursor.
    await seekExample(.62)
    await status('#cue','Opening')
    await status('#aimValue','3½ flips')
    await status('#rightMark','Next 4½')
    await snap(page,label+'-diving-opening')
    for (const visible of [false,true]) {
      await tap('#help')
      await tap('#windows')
      await tap('#resume')
      await page.waitForSelector('#timing',{state:visible?'visible':'hidden'})
    }
    await seekExample(.77)
    await status('#cue','On time')
    await status('#aimValue','4½ flips')
    await tap('#exit')
    await page.waitForSelector('body[data-view=ready]')
    await tap('.games-link')
    await page.waitForSelector('.trampoline')
    if (mobile) await page.setViewportSize({width:852, height:393})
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
    console.log(label, '· Home, venue previews, independent leotards, preferences, High Bounce, Double Mini, Diving and return OK')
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
