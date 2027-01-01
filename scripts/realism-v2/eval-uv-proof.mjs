/**
 * M2 Chrome comparison capture.
 * Usage: node scripts/realism-v2/eval-uv-proof.mjs --out DIR [--dist DIR] [--diagnostics DIR] [--smoke | --only SHOT,SHOT | --bench-only] [--require-pressure] [--require-shoulder-cap]
 */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises'
import {arch, cpus, hostname, platform} from 'node:os'
import {extname, join, relative, resolve, sep} from 'node:path'
import {chromium} from 'playwright-core'

function argument(name, fallback) {
  const i = process.argv.indexOf(name, 2)
  if (i < 0) return fallback
  if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) {
    throw new Error(`Missing directory for ${name}`)
  }
  return process.argv[i + 1]
}

const outDir = resolve(argument('--out', '/tmp/tramped-mhr-v3/integrator/plates'))
const distDir = resolve(argument('--dist', 'dist/realism-v2'))
const diagnostics = argument('--diagnostics')
const only = new Set(argument('--only', '').split(',').filter(Boolean))
const smoke = process.argv.includes('--smoke') || only.size > 0
const benchOnly = process.argv.includes('--bench-only')
if (benchOnly && (smoke || diagnostics)) {
  throw new Error('--bench-only runs the full timing pass without captures or diagnostics')
}
const requirePressure = process.argv.includes('--require-pressure')
const requireShoulderCap = process.argv.includes('--require-shoulder-cap')
const viewport = {width: 1440, height: 860}
const deviceScaleFactor = 2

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

