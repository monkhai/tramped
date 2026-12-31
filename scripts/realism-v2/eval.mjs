// Headless M2 Chrome Playwright visual capture, slow-motion video recorder,
// and hardware CPU/GPU benchmark suite for Realism v2 Studio (dist/realism-v2/).
import {createServer} from 'node:http'
import {mkdir, readFile, writeFile, rm} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {extname, join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const DIST_DIR = resolve(process.env.DIST_DIR ?? 'dist/realism-v2')
const OUT_DIR = resolve(process.env.OUT_DIR ?? 'scratch/realism-v2/renders')
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_PATH ?? 'playwright-core'
const ONLY = new Set((process.env.ONLY ?? '').split(',').map(s => s.trim()).filter(Boolean))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml'
}

function startStaticServer(dir) {
  return new Promise((resolveServer, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const clean = (req.url || '/').split('?')[0]
        const rel = clean === '/' ? '/index.html' : clean
        const full = join(dir, rel)
        const data = await readFile(full)
        res.writeHead(200, {
          'Content-Type': MIME[extname(full)] ?? 'application/octet-stream',
          'Cache-Control': 'no-store'
        })
        res.end(data)
      } catch {
        res.writeHead(404).end('Not found')
      }
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolveServer({server, url: `http://127.0.0.1:${server.address().port}/`})
    })
  })
}

async function importPlaywright() {
  const target = PLAYWRIGHT_PATH.startsWith('/') ? pathToFileURL(PLAYWRIGHT_PATH).href : PLAYWRIGHT_PATH
  return await import(target)
}

function runFfmpeg(args) {
  const res = spawnSync('ffmpeg', ['-y', ...args], {encoding: 'utf8'})
  if (res.status !== 0) {
    throw new Error(`ffmpeg failed (${res.status}): ${res.stderr?.slice(-600)}`)
  }
}

async function settleFrames(page, count = 4) {
  await page.evaluate(async n => {
    for (let i = 0; i < n; i++) {
      window.__REALISM_V2__.renderNow()
      await new Promise(r => requestAnimationFrame(r))
    }
  }, count)
}

async function configure(page, patch) {
  await page.evaluate(async p => {
    await window.__REALISM_V2__.setState(p)
  }, patch)
  await settleFrames(page, 4)
}

async function captureClip(page, {name, width, height, patch, startTick, stepTicks, frameCount, fps = 30}) {
  const frameDir = join(OUT_DIR, `_frames_${name}`)
  await mkdir(frameDir, {recursive: true})
  await page.setViewportSize({width, height})
  await configure(page, {...patch, mode: 'motion', tick: startTick, playing: false})
  for (let i = 0; i < frameCount; i++) {
    const tick = startTick + i * stepTicks
    await page.evaluate(async t => {
      window.__REALISM_V2__.seekTick(t)
      window.__REALISM_V2__.renderNow()
      await new Promise(r => requestAnimationFrame(r))
    }, tick)
    const file = join(frameDir, `f${String(i).padStart(4, '0')}.png`)
    await page.screenshot({path: file, type: 'png'})
  }
  const outMp4 = join(OUT_DIR, `${name}.mp4`)
  runFfmpeg([
    '-framerate', String(fps),
    '-i', join(frameDir, 'f%04d.png'),
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-crf', '20',
    '-movflags', '+faststart',
    outMp4
  ])
  await rm(frameDir, {recursive: true, force: true})
  console.log(`Captured video ${name}.mp4 (${frameCount} frames @ ${fps} fps)`)
}

