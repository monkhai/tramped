/**
 * Automated M2 Chrome capture & benchmark harness for the Real-UV Photographic Gymnast vs v1 proof.
 * Usage: node scripts/realism-v2/eval-uv-proof.mjs --out /path/to/out [--dist /path/to/dist/realism-v2]
 */

import {createServer} from 'node:http'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {extname, join, resolve} from 'node:path'
import {chromium} from 'playwright-core'

const args = process.argv.slice(2)
const arg = (k, def) => {
  const i = args.indexOf(k)
  return i >= 0 && args[i + 1] ? args[i + 1] : def
}
const outDir = resolve(arg('--out', '/tmp/tramped-uv-proof/renders'))
const distDir = resolve(arg('--dist', 'dist/realism-v2'))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm'
}

await mkdir(outDir, {recursive: true})

const server = createServer(async (req, res) => {
  const rawPath = (req.url || '/').split('?')[0].replace(/^\/+/, '') || 'uv-proof.html'
  const full = resolve(distDir, rawPath)
  if (!full.startsWith(distDir)) {
    res.writeHead(403).end()
    return
  }
  try {
    const data = await readFile(full)
    res.writeHead(200, {'Content-Type': MIME[extname(full).toLowerCase()] || 'application/octet-stream'})
    res.end(data)
  } catch {
    res.writeHead(404).end('Not found: ' + rawPath)
  }
})

await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const url = `http://127.0.0.1:${port}/uv-proof.html`

const chromePath = process.env.CHROMIUM_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=metal',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-sandbox'
  ]
})

const page = await browser.newPage({viewport: {width: 1440, height: 860}, deviceScaleFactor: 2})
const errors = []
page.on('console', (m) => {
  console.log(`[browser:${m.type()}]`, m.text())
  if (m.type() === 'error') errors.push('console: ' + m.text())
})
page.on('pageerror', (e) => {
  console.error('[browser:pageerror]', e.message)
  errors.push('pageerror: ' + e.message)
})
page.on('requestfailed', (req) => {
  console.error('[browser:reqfail]', req.url(), req.failure()?.errorText)
})
page.on('response', (res) => {
  if (res.status() >= 400) console.error('[browser:http]', res.status(), res.url())
})

await page.goto(url, {waitUntil: 'domcontentloaded'})
await page.waitForFunction(() => Boolean(window.__UV_PROOF__?.ready), null, {timeout: 20000})

const shots = [
  {file: '01-studio-full-v1-vs-uv.png', state: {sceneMode: 'studio', pose: 'standing', cam: 'full'}},
  {file: '02-studio-portrait-v1-vs-uv.png', state: {sceneMode: 'studio', pose: 'standing', cam: 'portrait'}},
  {file: '03-studio-arm-macro-v1-vs-uv.png', state: {sceneMode: 'studio', pose: 'standing', cam: 'arm'}},
  {file: '04-studio-takeoff-v1-vs-uv.png', state: {sceneMode: 'studio', pose: 'takeoff', cam: 'full'}},
  {file: '05-studio-tuck-v1-vs-uv.png', state: {sceneMode: 'studio', pose: 'tuck', cam: 'tuckHero'}},
  {file: '06-gym-standing-v1-vs-uv.png', state: {sceneMode: 'gym', pose: 'standing', cam: 'gymStanding'}},
  {file: '07-gym-inflight-tuck-v1-vs-uv.png', state: {sceneMode: 'gym', pose: 'tuck', cam: 'gymFlight'}}
]

const report = {shots: [], errors}
for (const s of shots) {
  const stats = await page.evaluate((st) => window.__UV_PROOF__.setState(st), s.state)
  await page.waitForTimeout(180)
  await page.screenshot({path: join(outDir, s.file)})
  console.log('Captured', s.file, JSON.stringify(stats))
  report.shots.push({file: s.file, stats})
}

// Benchmark in Real Tramped Gym (standing & tuck)
await page.evaluate(() => window.__UV_PROOF__.setState({sceneMode: 'gym', pose: 'standing', cam: 'gymStanding'}))
report.benchGymStanding = await page.evaluate(() => window.__UV_PROOF__.benchmark(60))
await page.evaluate(() => window.__UV_PROOF__.setState({sceneMode: 'gym', pose: 'tuck', cam: 'gymFlight'}))
report.benchGymTuck = await page.evaluate(() => window.__UV_PROOF__.benchmark(60))
await page.evaluate(() => window.__UV_PROOF__.setState({sceneMode: 'studio', pose: 'standing', cam: 'portrait'}))
report.benchPortrait = await page.evaluate(() => window.__UV_PROOF__.benchmark(60))

await writeFile(join(outDir, 'uv-proof-report.json'), JSON.stringify(report, null, 2))
console.log('BENCHMARKS:', JSON.stringify({
  gymStanding: report.benchGymStanding,
  gymTuck: report.benchGymTuck,
  portrait: report.benchPortrait,
  errors
}, null, 2))

await browser.close()
server.close()
if (errors.length) process.exitCode = 1
