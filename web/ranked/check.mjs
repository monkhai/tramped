import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {gameServer} from '../serve.mjs'
import {testDatabase} from '../../server/test-db.js'

const {chromium} = await import(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const output = process.env.SITE_SCREENSHOTS
if (output) await mkdir(output,{recursive:true})
const {db,close} = await testDatabase()
const server = gameServer({site:true,db}).listen(0,'127.0.0.1')
await once(server,'listening')
const origin = 'http://localhost:'+server.address().port
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:[...process.platform==='darwin'?['--use-angle=metal']:[],'--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
const page = await browser.newPage({viewport:{width:1440,height:900}})
const errors = []
page.on('pageerror',e => { errors.push(e.message); console.error(e.message) })
page.on('websocket',ws => ws.on('framereceived',e => {
  const {state,points,count,reason} = JSON.parse(e.payload)
  console.log('Server',JSON.stringify({state,points,count,reason}))
}))
const snap = name => output && page.screenshot({path:output+'/'+name+'.png'})
const button = name => page.getByRole('button',{name,exact:true})
const heading = name => page.getByRole('heading',{name,exact:true})
const wait = async name => {
  await heading(name).waitFor({timeout:12000})
  await page.waitForTimeout(350)
}
async function routine() {
  await button('Start routine').click()
  await page.locator('body[data-ranked=trampoline]').waitFor()
  await page.waitForTimeout(750)
  await snap('routine-ready')
  await page.keyboard.down('Space')
  for (let i=1;i<=10;i++) {
    await page.waitForFunction(i => {
      const c = document.querySelector('canvas')
      return +c.dataset.bounce===i && c.dataset.phase==='air'
    },i,{timeout:7000})
    await page.waitForTimeout(380)
    await page.keyboard.press('ArrowUp',{delay:90})
    if (i===6) await snap('routine-live')
  }
  await wait('Routine complete')
  await page.keyboard.up('Space')
  await snap('routine-result')
}

async function completePass({skip=false}={}) {
  await button(skip?'Try again':'Start pass').click()
  await page.locator('body[data-ranked=dmt]').waitFor()
  await page.waitForTimeout(550)
  // The green stripe is only 225 ms wide. A headless software renderer
  // can spend longer than that painting a frame. Time the two physical
  // presses from the first keydown instead of polling rendered CSS.
  const run = page.keyboard.press('Space')
  await page.waitForTimeout(3800)
  await run
  await page.keyboard.press('Space')
  await button('Lift').waitFor({timeout:3500})
  await page.waitForTimeout(425)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await page.locator('#skillTally li').first().waitFor({timeout:4500})
  await page.waitForTimeout(740)
  await page.keyboard.press('ArrowUp')
  await wait('Pass complete')
  const field = page.getByLabel('Public nickname')
  assert.equal(await field.inputValue(),'')
  if (skip) {
    await field.fill('LeftBehind')
    const discard = page.waitForResponse(r=>r.request().method()==='POST' &&
      r.url()===origin+'/api/leaderboard' && r.request().postDataJSON().action==='discard')
    await button('Free play').click()
    assert.equal((await discard).status(),200)
    await button('Start pass').waitFor()
    assert.equal(await field.count(),0)
    assert.equal((await db.query("SELECT 1 FROM runs WHERE state='verified'")).rowCount,0)
    assert.deepEqual((await db.query("SELECT * FROM leaderboard_bests WHERE board_id='web-dmt-1'")).rows,[])
    return
  }
  await field.fill('TwistJet')
  await snap('pass-result')
  await button('Post score').click()
  await wait('Score posted')
  await button('View leaderboard').click()
  await page.getByText('TwistJet',{exact:true}).waitFor()
  assert.equal(await page.getByText('FlightFox',{exact:true}).count(),0)
  await snap('pass-board')
  await page.reload()
  await button('Leaderboard').click()
  await button('Double Mini').click()
  await page.getByText('TwistJet',{exact:true}).waitFor()
  assert.doesNotMatch(await page.locator('#leaderboard').innerText(),/LeftBehind|View private|Your best/)
}

async function touchControls() {
  const touch = await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true})
  touch.on('pageerror',error=>errors.push(error.message))
  const tap = name => touch.getByRole('button',{name,exact:true}).tap()
  const snapshot = name => output && touch.screenshot({path:output+'/touch-'+name+'.png'})
  try {
    await touch.goto(origin+'/trampoline.html')
    await tap('Start routine')
    await touch.locator('body[data-ranked=trampoline]').waitFor()
    assert.ok(await touch.locator('[data-key="KeyA"]').isHidden())
    await touch.locator('[data-key="Space"]').tap()
    await touch.waitForTimeout(500)
    await snapshot('routine')
    await tap('End attempt')
    await touch.getByRole('heading',{name:'Routine incomplete'}).waitFor()
    assert.equal(await touch.getByRole('button',{name:'Post score'}).count(),0)
    await tap('Free play')
    await touch.locator('[data-key="KeyA"]').waitFor()

    await touch.goto(origin+'/dmt/')
    await tap('Start pass')
    await touch.locator('body[data-ranked=dmt]').waitFor()
    await tap('Run')
    await touch.locator('#primary[aria-label=Jump]').waitFor()
    const session = await touch.context().newCDPSession(touch)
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
  assert.equal(await page.locator('#skillTally li').count(),10)
  assert.match(await page.locator('#skillTally li').first().textContent(),/Half twist\+0\.0/)
  const nickname = page.getByLabel('Public nickname')
  assert.equal(await nickname.inputValue(),'')
  assert.doesNotMatch(await page.locator('.scorecard').innerText(),/passkey|sign in|24 hours/i)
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
  await snap('receipt')
  await button('View leaderboard').click()
  await page.getByText('FlightFox',{exact:true}).waitFor()
  await page.waitForTimeout(350)
  await snap('ranked-board')
  assert.doesNotMatch(await page.locator('#leaderboard').innerText(),/Sign in|Your best|View private|\(you\)/i)
  assert.equal(await page.locator('#leaderboard tbody tr').count(),1)
  await page.goBack()
  await button('Start routine').waitFor()
  assert.equal(await page.getByLabel('Public nickname').count(),0)
  await page.goto(origin+'/?board=trampoline')
  await page.getByText('FlightFox',{exact:true}).waitFor()
  await button('Double Mini').click()
  await page.getByText(/No scores yet/).waitFor()
  await page.setViewportSize({width:960,height:600})
  await button('Start pass').click()
  await page.locator('body[data-ranked=dmt]').waitFor()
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
  await completePass()
  await page.goto(origin+'/?board=trampoline')
  await page.getByText('FlightFox',{exact:true}).waitFor()
  assert.deepEqual(errors,[])
  const runs = (await db.query('SELECT state,points,parts FROM runs ORDER BY created_at')).rows
  assert.deepEqual(runs.map(r => r.state),['published','incomplete','published'])
  assert.deepEqual(runs[0].parts,{center:1000,flight:1941,difficulty:10})
  assert.equal(runs[2].parts.difficulty,20)
  await touchControls()
  assert.deepEqual(errors,[])
  assert.equal((await db.query("SELECT 1 FROM runs WHERE state='incomplete'")).rowCount,3)
  assert.equal((await db.query('SELECT count(*)::int AS count FROM players')).rows[0].count,0)
  console.log('Both live games, guest posting, lost response, dismissal, Back, fresh nicknames, DMT retry and touch cancellation passed.')
} catch (error) {
  await snap('failure')
  console.error((await page.locator('body').innerText()).slice(-480))
  throw error
} finally {
  await browser.close()
  server.close()
  await close()
}
