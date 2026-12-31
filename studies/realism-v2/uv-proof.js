import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {poses, standing} from '../../web/flight.js'
import {createTrampoline, TRAMPOLINE} from '../../studies/trampoline/model.js'
import {createGym} from '../../web/gym.js'
import {castRig} from '../../web/visuals/rig.js'
import {appearance} from '../../web/visuals/appearance.js'
import {fitLeotard} from '../../web/arenas/fabric.js'
import {gym as gymArena} from '../../web/arenas/catalog.js'
import {lighting as v1Lighting} from '../../web/visuals/athlete.js'
import {setBaselineLighting} from './theories/shared-env.js'
import {createMHRV2Gymnast} from './mhr-v2-loader.js'

const POSE_MAP = {
  standing,
  takeoff: poses.takeoff,
  straight: poses.straight,
  tuck: poses.tuck,
  pike: poses.pike,
  straddle: poses.straddle
}

const CAM_PRESETS = {
  full: {eye: [2.75, 0.25, 1.35], target: [0.0, -0.02, 0.0], fov: 36},
  portrait: {eye: [1.14, 0.61, 0.48], target: [0.0, 0.52, 0.0], fov: 33},
  arm: {eye: [0.92, 0.36, 0.68], target: [0.02, 0.28, 0.20], fov: 31},
  trousers: {eye: [1.75, -0.35, 0.85], target: [0.0, -0.38, 0.0], fov: 34},
  tuckHero: {eye: [1.55, 0.12, 1.15], target: [0.0, 0.02, 0.0], fov: 36},
  gymFlight: {eye: [0.0, 2.35, 5.45], target: [0.0, 2.15, 0.0], fov: 37},
  gymStanding: {eye: [1.55, 2.10, 3.05], target: [0.0, 1.92, 0.0], fov: 36}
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
  return g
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
  const person = new THREE.Group()

  if (kind === 'v1') {
    rig = castRig('male')
    body = await appearance('male')
    const dress = fitLeotard(rig)
    fitted = body.fit(rig, () => frame)
    dress(gymArena)
    setBaselineLighting(body, 'gym')
    body.balance(scene)
    person.add(rig.root)
  } else {
    const res = await createMHRV2Gymnast('./mhr-v2-assets', () => frame)
    rig = res.rig
    body = res.body
    fitted = res.fitted
    setBaselineLighting(body, 'gym')
    body.balance(scene)
    person.add(rig.root)
  }
  scene.add(person)

  const bedShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 2.2),
    new THREE.ShadowMaterial({opacity: 0.30})
  )
  bedShadow.rotation.x = -Math.PI / 2
  bedShadow.position.y = TRAMPOLINE.height + 0.008
  bedShadow.receiveShadow = true
  gymGroup.add(bedShadow)

  let currentMode = initialSceneMode
  let currentPose = 'standing'

  function applyMode(mode) {
    currentMode = mode
    const isGym = mode === 'gym'
    gymGroup.visible = isGym
    studioBackdrop.visible = !isGym
    scene.background = new THREE.Color(isGym ? 0xf3e8d9 : 0xede6de)
    updatePlacement()
  }

  function updatePlacement() {
    if (currentMode === 'gym') {
      if (currentPose === 'tuck' || currentPose === 'pike') {
        person.position.set(0, TRAMPOLINE.height + 1.55, 0)
        person.rotation.set(0, 0, currentPose === 'tuck' ? 2.02 : -0.18, 'ZYX')
      } else {
        person.position.set(0, TRAMPOLINE.height + 0.955, 0)
        person.rotation.set(0, Math.PI * 0.16, 0)
      }
    } else {
      person.position.set(0, 0, 0)
      person.rotation.set(0, 0, 0)
    }
    person.updateMatrixWorld(true)
    aimLight(person.position)
  }

  function setPose(name) {
    currentPose = name
    const p = POSE_MAP[name] || standing
    frame = {state: {pose: p, t: 0, phase: 'air'}, fitted: rig.applyPose(p)}
    fitted.apply()
    updatePlacement()
  }

  function setCamera(presetName) {
    const c = CAM_PRESETS[presetName] || CAM_PRESETS.full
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
        textures: renderer.info.memory.textures
      }
    }
  }
}

