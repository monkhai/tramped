import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {poses, standing} from '../../web/flight.js'
import {makeClip, sample} from '../../transition/motion.js'
import {createTrampoline} from '../trampoline/model.js'
import {createGym} from '../../web/gym.js'
import {castRig} from '../../web/visuals/rig.js'
import {appearance} from '../../web/visuals/appearance.js'
import {fitLeotard} from '../../web/arenas/fabric.js'
import {gym as gymArena} from '../../web/arenas/catalog.js'
import {lighting as v1Lighting} from '../../web/visuals/athlete.js'
import {setBaselineLighting} from './theories/shared-env.js'
import {createMHRV3Gymnast} from './mhr-v3/loader.js'

const POSE_MAP = {
  standing,
  takeoff: poses.takeoff,
  straight: poses.straight,
  tuck: poses.tuck,
  pike: poses.pike,
  straddle: {...poses.straight, hip: 66, hipSide: 57, shoulder: 68, spread: 42}
}

// The gymnast faces +X. Side checks look along Z to expose the gaps
// through the flexed hips, knees and ankles at the same scale in both panes.
const CAM_PRESETS = {
  full: {eye: [2.86, 0.26, 1.49], target: [0, -0.035, 0], fov: 36},
  takeoff: {eye: [3.74, 0.24, 1.95], target: [0, 0.09, 0], fov: 36},
  portrait: {eye: [0.91, 0.733, 0.43], target: [0.01, 0.683, 0], fov: 28},
  arm: {eye: [1.03, 0.24, 1.51], target: [0.06, 0.20, 0.17], fov: 30},
  trousers: {eye: [1.75, -0.35, 0.85], target: [0, -0.38, 0], fov: 34},
  tuckHero: {eye: [2.23, 0.498, 0.90], target: [0.04, 0.168, 0], fov: 28},
  tuckSide: {eye: [0.08, 0.16, 2.34], target: [0.06, 0.18, 0], fov: 28},
  pikeFront: {eye: [2.42, 0.49, 0.95], target: [0.36, 0.17, 0], fov: 28},
  pikeSide: {eye: [0.47, 0.17, 3.18], target: [0.47, 0.17, 0], fov: 28},
  feet: {eye: [0.338, -0.82, 0.648], target: [0.055, -0.855, 0], fov: 26},
  feetPointed: {eye: [0.389, -1.021, 0.969], target: [0.015, -0.904, 0], fov: 25},
  gymStanding: {eye: [1.9, 1.47, 3.52], target: [0.0, 0.73, 0.0], fov: 34},
  gymFlight: {eye: [0.617, 1.39, 5.025], target: [-0.18, 0.88, 0], fov: 31}
}

function getPoseState(pose, name) {
  if (name === 'standing') {
    return {pose, t: 0, phase: 'ready', stance: true, planted: true, airY: 0}
  }
  return {pose, t: 0, phase: 'air', airY: 3.0, clearance: 1.2}
}

function standingBodySoles(rig) {
  const {geometry, userData: {cast}} = rig.castSurface
  const position = geometry.getAttribute('position')
  const point = new THREE.Vector3()
  const lowest = [Infinity, Infinity]
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) >= -0.8) continue
    cast.point(geometry, i, point)
    const side = Number(point.z < 0)
    lowest[side] = Math.min(lowest[side], point.y)
  }
  return lowest
}

function buildStudioBackdrop(scene) {
  const g = new THREE.Group()
  g.name = 'StudioBackdrop'
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 48),
    new THREE.ShadowMaterial({opacity: 0.24})
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.945
  floor.receiveShadow = true
  g.add(floor)
  scene.add(g)
  return {group: g, floor}
}

