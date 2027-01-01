import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {gameServer} from '../serve.mjs'
import {testDatabase} from '../../server/test-db.js'

const {chromium} = await import(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const output = process.env.SITE_SCREENSHOTS
if (output) await mkdir(output,{recursive:true})
const {db,close} = await testDatabase()
const server = gameServer({site:true,db,enabled:()=>true}).listen(0,'127.0.0.1')
await once(server,'listening')
const origin = 'http://localhost:'+server.address().port
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:[...process.platform==='darwin'?['--use-angle=metal']:[],'--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
const page = await browser.newPage({viewport:{width:1440,height:900}})
const errors = []
page.on('pageerror',e => { errors.push(e.message); console.error(e.message) })
const starts = []
let reservations = 0
const countReservations = p => p.on('request',req => {
  if (req.method()==='POST' && req.url()===origin+'/api/leaderboard' && req.postDataJSON()?.action==='begin')
    reservations++
})
countReservations(page)
page.on('websocket',ws => ws.on('framereceived',e => {
  const {state,points,count,reason,id} = JSON.parse(e.payload)
  if (state==='ready') starts.push({ws,id})
  console.log('Server',JSON.stringify({state,points,count,reason}))
}))
const snap = name => output && page.screenshot({path:output+'/'+name+'.png'})
const button = name => page.getByRole('button',{name,exact:true})
const heading = name => page.getByRole('heading',{name,exact:true})
async function centered(p) {
  const bounds = await p.locator('.ranked-live').evaluate(counter => {
    const box = counter.getBoundingClientRect()
    return {offset:box.left+box.width/2-innerWidth/2,
      left:box.left-document.querySelector('.games-link').getBoundingClientRect().right,
      right:document.querySelector('nav').getBoundingClientRect().left-box.right}
  })
  assert.ok(Math.abs(bounds.offset)<1 && bounds.left>=0 && bounds.right>=0,JSON.stringify(bounds))
}
const wait = async name => {
  await heading(name).waitFor({timeout:12000})
  await page.waitForTimeout(350)
}
async function postedBoard(nickname,points) {
  await button('View leaderboard').click()
  const board = page.locator('#leaderboard[open]')
  await board.getByText(nickname,{exact:true}).waitFor()
  // The data can arrive before the first frame of the entrance animation.
  const opacity = await board.evaluate(async dialog => {
    await Promise.all([
      ...dialog.getAnimations({subtree:true}).map(animation=>animation.finished),
      ...Array.from(dialog.querySelectorAll('img'),image=>image.decode())
    ])
    return getComputedStyle(dialog).opacity
  })
  assert.equal(opacity,'1')
  assert.deepEqual(await board.locator('tbody td').allTextContents(),['1',nickname,points])
  const mini = await board.getAttribute('data-board')==='dmt'
  const row = button((mini?'Pass':'Routine')+' by '+nickname+', rank 1')
  const details = board.locator('.board-detail')
  await row.click()
  assert.equal(await row.getAttribute('aria-expanded'),'true')
  assert.equal(await details.locator('li').count(),mini ? 2 : 10)
  assert.equal(await details.locator('small').count(),mini ? 1 : 9)
  assert.equal(await details.locator('li:first-child span:last-child').innerText(),'0.10')
  assert.equal(await details.locator('li:last-child span:last-child').innerText(),'0.00')
  await row.click()
  await details.waitFor({state:'detached'})
}
async function routine() {
  const before = starts.length
  await button('Start routine').click()
  await page.locator('body[data-ranked=trampoline]').waitFor()
  assert.equal(starts.length,before+1,'only one start during the download and game initialization')
  assert.equal(reservations,0,'a first start should not reserve over HTTP')
  assert.equal(new URL(starts.at(-1).ws.url()).search,'?event=trampoline')
  assert.ok((await page.context().cookies()).some(c=>c.name==='tramped_local' && c.httpOnly))
  await centered(page)
  await page.waitForTimeout(750)
  await snap('routine-ready')
  await page.keyboard.down('Space')
  for (let i=1;i<=10;i++) {
    await page.waitForFunction(i => {
      const c = document.querySelector('canvas')
      return +c.dataset.bounce===i && c.dataset.phase==='air'
    },i,{timeout:7000})
    await page.waitForTimeout(380)
    // Holding Shift must still send one ordinary half twist to ranked.
    await page.keyboard.press(i===1?'Shift+ArrowUp':'ArrowUp',{delay:90})
    // Reading a WebGL frame can stall a busy renderer past the live clock
    // limit. Check progress in the DOM and take screenshots at rest.
    if (i===6) assert.equal(await page.locator('#skillTally li').count(),5)
  }
  // Keep Space held. The server can reply while the athlete is still
  // rising, but neither the result nor another skill can interrupt the stop.
  const live = page.locator('.ranked-live.finished')
  await live.waitFor({timeout:7000})
  await centered(page)
  assert.equal(await live.locator('strong').textContent(),'Routine · 10/10')
  assert.ok(await button('End attempt').isHidden())
  assert.equal(await page.locator('.deck').evaluate(deck=>deck.inert),true)
  const canvas = page.locator('canvas[data-bounce="11"]')
  await page.locator('canvas[data-bounce="11"][data-phase="air"]').waitFor({timeout:3000})
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Escape')
  await page.keyboard.press('KeyR')
  await page.waitForFunction(()=>Number(document.querySelector('canvas').dataset.centerY)>3,null,{timeout:3000})
  assert.equal(await canvas.getAttribute('data-twist'),'0')
  assert.equal(await page.locator('dialog[open]').count(),0)
  await page.locator('canvas[data-bounce="11"][data-phase="bed"]').waitFor({timeout:4000})
  assert.equal(await page.locator('dialog[open]').count(),0)
  await wait('Routine complete')
  await page.keyboard.up('Space')
  assert.equal(await canvas.getAttribute('data-phase'),'bed')
  assert.equal(await canvas.getAttribute('data-support'),'feet')
  assert.equal(await page.locator('.card-score').textContent(),'29.51')
  assert.match(await page.locator('.card-detail').innerText(),/9 repeats earned no extra difficulty/)
  await snap('routine-result')
}

async function completePass({skip=false}={}) {
  await button(skip?'Try again':'Start pass').click()
  await page.locator('body[data-ranked=dmt]').waitFor()
  await page.waitForTimeout(550)
  // A slow paint can outlast the hurdle window or delay the visible tally.
  // Use real key presses timed from Run, independently of the UI assertions.
  const start = performance.now()
  const pressAt = async (ms,key) => {
    await page.waitForTimeout(Math.max(0,start+ms-performance.now()))
    await page.keyboard.press(key)
  }
  await page.keyboard.press('Space')
  await pressAt(3271,'Space')
  await Promise.all([
    page.locator('#primary[aria-label=Auto][aria-disabled=true]').waitFor({timeout:4000}),
    page.locator('#skillTally li').first().waitFor({timeout:6000}),
    pressAt(4800,'ArrowUp'),
    pressAt(6900,'ArrowUp')
  ])
  await wait('Pass complete')
  assert.match(await page.locator('.card-detail').innerText(),/1 repeat earned no extra difficulty/)
  const post = button('Post as FlightFox')
  assert.ok(await post.isVisible())
  assert.ok(await page.getByLabel('Public nickname').isHidden())
  if (skip) {
    const discard = page.waitForResponse(r=>r.request().method()==='POST' &&
      r.url()===origin+'/api/leaderboard' && r.request().postDataJSON().action==='discard')
    await button('Free play').click()
    assert.equal((await discard).status(),200)
    await button('Start pass').waitFor()
    assert.equal(await post.count(),0)
    assert.equal((await db.query("SELECT 1 FROM runs WHERE state='verified'")).rowCount,0)
    assert.deepEqual((await db.query("SELECT * FROM leaderboard_bests WHERE board_id='web-dmt-5'")).rows,[])
    return
  }
  await snap('pass-result')
  await post.click()
  await wait('Score posted')
  await postedBoard('FlightFox','10.10')
  await snap('pass-board')
  await page.reload()
  await button('Leaderboard').click()
  await button('Double Mini').click()
  await page.getByText('FlightFox',{exact:true}).waitFor()
  assert.doesNotMatch(await page.locator('#leaderboard').innerText(),/View private|Your best/)
}

async function checkRetry(touch,tap) {
  const card = touch.locator('.scorecard')
  for (const [width,height] of [[568,320],[844,390]]) {
    await touch.setViewportSize({width,height})
    await touch.getByRole('button',{name:'Home',exact:true}).waitFor()
    assert.ok(await card.evaluate(dialog =>
      [dialog,dialog.querySelector('form')].every(el => el.scrollHeight<=el.clientHeight)))
  }
  const snapshot = () => touch.locator('canvas[data-bounce]').evaluate(c => {
    const {phase,bounce,centerY} = c.dataset
    return {phase,bounce,centerY}
  })
  // Hold the server's actual warm admission until we release the session.
  // Space must neither advance practice nor launch the new attempt.
  const previous = reservations
  const hold = await db.connect()
  const before = await snapshot()
  try {
    await hold.query('BEGIN')
    await hold.query('SELECT id FROM sessions FOR UPDATE')
    await tap('Try again')
    await touch.getByRole('dialog',{name:'Starting…'}).waitFor({timeout:4000})
    await touch.keyboard.press('Space')
    await touch.waitForTimeout(450)
    assert.deepEqual(await snapshot(),before)
    assert.equal(await touch.locator('.ranked-connecting[open]').count(),1)
    assert.equal(reservations,previous)
  } finally {
    await hold.query('ROLLBACK')
    hold.release()
  }
  await touch.locator('body[data-ranked=trampoline]').waitFor()
  await centered(touch)
  const ready = await snapshot()
  assert.equal(ready.phase,'ready')
  assert.equal(ready.bounce,'0')
  await tap('End attempt')
  await tap('Home')
  await touch.getByRole('link',{name:'Play Trampoline'}).waitFor()
  assert.equal(new URL(touch.url()).pathname,'/')
  assert.equal(await touch.locator('dialog[open]').count(),0)
}

async function cancelAndRestart(touch,tap) {
  // Cancel in the middle of a real upgrade. Practice must wake without
  // another key press. Start again while the first upgrade is still held.
  const court = touch.locator('canvas[data-bounce]')
  await court.waitFor()
  await tap('Jump')
  await touch.waitForFunction(() => document.querySelector('canvas[data-phase=bed],canvas[data-phase=air]'))
  const hold = await db.connect()
  try {
    await hold.query('BEGIN')
    await hold.query('LOCK TABLE runs IN SHARE MODE')
    await tap('Start routine')
    const overlay = touch.getByRole('dialog',{name:'Connecting…'})
    await overlay.waitFor({timeout:4000})
    assert.equal(await overlay.evaluate(el=>getComputedStyle(el).backdropFilter),'blur(8px)')
    const frozen = await court.getAttribute('data-center-y')
    await tap('Cancel')
    await touch.waitForFunction(y => document.querySelector('canvas[data-bounce]').dataset.centerY!==y,
      frozen, {timeout:3000})
    await tap('Start routine')
  } finally {
    await hold.query('ROLLBACK')
    hold.release()
  }
  await touch.locator('body[data-ranked=trampoline]').waitFor()
  assert.equal(reservations,0)
}

async function touchControls() {
  const touch = await browser.newPage({viewport:{width:844,height:390}})
  // Dispatch finger taps on desktop. Touch-only device emulation would
  // navigate to the mobile landing page before either game loads.
  const session = await touch.context().newCDPSession(touch)
  countReservations(touch)
  touch.on('pageerror',error=>errors.push(error.message))
  async function tap(name) {
    const control = name==='Jump' ? touch.locator('[data-key="Space"]') : touch.getByRole('button',{name,exact:true})
    await control.click({trial:true})
    const {x,y,width,height} = await control.boundingBox()
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]})
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  }
  const snapshot = name => output && touch.screenshot({path:output+'/touch-'+name+'.png'})
  try {
    await touch.goto(origin+'/trampoline.html')
    await cancelAndRestart(touch,tap)
    await centered(touch)
    assert.ok(await touch.locator('[data-key="KeyA"]').isHidden())
    await tap('Jump')
    await touch.waitForTimeout(500)
    await snapshot('routine')
    await tap('End attempt')
    await touch.getByRole('heading',{name:'Routine incomplete'}).waitFor()
    assert.equal(await touch.getByRole('button',{name:'Post score'}).count(),0)
    await checkRetry(touch,tap)

    // Old bookmarks cannot restore a different bed or clock. Only the
    // example selector disappears during a ranked attempt.
    await touch.goto(origin+'/dmt/?bed=deep&lab=twist&routine=rudy')
    const routine = touch.locator('#routine')
    await routine.waitFor()
    assert.equal(await routine.inputValue(),'rudy')
    assert.equal(await touch.locator('#bedToggle,#bedPanel').count(),0)
    await tap('Start pass')
    await touch.locator('body[data-ranked=dmt]').waitFor()
    assert.ok(await routine.isHidden())
    await centered(touch)
    await tap('Run')
    await touch.locator('#primary[aria-label=Jump]').waitFor()
    const pad = touch.locator('[data-key="ArrowLeft"]')
    const box = await pad.boundingBox()
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',
      touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]})
    await touch.locator('[data-key="ArrowLeft"][aria-pressed=true]').waitFor({timeout:3000})
    await snapshot('pass')
    await session.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]})
    await touch.getByText('Touch interrupted. Start a new pass.').waitFor({timeout:4000})
    assert.equal(await touch.getByRole('button',{name:'Post score'}).count(),0)
    await tap('Free play')
    await touch.locator('body:not([data-ranked]) #primary[aria-label=Run]').waitFor()
    assert.ok(await routine.isVisible())
    assert.equal(await routine.inputValue(),'rudy')
  } catch (error) {
    await snapshot('failure')
    throw error
  } finally { await touch.close() }
}