const server = createServer(async (req, res) => {
  const rawPath = (req.url || '/').split('?')[0].replace(/^\/+/, '') || 'uv-proof.html'
  const full = resolve(distDir, rawPath)
  if (!full.startsWith(distDir + sep)) {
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

const studio = (pose, cam) => ({sceneMode: 'studio', pose, cam})
const gym = (pose, cam) => ({sceneMode: 'gym', pose, cam})
const standing = gym('standing', 'gymStanding')
const tuck = gym('tuck', 'gymFlight')
const portrait = studio('standing', 'portrait')
const feet = [
  studio('standing', 'feet'),
  studio('takeoff', 'feet')
]
const shots = [
  ['01-studio-full.png', studio('standing', 'full')],
  ['02-studio-portrait.png', portrait],
  ['03-studio-arm-macro.png', studio('standing', 'arm')],
  ['04-studio-takeoff.png', studio('takeoff', 'full')],
  ['05-studio-tuck-front.png', studio('tuck', 'tuckHero')],
  ['06-studio-tuck-side.png', studio('tuck', 'tuckSide')],
  ['07-feet-ankle-macro.png', feet],
  ['08-gym-standing.png', standing],
  ['09-gym-inflight-tuck.png', tuck]
]

function checkShoulderCap(v3, label) {
  if (!requireShoulderCap) return
  const cap = v3.garmentUniforms?.shoulderCap
  assert.ok(cap?.rows > 0 && cap.sharedTexture, `v3-MHR ${label} singlet must share its shoulder cap texture`)
  for (const name of ['color', 'depth']) {
    const pass = cap.passes[name]
    assert.ok(pass?.enabled === 1 && pass.appliesBeforeDQS && pass.liveWeights && pass.weights.length === 8,
      `v3-MHR ${label} singlet must apply the live shoulder cap before ${name} skinning`)
  }
}

await mkdir(outDir, {recursive: true})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})

const errors = []
const report = {
  host: {name: hostname(), platform: platform(), arch: arch(), cpu: cpus()[0]?.model},
  viewport,
  deviceScaleFactor,
  mode: benchOnly ? 'benchmark' : smoke ? 'diagnostic' : 'nine-plate',
  poseChecks: {},
  shots: [],
  errors
}
let browser

try {
  const assetDir = join(distDir, 'mhr-v3-assets')
  const entries = await readdir(assetDir, {recursive: true, withFileTypes: true})
  const assetFiles = entries.filter(entry => entry.isFile())
    .map(entry => relative(distDir, join(entry.parentPath, entry.name))).sort()
  const inputs = ['uv-proof.html', 'uv-proof.js', ...assetFiles]
  report.sha256 = Object.fromEntries(await Promise.all(inputs.map(async input => [
    input, createHash('sha256').update(await readFile(join(distDir, input))).digest('hex')
  ])))

  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
  })
  report.chrome = browser.version()
  const url = `http://127.0.0.1:${server.address().port}/uv-proof.html`
  const page = await browser.newPage({viewport, deviceScaleFactor})
  page.on('console', message => {
    const type = message.type()
    const detail = message.text()
    if (type === 'error' || (type === 'warning' && /(?:WebGL|GL_INVALID|context lost)/i.test(detail))) {
      errors.push(`console ${type}: ${detail}`)
      console.error(errors.at(-1))
    }
  })
  page.on('pageerror', error => errors.push(`page error: ${error.message}`))
  page.on('requestfailed', request => errors.push(`request failed: ${request.url()} ${request.failure()?.errorText}`))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`)
  })

  await page.goto(url, {waitUntil: 'domcontentloaded'})
  await page.waitForFunction(() => window.__UV_PROOF__, null, {timeout: 30000})
  const bootError = await page.evaluate(() => window.__UV_PROOF__.error)
  if (bootError) throw new Error(bootError)

  async function checkWebGL(label) {
    const contexts = await page.evaluate(() => window.__UV_PROOF__.webgl())
    for (const {kind, contextLost, errors: codes} of contexts) {
      if (contextLost) errors.push(`${label} ${kind}: WebGL context lost`)
      if (codes.length) errors.push(`${label} ${kind}: WebGL errors ${codes.join(', ')}`)
    }
    return contexts
  }

  async function setState(state) {
    return page.evaluate(next => window.__UV_PROOF__.setState(next), state)
  }

  async function screenshot(options = {}) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.screenshot({...options, scale: 'device'})
  }

  // Each camera comparison stays side by side. Stack the two stance
  // strips at native resolution so a single plate shows both positions.
  async function captureFeet(path) {
    await page.setViewportSize({...viewport, height: viewport.height / feet.length})
    const buffers = []
    const stats = []
    for (const state of feet) {
      stats.push(await setState(state))
      buffers.push(await screenshot())
    }
    await page.setViewportSize(viewport)
    const sheet = await browser.newPage({viewport, deviceScaleFactor})
    try {
      const images = buffers.map(buffer => `<img src="data:image/png;base64,${buffer.toString('base64')}">`)
      await sheet.setContent(`<!doctype html><style>body{margin:0}img{display:block;width:100vw;height:50vh}</style>${images.join('')}`)
      await sheet.screenshot({path, scale: 'device'})
    } finally {
      await sheet.close()
    }
    return stats
  }

  const poseMatrixPath = join(distDir, 'mhr-v3-assets', 'pose_matrices.json')
  const exportedPoses = JSON.parse(await readFile(poseMatrixPath, 'utf8')).poses
  for (const pose of ['standing', 'takeoff', 'straight', 'tuck', 'pike', 'straddle']) {
    const {v1, v3} = await setState(studio(pose, 'full'))
    const expected = pose === 'standing' ? 0 : 1
    assert.equal(v1.toePoint, expected, `v1 ${pose} toePoint`)
    assert.equal(v3.toePoint, expected, `v3-MHR ${pose} toePoint`)
    assert.ok(v3.sockPointed?.length, 'v3-MHR must report sock morph weights')
    assert.ok(v3.sockPointed.every(weight => weight === expected), `v3-MHR ${pose} sock point`)
    checkShoulderCap(v3, pose)
    const check = {
      v1: v1.toePoint, v3: v3.toePoint, sockPointed: v3.sockPointed,
      garmentUniforms: v3.garmentUniforms, skinPressure: v3.skinPressure
    }
    if (pose === 'tuck' || pose === 'pike') {
      const isTuck = pose === 'tuck'
      if (requirePressure) {
        assert.equal(v3.skinPressure?.postDqs, true, 'v3-MHR must inject post-DQS pressure')
      }
      if (v3.skinPressure?.postDqs) {
        assert.equal(v3.skinPressure.tuckWeight, isTuck ? 1 : 0, `v3-MHR ${pose} tuck pressure weight`)
        assert.equal(v3.skinPressure.pikeWeight, isTuck ? 0 : 1, `v3-MHR ${pose} pike pressure weight`)
      }
      assert.deepEqual(v3.garmentUniforms?.poseWeights, isTuck ? [0, 1, 0, 0] : [0, 0, 1, 0],
        `v3-MHR ${pose} must activate the compiled trouser morph weights`)
      if (v3.garmentUniforms.gripAOFromSolver) {
        assert.deepEqual(v3.garmentUniforms.contactGripAO, isTuck ? [1, 1, 0, 0] : [0, 0, 1, 1],
          `v3-MHR ${pose} must activate the held grip AO channels`)
      }
    }
    const exported = exportedPoses[pose]
    if (exported) {
      const live = await page.evaluate(() => window.__UV_PROOF__.v3Palette())
      check.maxPaletteError = {}
      check.neckToRig = live.neckToRig
      for (const [key, size] of [['castBones', 376], ['capWeights', 8]]) {
        assert.equal(live[key].length, size, `v3-MHR ${pose} live ${key} length`)
        assert.equal(exported[key].length, size, `v3-MHR ${pose} exported ${key} length`)
        const maxError = Math.max(...live[key].map((value, i) => Math.abs(value - exported[key][i])))
        assert.ok(maxError <= 1e-6, `v3-MHR ${pose} live ${key} differs from the Blender pose export by ${maxError}`)
        check.maxPaletteError[key] = maxError
      }
    }
    report.poseChecks[pose] = check
  }

  report.webgl = await checkWebGL('setup')
  if (errors.length) throw new Error('Chrome reported render errors during proof setup')
  const napeCamera = [[-0.85, 0.73, 0.43], [0.01, 0.68, 0], 28]
  const smokeCameras = {
    nape: napeCamera,
    oppositeEar: [[0.91, 0.733, -0.43], [0.01, 0.683, 0], 28],
    tuckReverse: [[0.08, 0.16, -2.34], [0.06, 0.18, 0], 28],
    tuckGrip: [[1.15, 0.22, 0.27], [0.29, 0.25, 0.04], 29]
  }
  const smokeShots = {
    nape: portrait,
    oppositeEar: portrait,
    full: studio('standing', 'full'),
    portrait,
    arm: studio('standing', 'arm'),
    takeoff: studio('takeoff', 'full'),
    tuck: studio('tuck', 'tuckHero'),
    tuckSide: studio('tuck', 'tuckSide'),
    tuckReverse: studio('tuck', 'tuckSide'),
    tuckGrip: studio('tuck', 'tuckHero'),
    pikeFront: studio('pike', 'tuckHero'),
    pikeSide: studio('pike', 'tuckSide'),
    feet,
    gymStanding: standing,
    gymTuck: tuck
  }
  const selectedShots = benchOnly ? [] : smoke
    ? [...(only.size ? only : ['portrait', 'arm', 'tuck', 'feet'])].map(name => {
      if (!Object.hasOwn(smokeShots, name)) throw new Error(`Unknown diagnostic shot ${name}`)
      return [`diagnostic-${name}.png`, smokeShots[name], smokeCameras[name]]
    })
    : shots
  for (const [file, state, camera] of selectedShots) {
    const path = join(outDir, file)
    let stats
    if (state === feet) {
      stats = await captureFeet(path)
    } else {
      stats = await setState(state)
      if (camera) await page.evaluate(args => window.__UV_PROOF__.setCustomCamera(...args), camera)
      await screenshot({path})
    }
    await checkWebGL(file)
    report.shots.push({file, state, stats})
    console.log('Captured', file)
  }

  if (diagnostics) {
    const dir = resolve(diagnostics)
    await mkdir(dir, {recursive: true})
    const views = [
      ['pike-front', studio('pike', 'tuckHero')],
      ['pike-side', studio('pike', 'tuckSide')],
      ['portrait-nape', portrait, napeCamera],
      ['tuck-reverse', studio('tuck', 'tuckSide'), smokeCameras.tuckReverse],
      ['tuck-grip', studio('tuck', 'tuckHero'), smokeCameras.tuckGrip]
    ]
    for (const [name, state, camera] of views) {
      await setState(state)
      if (camera) await page.evaluate(args => window.__UV_PROOF__.setCustomCamera(...args), camera)
      await screenshot({path: join(dir, `${name}.png`)})
      await checkWebGL(name)
    }

    if (!smoke) {
      const transitionsDir = join(dir, 'transitions')
      await mkdir(transitionsDir, {recursive: true})
      const landmarks = [
        ['straight-tuck', 9], ['tuck-straight', 8],
        ['straight-pike', 13], ['pike-straight', 10],
        ['tuck-pike', 8], ['pike-tuck', 9],
        ['takeoff-tuck', 18], ['takeoff-pike', 21],
        ['straight-tuck', 17], ['straight-tuck', 20], ['straight-tuck', 22],
        ['pike-tuck', 15], ['pike-tuck', 17], ['pike-tuck', 19], ['takeoff-tuck', 26]
      ]
      report.transitionChecks = []
      for (const [id, frame] of landmarks) {
        const {stats, palette} = await page.evaluate(({id, frame}) => {
          const proof = window.__UV_PROOF__
          const stats = proof.setTransition(id, frame)
          return {stats, palette: proof.v3Palette()}
        }, {id, frame})
        checkShoulderCap(stats.v3, `${id} frame ${frame}`)
        const file = `${id}-${String(frame).padStart(2, '0')}.png`
        await screenshot({path: join(transitionsDir, file)})
        await checkWebGL(file)
        report.transitionChecks.push({id, frame, file, stats, palette})
      }
    }
  }

  const benchmarks = [
    ['benchGymStanding', standing],
    ['benchGymTuck', tuck],
    ['benchPortrait', portrait],
    ['benchV3GymStanding', standing, 'v3'],
    ['benchV3GymTuck', tuck, 'v3']
  ]
  for (const [name, state, mode = 'paired'] of only.size ? [] : benchmarks) {
    await setState(state)
    report[name] = await page.evaluate(
      ({frames, mode}) => window.__UV_PROOF__.benchmark(frames, mode),
      {frames: smoke ? 4 : 120, mode}
    )
    await checkWebGL(name)
    console.log(name, JSON.stringify(report[name]))
    if (mode === 'v3' && !smoke && !report[name].gpuTimer?.elapsed) {
      errors.push(`${name} returned no valid GPU timer samples`)
    }
  }
  report.complete = errors.length === 0
} catch (error) {
  errors.push(error.stack || String(error))
  report.complete = false
} finally {
  try {
    await writeFile(join(outDir, 'uv-proof-report.json'), JSON.stringify(report, null, 2) + '\n')
  } finally {
    await browser?.close()
    server.close()
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