async function createPane(canvas, kind, initialSceneMode) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  // Tramped's exact shipped renderer default: NoToneMapping (recordedColour runs once inside materials!)
  renderer.toneMapping = THREE.NoToneMapping

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, 1, 0.08, 90)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = false

  // Real Tramped gym + trampoline venue
  const gymRoot = createGym()
  const trampoline = createTrampoline()
  const gymGroup = new THREE.Group()
  gymGroup.add(gymRoot, trampoline.root)
  scene.add(gymGroup)

  const studioBackdrop = buildStudioBackdrop(scene)

  // EXACT IDENTICAL Tramped gym lighting on BOTH panes (zero saturation or exposure drift!)
  const aimLight = v1Lighting(scene, renderer, true)

  let rig = null
  let body = null
  let fitted = null
  let frame = null
  let applyDisplayPose
  let standingSoleHeights
  let sockPointed
  let garmentUniforms
  let skinPressure
  let soleHeights
  const person = new THREE.Group()

  if (kind === 'v1') {
    rig = castRig('male')
    body = await appearance('male')
    const dress = fitLeotard(rig)
    fitted = body.fit(rig, () => frame)
    dress(gymArena)
    applyDisplayPose = pose => rig.applyPose(pose)
    standingSoleHeights = () => standingBodySoles(rig)
  } else {
    ({rig, body, fitted, applyDisplayPose, standingSoleHeights, sockPointed, garmentUniforms, skinPressure} =
      await createMHRV3Gymnast('./mhr-v3-assets', () => frame))
  }
  person.add(rig.root)
  scene.add(person)

  let currentMode = initialSceneMode
  let currentPose = 'standing'

  function applyMode(mode) {
    currentMode = mode
    const isGym = mode === 'gym'
    gymGroup.visible = isGym
    studioBackdrop.group.visible = !isGym
    setBaselineLighting(body, 'gym')
    body.balance(scene)
    scene.background = new THREE.Color(isGym ? 0xf3e8d9 : 0xede6de)
    updatePlacement()
  }

  function updatePlacement() {
    if (currentMode === 'gym') {
      if (currentPose === 'tuck' || currentPose === 'pike') {
        const tucked = currentPose === 'tuck'
        person.position.set(0, trampoline.heightAt(0, 0) + (tucked ? 1.64 : 1.55), 0)
        person.rotation.set(0, 0, tucked ? 2.32 : -0.18, 'ZYX')
        if (tucked) {
          person.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(50))
        }
      } else {
        const elevation = currentPose === 'standing' ? -Math.min(...(soleHeights ?? [-0.947])) : 1.55
        person.position.set(0, trampoline.heightAt(0, 0) + elevation, 0)
        person.rotation.set(0, THREE.MathUtils.degToRad(13), 0)
      }
    } else {
      studioBackdrop.floor.position.y = currentPose === 'standing'
        ? Math.min(...(soleHeights ?? [-0.947])) - 0.001
        : -1.45
      person.position.set(0, 0, 0)
      person.rotation.set(0, 0, 0)
    }
    person.updateMatrixWorld(true)
    aimLight(person.position)
  }

  function setPose(name, pose = POSE_MAP[name] || standing) {
    currentPose = name
    const state = getPoseState(pose, name)
    frame = {state, fitted: applyDisplayPose(pose, state)}
    fitted.apply()
    if (name === 'standing' && !soleHeights) {
      soleHeights = standingSoleHeights()
      if (!soleHeights.every(Number.isFinite)) throw new Error(`Could not find both ${kind} standing soles`)
    }
    updatePlacement()
  }

  function setCamera(presetName) {
    let cameraName = presetName
    if (presetName === 'full' && currentPose === 'takeoff') cameraName = 'takeoff'
    if (presetName === 'feet' && currentPose !== 'standing') cameraName = 'feetPointed'
    if (presetName === 'tuckHero' && currentPose === 'pike') cameraName = 'pikeFront'
    if (presetName === 'tuckSide' && currentPose === 'pike') cameraName = 'pikeSide'
    const c = CAM_PRESETS[cameraName] || CAM_PRESETS.full
    camera.fov = c.fov
    camera.updateProjectionMatrix()
    const base =
      currentMode === 'gym' && presetName !== 'gymFlight' && presetName !== 'gymStanding'
        ? person.position
        : new THREE.Vector3(0, 0, 0)
    camera.position.set(c.eye[0] + base.x, c.eye[1] + base.y, c.eye[2] + base.z)
    controls.target.set(c.target[0] + base.x, c.target[1] + base.y, c.target[2] + base.z)
    controls.update()
  }

  function resize() {
    const rect = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width))
    const h = Math.max(1, Math.round(rect.height))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }

  function render() {
    const t0 = performance.now()
    renderer.render(scene, camera)
    return performance.now() - t0
  }

  applyMode(initialSceneMode)
  setPose('standing')
  setCamera(initialSceneMode === 'gym' ? 'gymStanding' : 'full')
  resize()

  return {
    kind,
    renderer,
    scene,
    camera,
    controls,
    rig,
    person,
    applyMode,
    setPose,
    setCamera,
    resize,
    render,
    getStats() {
      return {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        toePoint: rig.castSurface.userData.cast.toePoint.value,
        ...(sockPointed ? {sockPointed: sockPointed()} : {}),
        ...(garmentUniforms ? {garmentUniforms: garmentUniforms()} : {}),
        ...(skinPressure ? {skinPressure: skinPressure()} : {}),
        ...(currentMode === 'gym' && currentPose === 'standing' ? {
          soleAboveBedMm: soleHeights.map(y => +((person.position.y + y - trampoline.heightAt(0, 0)) * 1000).toFixed(3))
        } : {})
      }
    }
  }
}

