// Run against a fresh dist/ or set PREVIEW_URL to check a deployed build.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,readFile} from 'node:fs/promises'
import {gameServer} from '../serve.mjs'

const {chromium} = await import(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const capture = process.env.SITE_SCREENSHOTS
if (capture) await mkdir(capture, {recursive:true})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']})
const server = process.env.PREVIEW_URL ? null : gameServer({site:true})
const errors = []
function assetPath(path) {
  const url = new URL(path, origin)
  assert.match(url.search, /^\?v=[a-f0-9]{16}$/)
  return url.pathname
}
const snap = (page, name) => capture && page.screenshot({path:capture + '/' + name + '.png'})
let origin

async function checkHiddenLeaderboard() {
  const page = await browser.newPage({viewport:{width:1440,height:900}})
  if (!server) await page.route('**/api/features', route => route.fulfill({json:{leaderboard:false}}))
  const connections = []
  page.on('websocket', socket => connections.push(socket.url()))
  try {
    await page.goto(origin+'/?board=trampoline')
    await page.waitForFunction(async () => await window.trampedLeaderboardAvailable === false)
    assert.equal(await page.getByRole('button',{name:'Leaderboard'}).count(),0)
    assert.equal(await page.locator('#leaderboard').count(),0)
    assert.ok(await page.getByRole('link',{name:'Play Trampoline'}).isVisible())
    assert.ok(await page.getByRole('link',{name:'Play Double Mini'}).isVisible())
    assert.equal(new URL(page.url()).search,'')
    await page.locator('.poster .athlete').evaluateAll(images => Promise.all(images.map(img => img.decode())))
    await snap(page,'leaderboard-off-home')
    for (const path of ['/trampoline.html','/dmt/']) {
      await page.goto(origin+path+'?ranked=1')
      await page.waitForURL(origin+path)
      await page.waitForFunction(async () => await window.trampedLeaderboardAvailable === false)
      assert.equal(await page.locator('.ranked-slot, .ranked-connecting').count(),0)
      assert.ok(await page.getByRole('link',{name:'Back to games'}).isVisible())
      if (path==='/trampoline.html') {
        await page.waitForSelector('#stage canvas[data-phase=ready]')
        await snap(page,'leaderboard-off-trampoline')
      }
    }
    assert.deepEqual(connections,[])
    console.log('Leaderboard hidden on Home and both ranked links open Free Play')
  } finally {
    await page.close()
  }
}

async function checkLeaderboard(mobile) {
  const label = mobile ? 'phone' : 'desktop'
  const viewport = mobile ? {width:393, height:852} : {width:1440, height:900}
  const page = await browser.newPage({viewport, hasTouch:mobile, isMobile:mobile, locale:'en-US'})
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push([response.status(), new URL(response.url()).pathname])
  })
  const dialog = page.getByRole('dialog', {name:'Leaderboard'})
  const trigger = page.getByRole('button', {name:'Leaderboard', exact:true})
  const press = control => mobile ? control.tap() : control.click()
  const checkArtwork = () => dialog.locator('.leaderboard-event img').evaluateAll(images =>
    Promise.all(images.map(img => img.decode())))
  const button = name => dialog.getByRole('button', {name, exact:true})
  const waitForBoard = name => page.waitForFunction(name =>
    [...document.querySelectorAll('#leaderboard [data-board][aria-pressed=true]')].some(
      control => control.textContent === name
    ), name)
  const selectBoard = async name => {
    await press(button(name))
    await waitForBoard(name)
  }
  const captureStage = name => snap(page, label + '-ranked-' + name)
  // Keep layout checks deterministic even when the deployed board is empty.
  // check:ranked uses a fresh Postgres schema, real WebSockets and guest posting.
  const reads = []
  await page.route('**/api/features', route => route.fulfill({json:{leaderboard:true}}))
  await page.route('**/api/leaderboard?event=*', route => {
    const event = new URL(route.request().url()).searchParams.get('event')
    reads.push(event)
    const names = event==='dmt' ? ['StickShift','RunwayRae'] : ['Skybound','HalfOut','PikePilot','BedScout','AirMilo']
    const entries = names.map((nickname,i) => ({rank:i+1,nickname,points:(event==='dmt'?1350:3740)-100*i}))
    entries[0].skills = Array.from({length:event==='dmt'?2:10},(_,i)=>({
      label:i ? 'Double back half out pike' : 'Triff half out tuck',difficulty:i>1?0:260,repeat:i>1
    }))
    return route.fulfill({json:{event,entries,enabled:true}})
  })
  try {
    await page.goto(origin)
    await trigger.waitFor({state:'visible'})
    assert.ok(await dialog.isHidden())
    await page.locator('.poster .athlete').evaluateAll(images => Promise.all(images.map(img => img.decode())))
    await captureStage('web-home')
    await press(trigger)
    await checkArtwork()
    await dialog.getByText('Skybound').waitFor()
    assert.equal(reads.filter(event=>event==='trampoline').length,1,'hover and open share a single read')
    await page.waitForTimeout(320)
    await captureStage('web-board')
    const routine = button('Routine by Skybound, rank 1')
    const details = dialog.locator('.board-detail')
    await press(routine)
    assert.equal(await details.locator('li').count(),10)
    assert.equal(reads.length,1,'expansion uses the landing data on the board')
    assert.equal(await button('Routine by HalfOut, rank 2').count(),0,'old scores have no invented skills')
    if (mobile) {
      for (const [width, height] of [[320, 480], [568, 320], [393, 852]]) {
        await page.setViewportSize({width, height})
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
        assert.ok(await button('Back to games').isVisible())
      }
    }
    await press(routine)
    await details.waitFor({state:'detached'})
    assert.equal(await dialog.getByRole('cell',{name:'36.40'}).count(),1)
    assert.doesNotMatch(await dialog.innerText(),/Sign in|Your best|View private score/i)
    assert.ok(await button('Start routine').isEnabled())
    await selectBoard('Double Mini')
    await dialog.getByText('StickShift').waitFor()
    await checkArtwork()
    await page.waitForTimeout(350)
    await captureStage('dmt-board')
    await press(button('Pass by StickShift, rank 1'))
    assert.deepEqual(await details.locator('li span:first-child').allTextContents(),['Mount','Dismount'])
    assert.equal(reads.filter(event=>event==='dmt').length,1)
    assert.equal(await dialog.getByRole('cell',{name:'12.50'}).count(),1)
    assert.ok(await button('Start pass').isEnabled())
    await press(button('Back to games'))
    await dialog.waitFor({state:'hidden'})
    await page.waitForFunction(() => document.activeElement?.id === 'open-leaderboard')
    await press(trigger)
    await selectBoard('Trampoline')
    await dialog.getByText('Skybound').waitFor()

    if (!mobile) {
      const switched = await dialog.evaluate(el => {
        const first = el.querySelector('[data-board=trampoline]')
        const second = el.querySelector('[data-board=dmt]')
        second.click()
        first.click()
        second.click()
        return {
          board:el.dataset.board,
          animating:el.querySelector('.leaderboard-content').getAnimations().length > 0
        }
      })
      assert.deepEqual(switched, {board:'trampoline', animating:true})
      await waitForBoard('Double Mini')
      await dialog.getByText('StickShift', {exact:true}).waitFor()
      await page.emulateMedia({reducedMotion:'reduce'})
      const reduced = await dialog.evaluate(el => {
        el.querySelector('[data-board=trampoline]').click()
        return {board:el.dataset.board, animations:el.querySelector('.leaderboard-content').getAnimations().length}
      })
      assert.deepEqual(reduced, {board:'trampoline', animations:0})
    }

    await dialog.getByText('Skybound').waitFor()
    await page.route('**/trampoline.html?ranked=1', route => route.fulfill({body:'Trampoline'}))
    await press(button('Start routine'))
    await page.waitForURL('**/trampoline.html?ranked=1')
    // Follow the same deep link the scorecard uses. The game posters
    // must stay out of view until the player explicitly returns Home.
    await page.goto(origin+'/?board=dmt')
    await dialog.getByText('StickShift',{exact:true}).waitFor()
    assert.ok(await page.locator('main').isHidden())
    await press(button('Back to games'))
    await dialog.waitFor({state:'hidden'})
    assert.ok(await page.locator('main').isVisible())
    assert.ok(await trigger.isVisible())
    console.log(label, '· Leaderboards, event motion and link into the gym OK')
  } finally {
    await page.close()
  }
}