async function boot() {
  const cLeft = document.getElementById('canvas-v1')
  const cRight = document.getElementById('canvas-uv')
  const statusEl = document.getElementById('status')
  const statsV1 = document.getElementById('stats-v1')
  const statsUV = document.getElementById('stats-uv')

  statusEl.textContent = 'Loading v1 & MHR-Anchored Photoreal v2…'
  const [paneV1, paneV2] = await Promise.all([
    createPane(cLeft, 'v1', 'studio'),
    createPane(cRight, 'v2', 'studio')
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
  paneV1.controls.addEventListener('change', () => syncFrom(paneV1, paneV2))
  paneV2.controls.addEventListener('change', () => syncFrom(paneV2, paneV1))

  const selScene = document.getElementById('sel-scene')
  const selPose = document.getElementById('sel-pose')
  const selCam = document.getElementById('sel-cam')

  function setAll({sceneMode, pose, cam} = {}) {
    if (sceneMode) {
      selScene.value = sceneMode
      paneV1.applyMode(sceneMode)
      paneV2.applyMode(sceneMode)
    }
    if (pose) {
      selPose.value = pose
      paneV1.setPose(pose)
      paneV2.setPose(pose)
    }
    if (cam) {
      selCam.value = cam
      paneV1.setCamera(cam)
      paneV2.setCamera(cam)
    }
    paneV1.resize()
    paneV2.resize()
    const ms1 = paneV1.render()
    const ms2 = paneV2.render()
    const s1 = paneV1.getStats()
    const s2 = paneV2.getStats()
    statsV1.textContent = `${s1.drawCalls} draws · ${(s1.triangles / 1000).toFixed(0)}k tris · ${ms1.toFixed(1)} ms`
    statsUV.textContent = `${s2.drawCalls} draws · ${(s2.triangles / 1000).toFixed(0)}k tris · ${ms2.toFixed(1)} ms`
  }

  selScene.addEventListener('change', () => {
    const m = selScene.value
    setAll({sceneMode: m, cam: m === 'gym' ? (selPose.value === 'tuck' ? 'gymFlight' : 'gymStanding') : 'full'})
  })
  selPose.addEventListener('change', () => {
    const p = selPose.value
    const cam =
      selScene.value === 'gym'
        ? p === 'tuck' || p === 'pike'
          ? 'gymFlight'
          : 'gymStanding'
        : p === 'tuck' || p === 'pike'
          ? 'tuckHero'
          : selCam.value
    setAll({pose: p, cam})
  })
  selCam.addEventListener('change', () => setAll({cam: selCam.value}))
  window.addEventListener('resize', () => {
    paneV1.resize()
    paneV2.resize()
  })

  function tick() {
    paneV1.render()
    paneV2.render()
    requestAnimationFrame(tick)
  }
  setAll({sceneMode: 'studio', pose: 'standing', cam: 'full'})
  statusEl.textContent = 'Ready · MHR-Anchored Photoreal v2 (same male.bin rig, shapes & gym lighting)'
  requestAnimationFrame(tick)

  window.__UV_PROOF__ = {
    ready: true,
    setState(opts) {
      setAll(opts)
      paneV1.render()
      paneV2.render()
      return {v1: paneV1.getStats(), uv: paneV2.getStats()}
    },
    setCustomCamera(eye, target, fov = 36) {
      for (const pane of [paneV1, paneV2]) {
        pane.camera.fov = fov
        pane.camera.updateProjectionMatrix()
        pane.camera.position.set(...eye)
        pane.controls.target.set(...target)
        pane.controls.update()
        pane.render()
      }
    },
    async benchmark(frames = 60) {
      const tV1 = []
      const tUV = []
      for (let i = 0; i < frames; i++) {
        tV1.push(paneV1.render())
        tUV.push(paneV2.render())
        await new Promise((r) => requestAnimationFrame(r))
      }
      const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length
      return {
        v1AvgMs: +avg(tV1).toFixed(2),
        uvAvgMs: +avg(tUV).toFixed(2),
        v1: paneV1.getStats(),
        uv: paneV2.getStats()
      }
    }
  }
}

boot().catch((err) => {
  console.error(err)
  const el = document.getElementById('status')
  if (el) el.textContent = 'Error: ' + err.message
})