async function boot() {
  const cLeft = document.getElementById('canvas-v1')
  const cRight = document.getElementById('canvas-uv')
  const statusEl = document.getElementById('status')
  const statsV1 = document.getElementById('stats-v1')
  const statsV3 = document.getElementById('stats-uv')

  statusEl.textContent = 'Loading v1 and MHR-v3…'
  const [paneV1, paneV3] = await Promise.all([
    createPane(cLeft, 'v1', 'studio'),
    createPane(cRight, 'v3-MHR', 'studio')
  ])

  let syncing = false
  function syncFrom(src, dst) {
    if (syncing) return
    syncing = true
    dst.camera.position.copy(src.camera.position)
    dst.controls.target.copy(src.controls.target)
    dst.camera.fov = src.camera.fov
    dst.camera.updateProjectionMatrix()
    dst.controls.update()
    syncing = false
  }
  paneV1.controls.addEventListener('change', () => syncFrom(paneV1, paneV3))
  paneV3.controls.addEventListener('change', () => syncFrom(paneV3, paneV1))

  const selScene = document.getElementById('sel-scene')
  const selPose = document.getElementById('sel-pose')
  const selCam = document.getElementById('sel-cam')

  function setAll({sceneMode, pose, cam, displayPose} = {}) {
    if (sceneMode) {
      selScene.value = sceneMode
      paneV1.applyMode(sceneMode)
      paneV3.applyMode(sceneMode)
    }
    if (pose) {
      selPose.value = pose
      paneV1.setPose(pose, displayPose)
      paneV3.setPose(pose, displayPose)
    }
    if (cam) selCam.value = cam
    if (cam || pose || sceneMode) {
      paneV1.setCamera(selCam.value)
      paneV3.setCamera(selCam.value)
    }
    paneV1.resize()
    paneV3.resize()
    paneV1.render()
    paneV3.render()
    const s1 = paneV1.getStats()
    const s2 = paneV3.getStats()
    statsV1.textContent = `${s1.drawCalls} draws · ${(s1.triangles / 1000).toFixed(0)}k tris`
    statsV3.textContent = `${s2.drawCalls} draws · ${(s2.triangles / 1000).toFixed(0)}k tris`
  }

  selScene.addEventListener('change', () => {
    const sceneMode = selScene.value
    const gymCamera = selPose.value === 'standing' ? 'gymStanding' : 'gymFlight'
    setAll({sceneMode, cam: sceneMode === 'gym' ? gymCamera : 'full'})
  })
  selPose.addEventListener('change', () => {
    const p = selPose.value
    const cam =
      selScene.value === 'gym'
        ? p === 'standing' ? 'gymStanding' : 'gymFlight'
        : selCam.value === 'feet' || selCam.value === 'tuckSide'
          ? selCam.value
          : p === 'tuck' || p === 'pike' ? 'tuckHero' : 'full'
    setAll({pose: p, cam})
  })
  selCam.addEventListener('change', () => setAll({cam: selCam.value}))
  window.addEventListener('resize', () => {
    paneV1.resize()
    paneV3.resize()
  })

  const stats = () => ({v1: paneV1.getStats(), v3: paneV3.getStats()})
  let benchmarking = false

  function tick() {
    if (!benchmarking) {
      paneV1.render()
      paneV3.render()
    }
    requestAnimationFrame(tick)
  }
  setAll({sceneMode: 'studio', pose: 'standing', cam: 'full'})
  statusEl.textContent = 'Ready'
  requestAnimationFrame(tick)

  window.__UV_PROOF__ = {
    ready: true,
    setState(opts) {
      statusEl.textContent = 'Ready'
      setAll(opts)
      return stats()
    },
    setTransition(id, number) {
      const clip = makeClip(id, poses)
      const displayPose = sample(clip, number)
      const pose = id.startsWith('takeoff') ? 'takeoff' : 'straight'
      setAll({sceneMode: 'studio', pose, cam: 'full', displayPose})
      statusEl.textContent = `${id.replace('-', ' → ')} · frame ${number} of ${clip.frames}`
      return stats()
    },
    v3Palette() {
      const {root, joints, castSurface} = paneV3.rig
      const {uniform, capWeights} = castSurface.userData.cast
      const neckToRig = root.matrixWorld.clone().invert().multiply(joints.neck.matrixWorld)
      return {
        castBones: Array.from(uniform.value),
        capWeights: Array.from(capWeights.value),
        neckToRig: neckToRig.toArray()
      }
    },
    webgl() {
      return [paneV1, paneV3].map(({kind, renderer}) => {
        const gl = renderer.getContext()
        const debug = gl.getExtension('WEBGL_debug_renderer_info')
        const errors = []
        if (!gl.isContextLost()) {
          for (let code = gl.getError(); code !== gl.NO_ERROR; code = gl.getError()) errors.push(code)
        }
        return {
          kind,
          gpu: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
          contextLost: gl.isContextLost(),
          errors
        }
      })
    },
    setCustomCamera(eye, target, fov = 36) {
      for (const pane of [paneV1, paneV3]) {
        pane.camera.fov = fov
        pane.camera.updateProjectionMatrix()
        pane.camera.position.set(...eye)
        pane.controls.target.set(...target)
        pane.controls.update()
        pane.render()
      }
    },
    async benchmark(frames = 120, mode = 'paired') {
      if (benchmarking) throw new Error('A benchmark is already running')
      if (!Number.isInteger(frames) || frames < 2) throw new Error('Benchmark needs at least two frames')
      if (mode !== 'paired' && mode !== 'v3') throw new Error('Unknown benchmark pane mode')
      benchmarking = true
      const isolated = mode === 'v3'
      const panes = isolated ? {v3: paneV3} : {v1: paneV1, v3: paneV3}
      const entries = Object.entries(panes)
      const contexts = entries.map(([, pane]) => pane.renderer.getContext())
      const timerContext = isolated ? contexts[0] : null
      const timer = timerContext?.getExtension('EXT_disjoint_timer_query_webgl2')
      const queries = []
      const gpuElapsed = []
      let gpuDisjoint = false
      const previousVisibility = cLeft.style.visibility
      if (isolated) cLeft.style.visibility = 'hidden'

      const channel = new MessageChannel()
      const yieldTask = () => new Promise(resolve => {
        channel.port1.onmessage = resolve
        channel.port2.postMessage(null)
      })
      const budgetMs = 1000 / 120
      const submission = Object.fromEntries(entries.map(([key]) => [key, []]))
      const completion = [], submissions = []
      const renderPanes = async (measure = false) => {
        const query = measure && timer ? timerContext.createQuery() : null
        if (query) {
          queries.push(query)
          timerContext.beginQuery(timer.TIME_ELAPSED_EXT, query)
        }
        try {
          for (const [key, pane] of entries) {
            const ms = pane.render()
            if (measure) submission[key].push(ms)
          }
        } finally {
          if (query) timerContext.endQuery(timer.TIME_ELAPSED_EXT)
        }

        const fences = contexts.map(gl => {
          const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
          gl.flush()
          return fence
        })
        try {
          const timeout = performance.now() + 5000
          // Wait for every active context. This measures deadline through
          // GPU completion, including queue and fence observation overhead.
          while (true) {
            const states = contexts.map((gl, i) => gl.clientWaitSync(fences[i], 0, 0))
            if (states.some((state, i) => state === contexts[i].WAIT_FAILED)) {
              throw new Error('WebGL GPU fence wait failed')
            }
            if (states.every((state, i) => state !== contexts[i].TIMEOUT_EXPIRED)) return
            if (performance.now() > timeout) throw new Error('WebGL GPU fence timed out')
            await yieldTask()
          }
        } finally {
          contexts.forEach((gl, i) => gl.deleteSync(fences[i]))
        }
      }

      try {
        for (let i = 0; i < 8; i++) await renderPanes()
        const start = performance.now()
        for (let i = 0; i < frames; i++) {
          const target = start + i * budgetMs
          const delay = target - performance.now()
          if (delay >= 2) await new Promise(resolve => setTimeout(resolve, Math.floor(delay - 1)))
          while (performance.now() < target) await yieldTask()
          submissions.push(performance.now())
          await renderPanes(true)
          completion.push(performance.now() - target)
        }
        if (timer) {
          gpuDisjoint = timerContext.getParameter(timer.GPU_DISJOINT_EXT)
          if (!gpuDisjoint) {
            for (const query of queries) {
              if (timerContext.getQueryParameter(query, timerContext.QUERY_RESULT_AVAILABLE)) {
                const ns = timerContext.getQueryParameter(query, timerContext.QUERY_RESULT)
                if (ns > 0) gpuElapsed.push(ns / 1e6)
              }
            }
          }
        }
      } finally {
        for (const query of queries) timerContext.deleteQuery(query)
        channel.port1.close()
        channel.port2.close()
        cLeft.style.visibility = previousVisibility
        benchmarking = false
      }

      const summary = values => {
        const sorted = [...values].sort((a, b) => a - b)
        const avg = values.reduce((sum, ms) => sum + ms, 0) / values.length
        return {
          avgMs: +avg.toFixed(3),
          medianMs: +sorted[Math.floor((sorted.length - 1) * 0.5)].toFixed(3),
          p95Ms: +sorted[Math.floor((sorted.length - 1) * 0.95)].toFixed(3)
        }
      }
      const intervals = submissions.slice(1).map((time, i) => time - submissions[i])
      const elapsed = submissions.at(-1) - submissions[0]
      const drawingBuffers = Object.fromEntries(entries.map(([key], i) => [
        key, [contexts[i].drawingBufferWidth, contexts[i].drawingBufferHeight]
      ]))
      return {
        frames,
        mode,
        targetHz: 120,
        drawingBuffers,
        observedSubmissionHz: +(1000 * (frames - 1) / elapsed).toFixed(1),
        submissionInterval: summary(intervals),
        deadlineToGpuCompletion: summary(completion),
        overBudgetFrames: completion.filter(ms => ms > budgetMs).length,
        renderSubmission: Object.fromEntries(entries.map(([key]) => [key, summary(submission[key])])),
        ...(isolated ? {
          gpuTimer: {
            available: Boolean(timer),
            disjoint: gpuDisjoint,
            samples: gpuElapsed.length,
            elapsed: gpuElapsed.length ? summary(gpuElapsed) : null
          }
        } : {}),
        ...Object.fromEntries(entries.map(([key, pane]) => [key, pane.getStats()]))
      }
    }
  }
}

boot().catch((err) => {
  console.error(err)
  window.__UV_PROOF__ = {ready: false, error: err.message}
  const el = document.getElementById('status')
  if (el) el.textContent = 'Error: ' + err.message
})