async function exercise(mobile) {
  const label = mobile ? 'phone' : 'desktop'
  const viewport = mobile ? {width:393, height:852} : {width:1440, height:900}
  const sizes = mobile ? [[320,480], [320,568], [480,320], [568,320], [667,375], [852,393], [768,1024], [1024,768], [393,852]]
    : [[viewport.width, viewport.height]]
  const page = await browser.newPage({viewport, hasTouch:mobile, isMobile:mobile})
  await page.route('**/api/features', route => route.fulfill({json:{leaderboard:true}}))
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
    const posters = await page.evaluate(() => performance.getEntriesByType('resource')
      .map(r => new URL(r.name).pathname).filter(path => path.endsWith('.webp')).sort())
    assert.deepEqual(posters, ['/assets/entry.webp','/assets/tuck.webp'])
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
    const miniPath = '/dmt/'
    const preview = page.getByRole('dialog', {name:'Choose arena'})
    const venue = async name => assert.equal(await preview.locator('h2').textContent(), name)
    const painted = async (id, sport) => {
      const view = page.viewportSize().width > page.viewportSize().height ? 'landscape' : 'portrait'
      await page.waitForFunction(path => {
        const stage = document.querySelector('.arena-stage')
        return stage.firstElementChild.dataset.src?.split('?')[0] === path && stage.querySelectorAll('[data-src]').length === 3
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
    assert.equal(assetPath(await page.getAttribute('.trampoline .athlete', 'src')), '/assets/tuck-female.webp')
    assert.equal(assetPath(await page.getAttribute('.mini .athlete', 'src')), '/assets/entry-female.webp')
    assert.equal(assetPath(await current.locator('.arena-athlete').getAttribute('src')), '/arenas/gym-trampoline-female.webp')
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
      await tap('#wardrobe [aria-label="Sofia 2022, Hikaru Mori · JPN"]')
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
    assert.ok(assetPath(await current.locator('.arena-athlete').getAttribute('src')).endsWith('sofia-2022-trampoline-female.webp'))
    await snap(page, label + '-selected')
    await tap('#choose-arena')
    await venue('Nanjing 2026')
    await tap('[data-sport=dmt]')
    await painted('nanjing-2026', 'dmt')
    const wearer = preview.locator('.arena-athlete')
    assert.ok(assetPath(await wearer.getAttribute('src')).endsWith('sofia-2022-dmt-female.webp'))
    const neighbour = await preview.locator('.arena-stage > :nth-child(3)').elementHandle()
    await tap('[aria-label="Next arena"]')
    await venue('Pamplona 2025')
    assert.ok(assetPath(await wearer.getAttribute('src')).endsWith('sofia-2022-dmt-female.webp'))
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
    // The same check runs against production and preview deployments.
    const stats = page.locator('.preview-stats')
    const hasStats = await stats.isVisible()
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
    const holdPad = async key => {
      if (!protocol) {
        await page.keyboard.down(key)
        return () => page.keyboard.up(key)
      }
      const box = await page.locator(pad(key)).boundingBox()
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
    const checkStartClear = async selector => {
      const start = await page.locator('.ranked-start').boundingBox()
      const control = await page.locator(selector).boundingBox()
      assert.ok(start && control && (start.x + start.width <= control.x || control.x + control.width <= start.x ||
        start.y + start.height <= control.y || control.y + control.height <= start.y),
        'Ranked start must leave ' + selector + ' unobstructed')
    }
    const checkGameControls = async () => {
      assert.ok(await page.locator('.ranked-end').isHidden())
      assert.ok(await page.locator('nav > button:not([hidden]), .camera-zoom button, .pads button:not([hidden])').evaluateAll(buttons => buttons.every(button => {
        const {left,right,top,bottom,height} = button.getBoundingClientRect()
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight && height >= 44 &&
          document.elementFromPoint((left + right)/2, (top + bottom)/2)?.closest('button') === button
      })), 'Game controls fit inside the viewport and can be pressed')
    }
    assert.equal(await page.locator('.pads > button:visible').count(), 7)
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
    assert.equal(await page.isVisible('#savePaused'), false)
    assert.deepEqual(await page.locator('#menu .tabs button').allTextContents(), ['Free play', 'Keys'])
    assert.deepEqual(await page.locator('#menu input').evaluateAll(items => items.map(item => item.id)), ['reduceGPU'])
    assert.equal(await page.isChecked('#reduceGPU'), false)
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
    const waitForBounce = async minimum => (await page.waitForFunction(minimum => {
      const {bounce, phase} = document.querySelector('#stage canvas').dataset
      return phase === 'air' && Number(bounce) >= minimum && Number(bounce)
    }, minimum)).jsonValue()
    const landTwist = async (minimum, shiftKey = false) => {
      const rows = page.locator('#skillTally li')
      const before = await rows.count()
      let bounce = await waitForBounce(minimum)
      for (let attempt = 0; attempt < 5; attempt++) {
        await page.evaluate(shiftKey => {
          dispatchEvent(new KeyboardEvent('keydown', {code:'ArrowUp', shiftKey}))
          dispatchEvent(new KeyboardEvent('keyup', {code:'ArrowUp', shiftKey}))
        }, shiftKey)
        bounce = await waitForBounce(bounce + 1)
        // A slow frame can miss a twist window. Try on the next takeoff.
        if (await rows.count() > before) return bounce
      }
      assert.fail('Expected a landed twist within five bounces')
    }
    const releaseJump = await holdPad('Space')
    await page.waitForSelector(pad('Space') + '.held')
    assert.equal(await color(pad('Space')), 'rgb(255, 197, 82)', 'Jump turns gold while held')
    const nextBounce = await landTwist(1)
    await status('#skillTally li:first-child .skill-name', 'Half twist')
    assert.equal(await page.textContent('#skillTally li:first-child .skill-difficulty'), '0.1')
    await landTwist(nextBounce + 1, true)
    await status('#skillTally li:last-child .skill-name', 'Half twist')
    await releaseJump()
    await page.waitForSelector(pad('Space') + '.held', {state:'detached'})
    assert.equal(await color(pad('Space')), idleColor)
    assert.deepEqual(await page.locator('#skillTally .skill-name').allTextContents(),
      ['Half twist', 'Half twist'], 'Shift still taps a half twist after the intervening plain bounce')
    assert.deepEqual(await page.locator('#skillTally .skill-number').allTextContents(), ['1', '2'])
    assert.deepEqual(await page.locator('#skillTally .skill-difficulty').allTextContents(), ['0.1', '0.1'])
    const tallyFits = async other => {
      const award = await page.locator('.stage-status > .skill-tally').boundingBox()
      const stage = await page.locator('#stage').boundingBox()
      const pill = await page.locator(other).boundingBox()
      assert.ok(Math.abs(stage.x + stage.width - award.x - award.width) <= 15 && award.y - stage.y <= 15,
        'The skill tally sits in the top right')
      assert.ok(pill.x + pill.width < award.x, 'The skill tally leaves room for the other status')
    }
    await tallyFits('#timer')
    if (hasStats) {
      const [fps, cpu, gpu] = await stats.locator('b').allTextContents()
      assert.ok(Number(fps) > 0)
      assert.match(cpu, /^<?\d+\.\d ms$/)
      assert.match(gpu, /^(—|<?\d+\.\d ms)$/)
      const box = await stats.boundingBox()
      const stage = await page.locator('#stage').boundingBox()
      assert.ok(box.x < stage.x + 30 && box.y + box.height <= stage.y + stage.height)
      assert.equal(await stats.evaluate(el => getComputedStyle(el).pointerEvents), 'none')
    }
    await snap(page, label + '-live-tally')
    await tap('#pause')
    const liveTally = await page.locator('#skillTally li').allTextContents()
    assert.ok(await page.isVisible('#pausedSkillTally'))
    assert.deepEqual(await page.locator('#pausedSkillTally li').allTextContents(), liveTally)
    const [download]=await Promise.all([page.waitForEvent('download'),tap('#savePaused')])
    assert.match(download.suggestedFilename(),/^trampoline-.*\.jsonl$/)
    const rows=(await readFile(await download.path(),'utf8')).trim().split('\n').map(JSON.parse)
    assert.equal(rows[0].format,'tramped.trampoline')
    assert.equal(rows.at(-1).type,'paused')
    const twistInputs=rows.filter(r=>r.type==='input'&&r.key==='ArrowUp'&&r.down)
    assert.ok(twistInputs.length>=2&&twistInputs.every(r=>r.twist===.5))
    const twists=rows.filter(r=>r.type==='contact'&&r.landing?.twist).map(r=>r.landing.twist)
    assert.deepEqual(twists,[.5,.5])
    assert.ok(await page.isVisible('#menu'),'Saving keeps the run paused')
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
    assert.equal(await page.textContent('#sessionScore'), 'Difficulty 0.2 · Best 0.2')
    assert.deepEqual(await page.locator('#pausedSkillTally li').allTextContents(), liveTally,
      'The pause history survives a recenter')
    await tap('#new')
    await page.waitForSelector('#skillTally', {state:'hidden'})
    await tap('#pause')
    assert.equal(await page.isVisible('#pausedSkillTally'), false, 'A new session clears the pause history')
    await tap('#reduceGPU')
    assert.ok(await page.isChecked('#reduceGPU'))
    await page.goto(origin + '/trampoline.html' + arenaSearch + '&controls=hold&feel=release&bed=unload&lift=previous&perf=0')
    await page.waitForSelector('#stage canvas[data-phase=ready]')
    assert.equal(await stats.count(), 0)
    assert.equal(await canvas.getAttribute('data-feel'), 'spring')
    assert.equal(await canvas.getAttribute('data-controls'), 'release')
    assert.equal(await page.isVisible('#timer'), false)
    await page.goto(origin + '/trampoline.html' + arenaSearch + '&lab=twist&curve=coast')
    await page.waitForSelector('#stage canvas[data-phase=ready]')
    assert.equal(await page.locator('#bounce-lab,.coast-control').count(),0)
    if (mobile) {
      await page.setViewportSize({width:660,height:760})
      await tap('#pause')
      await tap('[data-minutes="1"]')
      await tap('#new')
      await page.waitForSelector('#timer')
      await checkStartClear('#timer')
      await page.setViewportSize(viewport)
    }
    await tap('.games-link')
    await page.waitForSelector('.mini')
    assert.equal(new URL(page.url()).pathname, '/')
    assert.equal(new URL(page.url()).searchParams.get('athlete'), 'female')
    await tap('.mini')
    await page.waitForSelector('body[data-view=ready]')
    assert.equal(await stats.isVisible(), hasStats)
    assert.equal(new URL(page.url()).pathname, miniPath)
    assert.equal(new URL(page.url()).search, arenaSearch)
    await status('#action', 'Run')
    await tap('#help')
    assert.ok(await page.isChecked('#reduceGPU'), 'Double Mini inherits the rendering preference')
    await tap('#reduceGPU')
    await tap('#resume')
    assert.equal(await page.locator('.pads > button:visible').count(), 7)
    assert.equal(await page.locator('#advice, #flip, #chargeValue').count(), 0)
    assert.equal(await color('#primary'), await color(pad('KeyS')))
    // Check both sides of the header breakpoints with the bed and routine
    // selectors, arena switcher and zoom controls visible together.
    const miniSizes = mobile ? [[320,568],[480,320],[561,320],[640,360],[671,390],[720,390],[721,390]] :
      [921,960,991,1011,1131,1210,1261].map(width=>[width,viewport.height])
    for (const size of [...miniSizes.map(([width,height])=>({width,height})), viewport]) {
      await page.setViewportSize(size)
      await checkGameControls()
      assert.equal(await page.locator('#bedToggle,#bedPanel').count(),0)
      await checkStartClear('#routine')
    }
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
    await tap('#settings')
    await male.check()
    await decode(current.locator('img'))
    assert.equal(await selection.textContent(), 'Sofia 2022')
    assert.equal(assetPath(await current.locator('.arena-athlete').getAttribute('src')), '/arenas/sofia-2022-trampoline-athlete.webp')
    await tap('.done')
    await page.reload()
    assert.equal(await page.getAttribute('.mini', 'href'), miniPath + '?arena=nanjing-2026&leotard=sofia-2022')
    assert.equal(assetPath(await page.getAttribute('.trampoline .athlete', 'src')), '/assets/tuck.webp')
    assert.ok(await page.isChecked('#reduce'))
    if (!mobile) {
      // Check requests, including cache hits, within this navigation.
      const studyFiles = () => page.evaluate(() => performance.getEntriesByType('resource')
        .map(r => new URL(r.name).pathname.match(/^\/game\/([a-z-]+)-[A-Z0-9]{8}\.(?:bin|webp|png)$/)?.[1])
        .filter(Boolean).sort())
      await page.goto(origin + '/turntable.html?athlete=female&pose=standing&angle=60')
      await page.waitForSelector('#loading', {state:'hidden'})
      assert.equal(await stats.isVisible(), hasStats)
      assert.equal(await page.getAttribute('#compare', 'aria-pressed'), 'false')
      assert.match(await page.getAttribute('#model', 'aria-label'), /^Female gymnast\. Standing at 60 degrees/)
      await page.getByRole('button', {name:'Pike', exact:true}).click()
      await page.locator('#more').click()
      await status('#angle', '061°')
      assert.equal(await page.isVisible('#compare'), false)
      assert.match(await page.getAttribute('#model', 'aria-label'), /^Female gymnast\. Pike at 61 degrees/)
      assert.equal(new URL(page.url()).searchParams.get('athlete'), 'female')
      const returnToGame = new URL(await page.getAttribute('.brand', 'href'))
      assert.equal(returnToGame.pathname, '/trampoline.html')
      assert.equal(returnToGame.searchParams.get('athlete'), 'female')
      assert.deepEqual(await studyFiles(), ['female','knee','lighting','textile','womens-arm'])
      await page.selectOption('#gymnast', 'male')
      await page.waitForFunction(() => document.getElementById('model').getAttribute('aria-label').startsWith('Male gymnast. Pike'))
      assert.equal((await studyFiles()).includes('pike'), false)
      await page.locator('#compare').click()
      await page.waitForFunction(() => document.querySelector('#painting').width > 300)
      assert.equal((await studyFiles()).filter(name => name === 'pike').length, 1)
      assert.deepEqual([...new Set(await studyFiles())], ['elbow','female','knee','lighting','male','pike','textile','womens-arm'])
      await page.goto(origin + '/?utm_source=test')
      await page.waitForSelector('.poster')
      assert.equal(assetPath(await page.getAttribute('.trampoline .athlete', 'src')), '/assets/tuck.webp',
        'A shared view must leave the saved preference intact')
      const suffix = '?start=1&feel=spring&bed=return&stats=max&demo=seat#demo'
      await page.goto(origin + '/' + suffix)
      await page.waitForURL(origin + '/trampoline.html?demo=seat#demo')
      await status('#mode', 'Seat drop')
      await status('#skillTally li:first-child .skill-name', 'Feet to seat (pike)')
    }
    console.log(label, '· Home, venue previews, independent leotards, preferences, High Bounce, Double Mini and return OK')
  } finally {
    await page.close()
  }
}

async function checkMobileGate() {
  const portraitSizes = [[320,480],[320,568],[360,640],[375,667],[393,852],[768,1024]]
  const insetSizes = [[360,631,34],[375,633,34],[393,712,34]]
  const landscapeSizes = [[480,320],[568,320],[667,375],[852,393],[1024,768]]
  const checkFits = async (page, width, height, bottom = 0) => {
    await page.setViewportSize({width, height})
    const ok = await page.evaluate(inset => {
      document.documentElement.style.setProperty('--bottom', inset ? inset + 'px' : '')
      const gate = document.querySelector('#mobile-gate')
      const card = gate.querySelector('.mobile-card')
      const box = card.getBoundingClientRect()
      const cta = gate.querySelector('#mobile-gate-action:not([hidden]) #mobile-gate-cta:not([hidden])')
      const ctaOk = !cta || cta.getBoundingClientRect().height >= 44
      return !gate.hidden &&
        gate.scrollHeight <= gate.clientHeight &&
        gate.scrollWidth <= gate.clientWidth &&
        box.top >= 0 && box.left >= 0 &&
        box.right <= innerWidth + 0.5 &&
        box.bottom <= innerHeight - (inset || 0) + 0.5 &&
        ctaOk
    }, bottom)
    assert.ok(ok, 'Mobile gate must fit inside ' + width + '×' + height + (bottom ? ' (inset ' + bottom + ')' : ''))
  }

  for (const [label, userAgent] of [
    ['ios', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'],
    ['android', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36']
  ]) {
    const page = await browser.newPage({
      viewport:{width:393,height:852}, hasTouch:true, isMobile:true, userAgent, locale:'en-US'
    })
    page.on('pageerror', e => errors.push(e.message))
    page.on('response', r => { if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname]) })
    try {
      await page.goto(origin + '/')
      const gate = page.locator('#mobile-gate')
      await gate.waitFor({state:'visible'})
      assert.equal(await page.evaluate(() => document.documentElement.dataset.mobileGate), label)
      assert.equal(await page.locator('main').isVisible(), false)
      assert.equal(await page.locator('header').isVisible(), false)
      assert.equal(await page.locator('canvas').count(), 0)
      assert.match(await page.locator('#mobile-gate-eyebrow').textContent(), /Mobile browser/i)
      assert.match(await page.locator('#mobile-gate-body').textContent(), /mobile browser/i)
      await gate.locator('.mobile-athlete').evaluate(img => img.decode())
      const images = await page.evaluate(() => performance.getEntriesByType('resource')
        .map(r => new URL(r.name).pathname).filter(p => p.endsWith('.webp')))
      assert.deepEqual(images, ['/assets/tuck.webp'], 'Mobile gate only downloads the tuck hero image')
      await snap(page, 'mobile-' + label + '-portrait')
      for (const [width, height, bottom] of [...insetSizes, ...portraitSizes, ...landscapeSizes]) {
        await checkFits(page, width, height, bottom ?? 0)
        if (label === 'ios' && width === 852) await snap(page, 'mobile-ios-landscape')
      }
      if (label === 'ios') {
        await page.setViewportSize({width:393, height:852})
        for (const path of ['/trampoline.html', '/dmt/', '/?demo=seat', '/?board=trampoline']) {
          await page.goto(origin + path)
          await page.waitForURL(url => new URL(url).pathname === '/')
          await gate.waitFor({state:'visible'})
          assert.equal(await page.locator('canvas').count(), 0, path + ' must not start WebGL on mobile')
          assert.equal(await page.locator('#leaderboard[open]').count(), 0)
        }
      }
    } finally {
      await page.close()
    }
  }

  // Narrow desktop windows are still desktop browsers and must stay playable.
  const narrow = await browser.newPage({viewport:{width:393,height:852}, hasTouch:false, isMobile:false})
  narrow.on('pageerror', e => errors.push(e.message))
  try {
    await narrow.goto(origin + '/')
    await narrow.waitForSelector('.poster')
    assert.equal(await narrow.locator('#mobile-gate').isVisible(), false)
    assert.ok(await narrow.getByRole('link', {name:'Play Trampoline'}).isVisible())
    assert.ok(await narrow.getByRole('link', {name:'Play Double Mini'}).isVisible())
    await narrow.locator('.poster .athlete').evaluateAll(images => Promise.all(images.map(img => img.decode())))
    await snap(narrow, 'narrow-desktop-home')
    await narrow.goto(origin + '/trampoline.html')
    await narrow.waitForSelector('#stage canvas[data-phase=ready]')
  } finally {
    await narrow.close()
  }
  console.log('Mobile gate (iOS, Android, direct game links) and narrow desktop browser OK')
}

try {
  if (server) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  origin = process.env.PREVIEW_URL ? new URL(process.env.PREVIEW_URL).origin : 'http://127.0.0.1:' + server.address().port
  await checkHiddenLeaderboard()
  await checkMobileGate()
  await checkLeaderboard(false)
  await exercise(false)
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
  server?.close()
}
