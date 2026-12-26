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
const cdp = await page.context().newCDPSession(page)
await cdp.send('WebAuthn.enable')
await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
  hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
const errors = []
page.on('pageerror',e => { errors.push(e.message); console.error(e.message) })
page.on('websocket',ws => ws.on('framereceived',e => console.log('Server',e.payload)))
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

async function completePass() {
  await button('Try again').click()
  await page.locator('body[data-ranked=dmt]').waitFor()
  await page.waitForTimeout(550)
  // The green stripe is only 225 ms wide. A headless software renderer
  // can spend longer than that painting a frame. Time the two physical
  // presses from the first keydown instead of polling rendered CSS.
  const run = page.keyboard.press('Space')
  await page.waitForTimeout(3800)
  await run
  await page.keyboard.press('Space')
  await page.getByText('Mount',{exact:true}).waitFor({timeout:3500})
  await page.waitForTimeout(425)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await page.getByText('Dismount',{exact:true}).waitFor({timeout:4500})
  await page.waitForTimeout(425)
  await page.keyboard.press('ArrowUp')
  await wait('Pass complete')
  await snap('pass-result')
  await button('Post score').click()
  await wait('Score posted')
  await button('View leaderboard').click()
  await page.getByText('FlightFox (you)').waitFor()
  assert.match(await page.locator('#leaderboard-personal-status').textContent(),/#1/)
  await snap('pass-board')
}

try {
  await page.goto(origin)
  await button('Leaderboard').click()
  await page.getByText(/No scores yet/).waitFor()
  await page.waitForTimeout(360)
  await snap('empty')
  await routine()
  await button('Post score').click()
  await button('Back to score').click()
  await button('Free play').click()
  await button('Start routine').waitFor()
  await page.goto(origin+'/?board=trampoline')
  await page.getByRole('button',{name:/View private score/}).click()
  await button('Post score').click()
  await page.getByLabel('Public nickname').fill('FlightFox')
  await page.waitForTimeout(350)
  await snap('register')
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
  await button('Create passkey and post').click()
  await wait('Score posted')
  assert.ok(dropped,'recovered after losing the response to publish')
  await snap('receipt')
  await button('View leaderboard').click()
  await page.getByText('FlightFox (you)').waitFor()
  await page.waitForTimeout(350)
  await snap('ranked-board')
  assert.match(await page.locator('#leaderboard-personal-status').textContent(),/#1/)
  await button('Sign out').click()
  await button('Sign in').waitFor()
  assert.equal(await page.getByText('FlightFox (you)').count(),0)
  await button('Sign in').click()
  await page.getByText('FlightFox (you)').waitFor()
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
  await completePass()
  await page.goto(origin+'/?board=trampoline')
  await page.getByText('FlightFox (you)').waitFor()
  assert.deepEqual(errors,[])
  const runs = (await db.query('SELECT state,points,parts FROM runs ORDER BY created_at')).rows
  assert.deepEqual(runs.map(r => r.state),['published','incomplete','published'])
  assert.deepEqual(runs[0].parts,{center:1000,flight:1941,difficulty:10})
  assert.equal(runs[2].parts.difficulty,20)
  console.log('Both live games, private results, passkeys, lost publish response, sign-out/in and DMT retry passed.')
} catch (error) {
  await snap('failure')
  console.error((await page.locator('body').innerText()).slice(-480))
  throw error
} finally {
  await browser.close()
  server.close()
  await close()
}