try {
  await page.goto(origin)
  await button('Leaderboard').click()
  await page.getByText(/No scores yet/).waitFor()
  await page.waitForTimeout(360)
  await snap('empty')
  await routine()
  const tally = page.locator('#skillTally li')
  assert.deepEqual(await tally.locator('.skill-number').allTextContents(),
    Array.from({length:10},(_,i)=>String(i+1)))
  assert.deepEqual(await tally.locator('.skill-name').allTextContents(),Array(10).fill('Half twist'))
  assert.deepEqual(await tally.locator('.skill-difficulty').allTextContents(),
    ['0.1',...Array(9).fill('0.0')],'Only the first half twist receives difficulty credit')
  const nickname = page.getByLabel('Public nickname')
  assert.equal(await nickname.inputValue(),'')
  assert.doesNotMatch(await page.locator('.scorecard').innerText(),/passkey|sign in|24 hours/i)
  // A conflicting name must preserve the result and the original ticket.
  await db.query(`INSERT INTO nickname_claims(entrant_id,nickname,name_key,expires_at)
    VALUES (gen_random_uuid(),'SkyLoop','SKYLOOP',now()+interval '1 year')`)
  await nickname.fill('skyloop')
  await button('Post score').click()
  await page.getByText('That nickname is taken. Choose another.').waitFor()
  assert.equal(await page.locator('.card-score').textContent(),'29.51')
  await snap('nickname-taken')
  await nickname.fill('FlightFox')
  await snap('nickname')
  let dropped = false
  await page.route('**/api/leaderboard',async route => {
    if (!dropped && route.request().postDataJSON().action==='publish') {
      const posted = await route.fetch()
      assert.equal(posted.status(),200)
      dropped = true
      return route.abort('connectionclosed')
    }
    return route.continue()
  })
  await button('Post score').click()
  await wait('Score posted')
  assert.ok(dropped,'recovered after losing the response to publish')
  const player = (await page.context().cookies()).find(c=>c.name==='tramped_local-player')
  assert.ok(player?.httpOnly && player.expires>Date.now()/1000+364*86400)
  await snap('receipt')
  await postedBoard('FlightFox','29.51')
  await snap('ranked-board')
  assert.doesNotMatch(await page.locator('#leaderboard').innerText(),/Sign in|Your best|View private|\(you\)/i)
  await page.goBack()
  await button('Start routine').waitFor()
  assert.equal(await page.locator('.deck').evaluate(deck=>deck.inert),false)
  assert.equal(await page.getByLabel('Public nickname').count(),0)
  await page.goto(origin+'/?board=trampoline')
  await page.getByText('FlightFox',{exact:true}).waitFor()
  // Return with just the long-lived cookie and play the other event.
  await page.context().clearCookies({name:'tramped_local'})
  await button('Double Mini').click()
  await page.getByText(/No scores yet/).waitFor()
  await page.setViewportSize({width:960,height:600})
  await button('Start pass').click()
  await page.locator('body[data-ranked=dmt]').waitFor()
  await centered(page)
  const reserved = reservations
  await page.waitForTimeout(800)
  await snap('pass-ready')
  await page.keyboard.press('Space')
  await page.waitForTimeout(600)
  await page.keyboard.press('Space')
  await wait('Pass incomplete')
  assert.equal(await button('Post score').count(),0)
  await snap('pass-incomplete')
  assert.match(await page.locator('.card-detail').textContent(),/Hurdle too early/)
  // Discard a real score, then play another pass on the same runway.
  await completePass({skip:true})
  const [miss,retry] = starts.slice(-2)
  assert.equal(miss.ws,retry.ws,'a quick retry should reuse the socket')
  assert.notEqual(miss.id,retry.id,'each attempt needs a new grant')
  await completePass()
  assert.equal(starts.at(-1).ws,miss.ws,'a brief visit to Free play should keep the socket')
  assert.equal(new Set(starts.slice(-3).map(s=>s.id)).size,3)
  assert.equal(reservations,reserved,'a warm start should not reserve over HTTP')
  await page.goto(origin+'/?board=trampoline')
  await page.getByText('FlightFox',{exact:true}).waitFor()
  assert.deepEqual(errors,[])
  const runs = (await db.query('SELECT state,points,parts,entrant_id,session_id FROM runs ORDER BY created_at')).rows
  assert.deepEqual(runs.map(r => r.state),['published','incomplete','published'])
  assert.equal(runs[0].entrant_id,runs[2].entrant_id)
  assert.notEqual(runs[0].session_id,runs[2].session_id)
  assert.deepEqual(runs[0].parts,{center:1000,flight:1941,difficulty:10})
  assert.equal(runs[2].parts.difficulty,10)
  await touchControls()
  assert.deepEqual(errors,[])
  assert.equal((await db.query("SELECT 1 FROM runs WHERE state='incomplete'")).rowCount,5)
  assert.equal((await db.query("SELECT 1 FROM nickname_claims WHERE nickname='FlightFox'")).rowCount,1)
  console.log('Both games, nickname claims, session renewal, repeats, lost response, dismissal, Back, Home, delayed start, socket reuse and touch cancellation passed.')
} catch (error) {
  await snap('failure')
  console.error((await page.locator('body').innerText()).slice(-480))
  throw error
} finally {
  await browser.close()
  server.close()
  await close()
}