async function main() {
  await mkdir(OUT_DIR, {recursive: true})
  const {chromium} = await importPlaywright()
  const {server, url} = await startStaticServer(DIST_DIR)

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    headless: true,
    args: [
      '--enable-unsafe-webgpu',
      '--use-gl=angle',
      '--use-angle=metal',
      '--enable-features=Vulkan,WebGPU',
      '--ignore-gpu-blocklist',
      '--disable-gpu-vsync'
    ]
  })

  const errors = []
  const page = await browser.newPage({viewport: {width: 1600, height: 1000}, deviceScaleFactor: 2})
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
  })

  const initUrl = `${url}?layout=quad&panes=v1,A,B,C&athlete=male&pose=standing&angle=28&optical=hero&hud=0&inspector=0&chrome=0`
  await page.goto(initUrl, {waitUntil: 'domcontentloaded'})
  await page.waitForFunction(() => Boolean(window.__REALISM_V2__?.ready), {timeout: 30000})
  await page.evaluate(() => window.__REALISM_V2__.ready)
  await settleFrames(page, 6)

  const report = {
    timestamp: new Date().toISOString(),
    gpuInfo: await page.evaluate(async () => {
      const c = document.getElementById('gl-canvas')
      const gl = c?.getContext('webgl2')
      const dbg = gl?.getExtension('WEBGL_debug_renderer_info')
      const hasWebGPU = Boolean(navigator.gpu)
      let adapterInfo = null
      if (navigator.gpu) {
        try {
          const ad = await navigator.gpu.requestAdapter()
          adapterInfo = ad?.info ? {vendor: ad.info.vendor, arch: ad.info.architecture, device: ad.info.device} : Boolean(ad)
        } catch (e) {
          adapterInfo = `error: ${e.message}`
        }
      }
      return {
        glRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER),
        hasWebGPU,
        adapterInfo
      }
    }),
    shots: [],
    scrubChecks: {},
    benchmarks: {},
    errors
  }

  const shouldRun = tag => ONLY.size === 0 || ONLY.has(tag)

  const takeShot = async (file, patch, {width = 1600, height = 1000} = {}) => {
    await page.setViewportSize({width, height})
    await configure(page, {chrome: false, inspector: false, hud: false, heatmap: 'none', ...patch})
    const outPath = join(OUT_DIR, file)
    await page.screenshot({path: outPath, type: 'png'})
    const tel = await page.evaluate(() => window.__REALISM_V2__.getTelemetry())
    report.shots.push({file, pose: tel.pose, athlete: tel.athlete, optical: tel.opticalMode, panes: tel.panes.map(p => ({id: p.theoryId, backend: p.backend, verts: p.telemetry.clothVerts, solver: p.telemetry.solverBackend ?? p.telemetry.backendUsed, sss: p.telemetry.sssActive, webgpu: p.telemetry.webgpuAvailable}))})
    console.log(`Captured ${file}`)
  }

  // -------------------------------------------------------------------------
  // 1. Clean 4-Up Comparison Plates (v1 | A | B | C)
  // -------------------------------------------------------------------------
  if (shouldRun('plates')) {
    await takeShot('01-male-standing-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
      pose: 'standing', angle: 26, pitch: 0, zoom: 1.05, offset: 0
    })

    await takeShot('02-male-tuck-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
      pose: 'tuck', angle: 42, pitch: 8, zoom: 1.15, offset: 0
    })

    await takeShot('03-male-pike-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
      pose: 'pike', angle: 44, pitch: 6, zoom: 1.12, offset: 0
    })

    await takeShot('04-male-straight-raking-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'raking', optical: 'hero',
      pose: 'straight', angle: 34, pitch: 4, zoom: 1.12, offset: 0.04
    })

    await takeShot('05-female-standing-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'female', kit: 'sofia-2022', lighting: 'birmingham', optical: 'hero',
      pose: 'standing', angle: 24, pitch: 0, zoom: 1.05, offset: 0
    })

    await takeShot('06-female-tuck-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'female', kit: 'pamplona-2025', lighting: 'birmingham', optical: 'hero',
      pose: 'tuck', angle: 46, pitch: 6, zoom: 1.15, offset: 0
    })

    // Macro Close-Ups (clean comparison of skin/head/muscles/cloth/grip)
    await takeShot('07-macro-head-neck-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'raking', optical: 'hero',
      bookmark: 'head-neck'
    })

    await takeShot('08-macro-shoulder-arm-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'raking', optical: 'hero',
      bookmark: 'shoulder-overhead'
    })

    await takeShot('09-macro-trousers-cuff-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'raking', optical: 'hero',
      bookmark: 'trousers-cuff'
    })

    await takeShot('10-macro-shin-grip-quad.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
      bookmark: 'shin-grip'
    })

    await takeShot('11-macro-female-leg-leotard.png', {
      mode: 'turntable', layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
      athlete: 'female', kit: 'sofia-2022', lighting: 'raking', optical: 'hero',
      bookmark: 'female-leg'
    })

    // Parity vs Hero Delta-SSS comparison (Theory B Parity vs Theory C Hero close-up)
    await takeShot('12-parity-vs-hero-sss.png', {
      mode: 'turntable', layout: 'side-by-side', panes: ['v1', 'C'],
      athlete: 'female', kit: 'sofia-2022', lighting: 'raking', optical: 'hero',
      pose: 'standing', angle: 28, pitch: 4, zoom: 2.35, offset: 0.28
    }, {width: 1400, height: 860})

    // Theory D (Real WebGPU Compute-Once + WGSL Cloth + Neural PSD) vs Theory B (WebGL2 XPBD)
    await takeShot('13-theory-b-vs-d-webgpu.png', {
      mode: 'turntable', layout: 'side-by-side', panes: ['B', 'D'],
      athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
      pose: 'standing', angle: 28, pitch: 0, zoom: 1.05, offset: 0, hud: true
    }, {width: 1500, height: 900})

    await takeShot('14-theory-d-webgpu-tuck.png', {
      mode: 'turntable', layout: 'side-by-side', panes: ['v1', 'D'],
      athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
      pose: 'tuck', angle: 42, pitch: 6, zoom: 1.15, offset: 0, hud: true
    }, {width: 1500, height: 900})

    // Diagnostic Heatmaps on B & C (strain & Delta-SSS crop box)
    await takeShot('15-diag-strain-and-sss.png', {
      mode: 'turntable', layout: 'side-by-side', panes: ['B', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
      pose: 'tuck', angle: 42, pitch: 6, zoom: 1.25, offset: 0, heatmap: 'strain', hud: true
    }, {width: 1500, height: 860})

    await takeShot('16-diag-sss-crop-box.png', {
      mode: 'turntable', layout: 'side-by-side', panes: ['A', 'C'],
      athlete: 'male', kit: 'gym', lighting: 'raking', optical: 'hero',
      bookmark: 'head-neck', heatmap: 'sss', hud: true
    }, {width: 1400, height: 820})
  }

  // -------------------------------------------------------------------------
  // 2. Motion Lab Slow-Motion Comparison Videos (0.25x @ 30fps)
  // -------------------------------------------------------------------------
  if (shouldRun('videos')) {
    // Clip 1: 4-Up Quad (v1 | A | B | C) on 52.7G sixMetreLateTuck (0G float -> bed bottom-out -> rebound)
    await captureClip(page, {
      name: 'clip-bounce-52g-quad',
      width: 1280, height: 800,
      patch: {
        layout: 'quad', panes: ['v1', 'A', 'B', 'C'],
        athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
        take: 'sixMetreLateTuck', angle: 76, pitch: 4, zoom: 1.05, offset: 0,
        chrome: false, inspector: false, hud: true, heatmap: 'none'
      },
      startTick: 40, stepTicks: 2, frameCount: 160, fps: 30
    })

    // Clip 2: 2-Up Side-by-Side (v1 vs Theory B) on strongTripleTuck + shin grip whip
    await captureClip(page, {
      name: 'clip-tuck-grip-v1-vs-B',
      width: 1280, height: 720,
      patch: {
        layout: 'side-by-side', panes: ['v1', 'B'],
        athlete: 'male', kit: 'gym', lighting: 'raking', optical: 'hero',
        take: 'strongTripleTuck', angle: 54, pitch: 6, zoom: 1.18, offset: 0,
        chrome: false, inspector: false, hud: true, heatmap: 'none'
      },
      startTick: 20, stepTicks: 2, frameCount: 140, fps: 30
    })
  }

  // -------------------------------------------------------------------------
  // 3. Hardware Single-Pane Benchmarks & Scrub-Order Invariance Checks
  // -------------------------------------------------------------------------
  if (shouldRun('bench')) {
    await page.setViewportSize({width: 1280, height: 720})
    for (const id of ['v1', 'A', 'B', 'C', 'D']) {
      await configure(page, {
        mode: 'motion', layout: 'single', panes: [id],
        athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
        take: 'sixMetreLateTuck', tick: 120, angle: 72, pitch: 4, zoom: 1.0, offset: 0,
        chrome: false, inspector: false, hud: false, heatmap: 'none'
      })
      const benchWide = await page.evaluate(() => window.__REALISM_V2__.benchmarkFrames(90))

      // Close-up benchmark (activates Cropped Delta-SSS in C & close glints)
      await configure(page, {
        mode: 'motion', layout: 'single', panes: [id],
        athlete: 'male', kit: 'gym', lighting: 'birmingham', optical: 'hero',
        take: 'strongTripleTuck', tick: 90, angle: 44, pitch: 4, zoom: 2.2, offset: 0.12,
        chrome: false, inspector: false, hud: false, heatmap: 'none'
      })
      const benchClose = await page.evaluate(() => window.__REALISM_V2__.benchmarkFrames(75))

      report.benchmarks[id] = {
        wide: {
          fps: +benchWide.fps.toFixed(1),
          avgCpuMs: +benchWide.avgCpuMs.toFixed(2),
          p95CpuMs: +benchWide.p95CpuMs.toFixed(2),
          avgGpuMs: benchWide.avgGpuMs != null ? +benchWide.avgGpuMs.toFixed(2) : null,
          telemetry: benchWide.panes[0]?.telemetry ?? {}
        },
        close: {
          fps: +benchClose.fps.toFixed(1),
          avgCpuMs: +benchClose.avgCpuMs.toFixed(2),
          p95CpuMs: +benchClose.p95CpuMs.toFixed(2),
          avgGpuMs: benchClose.avgGpuMs != null ? +benchClose.avgGpuMs.toFixed(2) : null,
          telemetry: benchClose.panes[0]?.telemetry ?? {}
        }
      }
      console.log(`Bench ${id}: Wide CPU=${report.benchmarks[id].wide.avgCpuMs}ms GPU=${report.benchmarks[id].wide.avgGpuMs}ms | Close CPU=${report.benchmarks[id].close.avgCpuMs}ms GPU=${report.benchmarks[id].close.avgGpuMs}ms`)
    }

    // Scrub invariance verification on Theory B
    await configure(page, {
      mode: 'motion', layout: 'single', panes: ['B'],
      athlete: 'male', take: 'sixMetreLateTuck', tick: 160,
      chrome: false, inspector: false, hud: false
    })
    report.scrubChecks.B = await page.evaluate(() => window.__REALISM_V2__.verifyScrubInvariance())
  }

  await writeFile(join(OUT_DIR, 'eval-report.json'), JSON.stringify(report, null, 2))
  console.log(`Done! Console/page errors: ${errors.length}`)
  if (errors.length) console.log(errors.join('\n'))

  await browser.close()
  server.close()
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
