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
import {createUVPhotorealGymnast, createPhotorealEnvMap} from './uv-proof-loader.js'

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
  portrait: {eye: [1.18, 0.62, 0.52], target: [0.0, 0.50, 0.0], fov: 34},
  arm: {eye: [0.95, 0.34, 0.72], target: [0.02, 0.26, 0.22], fov: 32},
  trousers: {eye: [1.75, -0.35, 0.85], target: [0.0, -0.38, 0.0], fov: 34},
  tuckHero: {eye: [1.55, 0.12, 1.15], target: [0.0, 0.02, 0.0], fov: 36},
  gymFlight: {eye: [0.0, 2.35, 5.45], target: [0.0, 2.15, 0.0], fov: 37},
  gymStanding: {eye: [1.55, 2.10, 3.05], target: [0.0, 1.92, 0.0], fov: 36}
}

function buildStudioBackdrop(scene) {
  const g = new THREE.Group()
  g.name = 'StudioBackdrop'
  // Subtle warm studio floor receiving crisp soft contact shadow
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 48),
    new THREE.ShadowMaterial({opacity: 0.26})
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.945
  floor.receiveShadow = true
  g.add(floor)
  scene.add(g)
  return g
}

function setupPhotorealLights(scene, mode) {
  const group = new THREE.Group()
  group.name = 'PhotorealLights'

  const hemi = new THREE.HemisphereLight(
    mode === 'gym' ? 0xf5f8ff : 0xfff8f0,
    mode === 'gym' ? 0x996040 : 0x947e68,
    mode === 'gym' ? 0.34 : 0.28
  )
  group.add(hemi)

  // Tight 2048x2048 character-tracking key directional light -> crisp photographic shadows & rich contrast!
  const key = new THREE.DirectionalLight(0xfff5e8, mode === 'gym' ? 2.15 : 2.25)
  key.position.set(2.8, 4.2, 2.2)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.near = 0.5
  key.shadow.camera.far = 14.0
  const span = 1.35
  key.shadow.camera.left = -span
  key.shadow.camera.right = span
  key.shadow.camera.top = span
  key.shadow.camera.bottom = -span
  key.shadow.bias = -0.00035
  key.shadow.normalBias = 0.009
  key.shadow.radius = 2.4
  group.add(key)
  group.add(key.target)

  // Crisp cool-white rim light separating dark hair curls, ears, shoulders & satin from background
  const rim = new THREE.DirectionalLight(0xdcebff, mode === 'gym' ? 1.10 : 1.15)
  rim.position.set(-2.6, 3.0, -2.0)
  group.add(rim)

  // Subtle warm bounce fill (keeps shadows rich and sculptural!)
  const fill = new THREE.DirectionalLight(mode === 'gym' ? 0xffcfa8 : 0xffe4cc, mode === 'gym' ? 0.32 : 0.28)
  fill.position.set(-1.4, -1.8, 2.8)
  group.add(fill)

  scene.add(group)
  return {
    group,
    key,
    trackTarget(pos) {
      key.target.position.copy(pos)
      key.position.set(pos.x + 2.8, pos.y + 4.2, pos.z + 2.2)
      key.target.updateMatrixWorld()
    }
  }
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

  // Use identical ACESFilmic tone-mapping on both panes so the real gym arena matches v1 bit-for-bit!
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = kind === 'uv' ? 0.94 : 1.0

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, 1, 0.08, 90)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = false

  const envStudio = createPhotorealEnvMap(renderer, 'studio')
  const envGym = createPhotorealEnvMap(renderer, 'gym')

  // Build real Tramped gym + trampoline for the `gym` mode!
  const gymRoot = createGym()
  const trampoline = createTrampoline()
  const gymGroup = new THREE.Group()
  gymGroup.add(gymRoot, trampoline.root)
  scene.add(gymGroup)

  const studioBackdrop = buildStudioBackdrop(scene)

  // Lights
  let v1Aim = null
  let uvLights = null
  if (kind === 'v1') {
    v1Aim = v1Lighting(scene, renderer, true)
  } else {
    uvLights = setupPhotorealLights(scene, initialSceneMode)
  }

  // Mount athlete
  let rig = null
  let v1Body = null
  let v1Fitted = null
  let v1Frame = null
  const person = new THREE.Group()
  if (kind === 'v1') {
    rig = castRig('male')
    v1Body = await appearance('male')
    const dress = fitLeotard(rig)
    v1Fitted = v1Body.fit(rig, () => v1Frame)
    dress(gymArena)
    setBaselineLighting(v1Body, 'gym')
    person.add(rig.root)
  } else {
    rig = await createUVPhotorealGymnast('./uv-assets')
    person.add(rig.root)
  }
  scene.add(person)

  // Subtle shadow-casting ground contact plane on trampoline bed in gym mode
  const bedShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 2.2),
    new THREE.ShadowMaterial({opacity: 0.34})
  )
  bedShadow.rotation.x = -Math.PI / 2
  bedShadow.position.y = TRAMPOLINE.height + 0.008
  bedShadow.receiveShadow = true
  gymGroup.add(bedShadow)

  let currentMode = initialSceneMode
  let currentPose = 'standing'
  let inFlightAngle = 0

  function applyMode(mode) {
    currentMode = mode
    const isGym = mode === 'gym'
    gymGroup.visible = isGym
    studioBackdrop.visible = !isGym
    scene.background = new THREE.Color(isGym ? 0xf3e8d9 : 0xede6de)
    if (kind === 'uv') {
      scene.environment = isGym ? envGym : envStudio
    }
    updatePlacement()
  }

  function updatePlacement() {
    if (currentMode === 'gym') {
      if (currentPose === 'tuck' || currentPose === 'pike') {
        // Mid-air in-flight over the actual red-padded trampoline!
        person.position.set(0, TRAMPOLINE.height + 1.55, 0)
        person.rotation.set(0, 0, currentPose === 'tuck' ? 2.02 : -0.18, 'ZYX')
      } else {
        // Standing directly on the trampoline webbing bed!
        person.position.set(0, TRAMPOLINE.height + 0.955, 0)
        person.rotation.set(0, Math.PI * 0.16, 0)
      }
    } else {
      person.position.set(0, 0, 0)
      person.rotation.set(0, 0, 0)
    }
    person.updateMatrixWorld(true)
    if (uvLights) uvLights.trackTarget(person.position)
    if (v1Aim) v1Aim(person.position)
  }

  function setPose(name) {
    currentPose = name
    const p = POSE_MAP[name] || standing
    if (kind === 'v1') {
      v1Frame = {state: {pose: p, t: 0, phase: 'air'}, fitted: rig.applyPose(p)}
      v1Fitted.apply()
    } else {
      rig.applyPose(p, false)
    }
    updatePlacement()
  }

  function setCamera(presetName) {
    const c = CAM_PRESETS[presetName] || CAM_PRESETS.full
    camera.fov = c.fov
    camera.updateProjectionMatrix()
    const base = currentMode === 'gym' && presetName !== 'gymFlight' && presetName !== 'gymStanding'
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

  statusEl.textContent = 'Loading v1 & Real-UV 2K photographic gymnast…'
  const [paneV1, paneUV] = await Promise.all([
    createPane(cLeft, 'v1', 'studio'),
    createPane(cRight, 'uv', 'studio')
  ])

  // Sync OrbitControls cleanly between left (v1) and right (Real-UV)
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
  paneV1.controls.addEventListener('change', () => syncFrom(paneV1, paneUV))
  paneUV.controls.addEventListener('change', () => syncFrom(paneUV, paneV1))

  const selScene = document.getElementById('sel-scene')
  const selPose = document.getElementById('sel-pose')
  const selCam = document.getElementById('sel-cam')

  function setAll({sceneMode, pose, cam} = {}) {
    if (sceneMode) {
      selScene.value = sceneMode
      paneV1.applyMode(sceneMode)
      paneUV.applyMode(sceneMode)
    }
    if (pose) {
      selPose.value = pose
      paneV1.setPose(pose)
      paneUV.setPose(pose)
    }
    if (cam) {
      selCam.value = cam
      paneV1.setCamera(cam)
      paneUV.setCamera(cam)
    }
    paneV1.resize()
    paneUV.resize()
    const ms1 = paneV1.render()
    const ms2 = paneUV.render()
    const s1 = paneV1.getStats()
    const s2 = paneUV.getStats()
    statsV1.textContent = `${s1.drawCalls} draws · ${(s1.triangles / 1000).toFixed(0)}k tris · ${ms1.toFixed(1)} ms`
    statsUV.textContent = `${s2.drawCalls} draws · ${(s2.triangles / 1000).toFixed(0)}k tris · ${ms2.toFixed(1)} ms`
  }

  selScene.addEventListener('change', () => {
    const m = selScene.value
    setAll({sceneMode: m, cam: m === 'gym' ? (selPose.value === 'tuck' ? 'gymFlight' : 'gymStanding') : 'full'})
  })
  selPose.addEventListener('change', () => {
    const p = selPose.value
    const cam = selScene.value === 'gym'
      ? (p === 'tuck' || p === 'pike' ? 'gymFlight' : 'gymStanding')
      : (p === 'tuck' || p === 'pike' ? 'tuckHero' : selCam.value)
    setAll({pose: p, cam})
  })
  selCam.addEventListener('change', () => setAll({cam: selCam.value}))
  window.addEventListener('resize', () => {
    paneV1.resize()
    paneUV.resize()
  })

  // Animation loop
  function tick() {
    paneV1.render()
    paneUV.render()
    requestAnimationFrame(tick)
  }
  setAll({sceneMode: 'studio', pose: 'standing', cam: 'full'})
  statusEl.textContent = 'Ready · Real-UV Photographic Gymnast (17-joint rig untouched)'
  requestAnimationFrame(tick)

  // Automation hook for headless M2 Chrome renders & benchmarks
  window.__UV_PROOF__ = {
    ready: true,
    setState(opts) {
      setAll(opts)
      // Render twice so shadow maps & mipmaps settle cleanly
      paneV1.render()
      paneUV.render()
      return {v1: paneV1.getStats(), uv: paneUV.getStats()}
    },
    setCustomCamera(eye, target, fov = 36) {
      for (const pane of [paneV1, paneUV]) {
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
        tUV.push(paneUV.render())
        await new Promise((r) => requestAnimationFrame(r))
      }
      const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length
      return {
        v1AvgMs: +avg(tV1).toFixed(2),
        uvAvgMs: +avg(tUV).toFixed(2),
        v1: paneV1.getStats(),
        uv: paneUV.getStats()
      }
    }
  }
}

boot().catch((err) => {
  console.error(err)
  const el = document.getElementById('status')
  if (el) el.textContent = 'Error: ' + err.message
})
