import * as THREE from 'three'
import {arenas, arenaById, gym} from '../../web/arenas/catalog.js'
import {leotardName} from '../../web/arenas/wardrobe.js'
import {gpuTimer} from '../../web/preview-stats.js'
import {lightingBanks} from './theories/shared-env.js'
import {
  STILL_POSES,
  STILL_LABELS,
  STRESS_TAKES,
  CAMERA_BOOKMARKS,
  DT,
  createMotionFeed
} from './motion-feed.js'
import {createTheoryV1} from './theories/theory-v1.js'
import {createTheoryA} from './theories/theory-a.js'
import {createTheoryB} from './theories/theory-b.js'
import {createTheoryC} from './theories/theory-c.js'
import {createTheoryD} from './theories/theory-d-webgpu.js'

const DEG = Math.PI / 180
const BUDGET_MS = 8.333
const CHECKPOINT_INTERVAL = 20

const THEORY_CATALOG = Object.freeze({
  v1: {id: 'v1', label: 'v1 Baseline', shortLabel: 'v1', backend: 'webgl2', create: createTheoryV1},
  A: {id: 'A', label: 'Theory A · GPU Anatomy', shortLabel: 'A', backend: 'webgl2', create: createTheoryA},
  B: {id: 'B', label: 'Theory B · XPBD Cloth', shortLabel: 'B', backend: 'webgl2', create: createTheoryB},
  C: {id: 'C', label: 'Theory C · Continuum + SSS', shortLabel: 'C', backend: 'webgl2', create: createTheoryC},
  D: {id: 'D', label: 'Theory D · WebGPU Preview', shortLabel: 'D', backend: 'webgpu', create: createTheoryD}
})
const THEORY_IDS = ['v1', 'A', 'B', 'C', 'D']

const HEATMAP_LABELS = Object.freeze({
  none: 'Off',
  strain: 'λ_min Strain',
  streamlines: 'e_comp Stream',
  curvature: 'κ Curvature',
  clearance: 'd_clear Gap',
  capsules: '24+32 Capsules',
  activation: 'Muscle Act',
  sss: 'Delta-SSS Box'
})

const STUDIO_BACKGROUNDS = Object.freeze({
  birmingham: 0x1a202c,
  gym: 0x262930,
  raking: 0x0f1218
})

const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const wrapDeg = d => ((Math.round(d) % 360) + 360) % 360
const el = id => document.getElementById(id)

function parseLayout(raw) {
  if (!raw) return null
  const v = raw.toLowerCase()
  if (v === '1' || v === 'single' || v === '1up' || v === '1-up') return 'single'
  if (v === '2' || v === '2up' || v === '2-up' || v === 'side-by-side' || v === 'sbs') return 'side-by-side'
  if (v === 'wipe' || v === 'split' || v === 'split-wipe') return 'wipe'
  if (v === '4' || v === '4up' || v === '4-up' || v === 'quad') return 'quad'
  return null
}

function paneCountForLayout(layout) {
  if (layout === 'single') return 1
  if (layout === 'quad') return 4
  return 2
}

// ============================================================================
// Studio Scene & Lighting Factory (matches appearance.js::balance expectations)
// ============================================================================

function createStudioScene(lightingMode) {
  const scene = new THREE.Scene()
  const key = new THREE.DirectionalLight(0xfff1e3, 3.98)
  key.castShadow = true
  key.shadow.mapSize.setScalar(1024)
  const half = 2.4
  Object.assign(key.shadow.camera, {left: -half, right: half, top: half, bottom: -half, near: 0.25, far: 16})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = 0.0015
  key.shadow.bias = -0.0001

  const rim = new THREE.DirectionalLight(0xcfe1ff, 2.55)
  const fill = new THREE.HemisphereLight(0xe3eeff, 0xb8cfea, 1.06)
  scene.add(key, key.target, rim, fill)

  const keyOffset = new THREE.Vector3()
  const applyLighting = mode => {
    const bank = lightingBanks[mode] ?? lightingBanks.birmingham
    scene.background = new THREE.Color(STUDIO_BACKGROUNDS[mode] ?? STUDIO_BACKGROUNDS.birmingham)
    keyOffset.fromArray(bank.key.offset)
    key.color.setHex(bank.key.colour)
    key.intensity = bank.key.intensity
    key.shadow.intensity = mode === 'raking' ? 0.88 : mode === 'gym' ? 0.75 : 0.72
    rim.position.fromArray(bank.rim.offset)
    rim.color.setHex(bank.rim.colour)
    rim.intensity = bank.rim.intensity
    fill.color.setHex(bank.sky)
    fill.groundColor.setHex(bank.ground)
    fill.intensity = bank.ambient
  }
  const aim = center => {
    key.target.position.copy(center)
    key.position.copy(center).add(keyOffset)
    key.target.updateMatrixWorld()
  }
  applyLighting(lightingMode)
  return {scene, key, rim, fill, applyLighting, aim}
}

// ============================================================================
// Initial State from URL Query Parameters
// ============================================================================

const params = new URLSearchParams(location.search)
const motionFeed = createMotionFeed()

const state = {
  workspace: (params.get('mode') || params.get('workspace')) === 'motion' ? 'motion' : 'turntable',
  layout: parseLayout(params.get('layout')) || 'side-by-side',
  paneTheoryIds: ['v1', 'B', 'A', 'C'],
  athlete: params.get('athlete') === 'female' ? 'female' : 'male',
  kitId: arenaById(params.get('kit') || params.get('leotard') || 'birmingham-2023').id,
  lightingMode: lightingBanks[params.get('lighting')] ? params.get('lighting') : 'birmingham',
  opticalMode: params.get('optical') === 'hero' ? 'hero' : 'parity',
  heatmapMode: HEATMAP_LABELS[params.get('heatmap')] ? params.get('heatmap') : 'none',
  clothResolution: params.get('cloth') === 'high' ? 'high' : 'portable',

  // Turntable & camera state
  pose: STILL_POSES.includes(params.get('pose')) ? params.get('pose') : 'standing',
  bookmark: params.get('bookmark') || 'full',
  angle: params.has('angle') ? wrapDeg(Number(params.get('angle'))) : 24,
  pitch: params.has('pitch') ? clamp(Number(params.get('pitch')), -58, 58) : 0,
  zoom: params.has('zoom') ? clamp(Number(params.get('zoom')), 0.35, 4.5) : 1.0,
  offset: params.has('offset') ? clamp(Number(params.get('offset')), -0.55, 0.55) : 0.0,
  panX: 0,
  orbitPlaying: false,
  wipePos: params.has('wipe') ? clamp(Number(params.get('wipe')), 0.04, 0.96) : 0.5,

  // Motion Lab state
  takeId: STRESS_TAKES.some(t => t.id === params.get('take')) ? params.get('take') : 'sixMetreLateTuck',
  tick: params.has('tick') ? Math.max(0, Math.round(Number(params.get('tick')))) : 0,
  simTime: 0,
  playbackSpeed: [0.05, 0.1, 0.25, 0.5, 1.0].includes(Number(params.get('speed'))) ? Number(params.get('speed')) : 0.25,
  motionPlaying: false,

  // UI chrome & HUD visibility
  hudVisible: params.get('hud') !== '0',
  chromeVisible: params.get('chrome') !== '0',
  inspectorVisible: params.get('inspector') !== '0'
}

if (params.has('panes')) {
  const parsed = params.get('panes').split(',').map(s => s.trim()).filter(id => THEORY_IDS.includes(id))
  if (parsed.length > 0) {
    for (let i = 0; i < 4; i++) {
      state.paneTheoryIds[i] = parsed[i] ?? state.paneTheoryIds[i]
    }
    if (!params.has('layout')) {
      if (parsed.length === 1) state.layout = 'single'
      else if (parsed.length === 2) state.layout = 'side-by-side'
      else if (parsed.length >= 3) state.layout = 'quad'
    }
  }
}

// Apply bookmark defaults on startup ONLY if explicit bookmark param was supplied
if (params.has('bookmark')) {
  const bm = CAMERA_BOOKMARKS.find(b => b.id === params.get('bookmark'))
  if (bm) {
    if (!params.has('pose')) state.pose = bm.pose
    if (!params.has('angle')) state.angle = bm.angle
    if (!params.has('pitch')) state.pitch = bm.pitch
    if (!params.has('zoom')) state.zoom = bm.zoom
    if (!params.has('offset')) state.offset = bm.offset
    if (!params.has('athlete') && bm.athlete) state.athlete = bm.athlete
  }
}
state.simTime = state.tick * DT

// ============================================================================
// Shared WebGL2 Renderer & Runtime Pane Manager
// ============================================================================

const stageWrap = el('stage-wrap')
const glCanvas = el('gl-canvas')
const webgpuLayer = el('webgpu-layer')
const paneOverlays = el('pane-overlays')
const wipeDivider = el('wipe-divider')
const loadingOverlay = el('loading-overlay')
const loadingText = el('loading-text')

const glRenderer = new THREE.WebGLRenderer({
  canvas: glCanvas,
  antialias: true,
  alpha: false,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance'
})
glRenderer.shadowMap.enabled = true
glRenderer.shadowMap.type = THREE.PCFSoftShadowMap
glRenderer.autoClear = false
glRenderer.outputColorSpace = THREE.SRGBColorSpace

const glTimer = gpuTimer(glRenderer.getContext())
const sharedCache = {}
const sharedCamera = new THREE.PerspectiveCamera(32, 1, 0.08, 40)

// Active pane records (up to 4)
// Each pane: { index, theoryId, theory, studio, overlayEl, hudRefs, webgpuCanvas, checkpoints: Map<tick, cp>, currentTick, lastCpuMs, lastGpuMs, busy }
const panes = []
const _box = new THREE.Box3()
const _center = new THREE.Vector3()
const _size = new THREE.Vector3()
const _look = new THREE.Vector3()
const _dir = new THREE.Vector3()

let lastFrameMs = performance.now()
let fpsAccumFrames = 0
let fpsAccumStart = performance.now()
let measuredFps = 0
let lastGlGpuMs = null
let lastHudUpdate = 0
let stageW = 1
let stageH = 1
let stageDpr = 1
let isTransitioning = false
let needsShadowUpdate = true

function setLoading(show, msg = 'Loading…') {
  loadingOverlay.hidden = !show
  loadingText.textContent = msg
}

function getStageRects() {
  const W = Math.max(1, stageW)
  const H = Math.max(1, stageH)
  const layout = state.layout
  if (layout === 'single') {
    return [{
      gl: [0, 0, W, H],
      scissor: [0, 0, W, H],
      css: {left: 0, top: 0, width: W, height: H, clip: 'none'},
      aspect: W / H
    }]
  }
  if (layout === 'side-by-side') {
    const hw = Math.floor(W / 2)
    return [
      {
        gl: [0, 0, hw, H],
        scissor: [0, 0, hw, H],
        css: {left: 0, top: 0, width: hw, height: H, clip: 'none'},
        aspect: hw / H
      },
      {
        gl: [hw, 0, W - hw, H],
        scissor: [hw, 0, W - hw, H],
        css: {left: hw, top: 0, width: W - hw, height: H, clip: 'none'},
        aspect: (W - hw) / H
      }
    ]
  }
  if (layout === 'wipe') {
    const sx = Math.round(W * state.wipePos)
    return [
      {
        gl: [0, 0, W, H],
        scissor: [0, 0, sx, H],
        css: {left: 0, top: 0, width: W, height: H, clip: `inset(0px ${W - sx}px 0px 0px)`},
        aspect: W / H
      },
      {
        gl: [0, 0, W, H],
        scissor: [sx, 0, W - sx, H],
        css: {left: 0, top: 0, width: W, height: H, clip: `inset(0px 0px 0px ${sx}px)`},
        aspect: W / H
      }
    ]
  }
  // quad
  const hw = Math.floor(W / 2)
  const hh = Math.floor(H / 2)
  return [
    {
      gl: [0, H - hh, hw, hh],
      scissor: [0, H - hh, hw, hh],
      css: {left: 0, top: 0, width: hw, height: hh, clip: 'none'},
      aspect: hw / hh
    },
    {
      gl: [hw, H - hh, W - hw, hh],
      scissor: [hw, H - hh, W - hw, hh],
      css: {left: hw, top: 0, width: W - hw, height: hh, clip: 'none'},
      aspect: (W - hw) / hh
    },
    {
      gl: [0, 0, hw, H - hh],
      scissor: [0, 0, hw, H - hh],
      css: {left: 0, top: hh, width: hw, height: H - hh, clip: 'none'},
      aspect: hw / (H - hh)
    },
    {
      gl: [hw, 0, W - hw, H - hh],
      scissor: [hw, 0, W - hw, H - hh],
      css: {left: hw, top: hh, width: W - hw, height: H - hh, clip: 'none'},
      aspect: (W - hw) / (H - hh)
    }
  ]
}

function resizeStage() {
  const rect = stageWrap.getBoundingClientRect()
  stageW = Math.max(1, Math.round(rect.width))
  stageH = Math.max(1, Math.round(rect.height))
  stageDpr = Math.min(2, window.devicePixelRatio || 1)
  glRenderer.setPixelRatio(stageDpr)
  glRenderer.setSize(stageW, stageH, false)
  syncWebGPUCanvases()
}

function syncWebGPUCanvases() {
  const rects = getStageRects()
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i]
    const r = rects[i]
    if (!pane?.webgpuCanvas || !r) continue
    const c = pane.webgpuCanvas
    c.style.left = r.css.left + 'px'
    c.style.top = r.css.top + 'px'
    c.style.width = r.css.width + 'px'
    c.style.height = r.css.height + 'px'
    c.style.clipPath = r.css.clip
    pane.theory?.setSize?.(r.css.width, r.css.height, stageDpr)
  }
}

// ============================================================================
// Pane Lifecycle & Overlay DOM
// ============================================================================

function buildPaneOverlayDOM(index, theoryId) {
  const cell = document.createElement('div')
  cell.className = 'pane-cell'
  cell.dataset.paneIndex = String(index)

  const header = document.createElement('div')
  header.className = 'pane-header'

  const select = document.createElement('select')
  select.className = 'pane-select'
  select.setAttribute('aria-label', `Pane ${index + 1} Theory`)
  for (const id of THEORY_IDS) {
    const meta = THEORY_CATALOG[id]
    const opt = new Option(meta.label, id, false, id === theoryId)
    select.add(opt)
  }
  select.onchange = () => {
    state.paneTheoryIds[index] = select.value
    rebuildPane(index, select.value)
  }

  const backendTag = document.createElement('span')
  backendTag.className = 'backend-tag'
  backendTag.textContent = THEORY_CATALOG[theoryId].backend === 'webgpu' ? 'WGPU' : 'GL2'
  if (THEORY_CATALOG[theoryId].backend === 'webgpu') backendTag.classList.add('webgpu')

  header.append(select, backendTag)

  const hud = document.createElement('div')
  hud.className = 'pane-hud'
  hud.innerHTML = `
    <div class="hud-row">
      <div class="hud-kv"><span>FPS</span><b data-k="fps">—</b></div>
      <div class="hud-kv"><span>GPU</span><b data-k="gpu">—</b></div>
      <div class="hud-kv"><span>CPU</span><b data-k="cpu">—</b></div>
    </div>
    <div class="budget-wrap">
      <div class="budget-track"><div class="budget-fill" data-k="bar"></div></div>
    </div>
    <div class="hud-row">
      <div class="hud-kv"><span>RIG/MUS</span><b data-k="rig">—</b></div>
      <div class="hud-kv"><span>CLOTH</span><b data-k="cloth">—</b></div>
      <div class="hud-kv"><span>UP</span><b data-k="up">—</b></div>
    </div>
    <div class="hud-row">
      <div class="hud-kv"><span>VERTS</span><b data-k="verts">0</b></div>
      <div class="hud-kv"><span>STR</span><b data-k="stretch">—</b></div>
      <div class="hud-kv"><span>p99</span><b data-k="pen">—</b></div>
    </div>
    <div class="hud-badges" data-k="badges"></div>
    <div class="hud-note" data-k="note" hidden></div>
  `

  const hudRefs = {}
  for (const node of hud.querySelectorAll('[data-k]')) {
    hudRefs[node.dataset.k] = node
  }
  hudRefs.select = select
  hudRefs.backendTag = backendTag

  cell.append(header, hud)
  return {cell, hudRefs}
}

function disposePane(pane) {
  if (!pane) return
  try {
    pane.theory?.dispose?.()
  } catch (err) {
    console.warn('Error disposing theory', pane.theoryId, err)
  }
  pane.webgpuCanvas?.remove()
  pane.overlayEl?.remove()
}

async function createPaneInstance(index, theoryId) {
  const meta = THEORY_CATALOG[theoryId] ?? THEORY_CATALOG.v1
  const studio = createStudioScene(state.lightingMode)
  const {cell, hudRefs} = buildPaneOverlayDOM(index, meta.id)
  let webgpuCanvas = null
  const rects = getStageRects()
  const rect = rects[index] ?? rects[0]

  if (meta.backend === 'webgpu') {
    webgpuCanvas = document.createElement('canvas')
    webgpuCanvas.className = 'webgpu-pane-canvas'
    webgpuCanvas.style.left = rect.css.left + 'px'
    webgpuCanvas.style.top = rect.css.top + 'px'
    webgpuCanvas.style.width = rect.css.width + 'px'
    webgpuCanvas.style.height = rect.css.height + 'px'
    webgpuCanvas.style.clipPath = rect.css.clip
    webgpuLayer.append(webgpuCanvas)
  }

  const theory = meta.create()
  const kitEntry = arenaById(state.kitId)
  const ctx = {
    renderer: meta.backend === 'webgpu' ? null : glRenderer,
    canvas: webgpuCanvas ?? glCanvas,
    container: webgpuLayer,
    scene: studio.scene,
    athlete: state.athlete,
    kit: kitEntry,
    lightingMode: state.lightingMode,
    sharedCache,
    width: rect.css.width,
    height: rect.css.height,
    dpr: stageDpr
  }

  await theory.init(ctx)
  theory.setKit?.(kitEntry)
  theory.setLightingMode?.(state.lightingMode)
  theory.setOpticalMode?.(state.opticalMode)
  theory.setHeatmap?.(state.heatmapMode)
  theory.setClothResolution?.(state.clothResolution)

  const pane = {
    index,
    theoryId: meta.id,
    backend: meta.backend,
    theory,
    studio,
    overlayEl: cell,
    hudRefs,
    webgpuCanvas,
    checkpoints: new Map(),
    currentTick: -1,
    lastCpuMs: 0,
    lastGpuMs: null,
    renderPending: false
  }

  resetPaneSimulation(pane)
  return pane
}

function resetPaneSimulation(pane) {
  pane.checkpoints.clear()
  if (state.workspace === 'turntable') {
    const snap = motionFeed.getStill(state.pose)
    pane.theory.resetToEquilibrium(snap)
    pane.currentTick = 0
  } else {
    const take = motionFeed.getTake(state.takeId)
    pane.theory.resetToEquilibrium(take.frames[0])
    pane.currentTick = 0
    if (pane.theory.saveCheckpoint) {
      pane.checkpoints.set(0, pane.theory.saveCheckpoint())
    }
    if (state.tick > 0) {
      seekPaneToTick(pane, state.tick)
    }
  }
  needsShadowUpdate = true
}

function seekPaneToTick(pane, targetTick) {
  const take = motionFeed.getTake(state.takeId)
  const clamped = clamp(Math.round(targetTick), 0, take.frames.length - 1)
  if (clamped === pane.currentTick) return

  // If advancing forward sequentially without seeking backwards, just step forward
  if (clamped > pane.currentTick && pane.currentTick >= 0 && clamped - pane.currentTick <= CHECKPOINT_INTERVAL * 2) {
    for (let k = pane.currentTick; k < clamped; k++) {
      pane.theory.step200Hz(take.frames[k], take.frames[k + 1], DT)
      const next = k + 1
      if (next % CHECKPOINT_INTERVAL === 0 && pane.theory.saveCheckpoint && !pane.checkpoints.has(next)) {
        pane.checkpoints.set(next, pane.theory.saveCheckpoint())
      }
    }
    pane.currentTick = clamped
    return
  }

  // Deterministic seek: restore nearest canonical checkpoint <= clamped (or tick 0 equilibrium)
  let startTick = 0
  if (pane.theory.loadCheckpoint && pane.checkpoints.size > 0) {
    for (const cpTick of pane.checkpoints.keys()) {
      if (cpTick <= clamped && cpTick > startTick) startTick = cpTick
    }
  }
  if (startTick > 0 && pane.checkpoints.has(startTick) && pane.theory.loadCheckpoint) {
    pane.theory.loadCheckpoint(pane.checkpoints.get(startTick))
  } else {
    pane.theory.resetToEquilibrium(take.frames[0])
    startTick = 0
    if (pane.theory.saveCheckpoint) {
      pane.checkpoints.set(0, pane.theory.saveCheckpoint())
    }
  }

  for (let k = startTick; k < clamped; k++) {
    pane.theory.step200Hz(take.frames[k], take.frames[k + 1], DT)
    const next = k + 1
    if (next % CHECKPOINT_INTERVAL === 0 && pane.theory.saveCheckpoint && !pane.checkpoints.has(next)) {
      pane.checkpoints.set(next, pane.theory.saveCheckpoint())
    }
  }
  pane.currentTick = clamped
}

async function rebuildAllPanes() {
  isTransitioning = true
  setLoading(true, 'Building viewports & loading assets…')
  try {
    while (panes.length) disposePane(panes.pop())
    paneOverlays.innerHTML = ''
    paneOverlays.dataset.layout = state.layout
    document.body.dataset.layout = state.layout
    wipeDivider.hidden = state.layout !== 'wipe'
    updateWipeDividerUI()

    const count = paneCountForLayout(state.layout)
    for (let i = 0; i < count; i++) {
      const theoryId = state.paneTheoryIds[i] ?? 'v1'
      const pane = await createPaneInstance(i, theoryId)
      panes.push(pane)
      paneOverlays.append(pane.overlayEl)
    }
    syncWebGPUCanvases()
    renderFrame(1, true)
  } catch (err) {
    console.error('Failed to initialize Realism v2 panes:', err)
    setLoading(true, 'Init error: ' + (err?.message || String(err)))
    throw err
  } finally {
    isTransitioning = false
    if (panes.length > 0) setLoading(false)
  }
}

async function rebuildPane(index, theoryId) {
  if (index < 0 || index >= panes.length) return
  isTransitioning = true
  setLoading(true, `Switching Pane ${index + 1} to ${THEORY_CATALOG[theoryId]?.label ?? theoryId}…`)
  try {
    const oldPane = panes[index]
    const nextSibling = oldPane?.overlayEl?.nextSibling ?? null
    disposePane(oldPane)
    const fresh = await createPaneInstance(index, theoryId)
    panes[index] = fresh
    paneOverlays.insertBefore(fresh.overlayEl, nextSibling)
    syncWebGPUCanvases()
    renderFrame(1, true)
  } catch (err) {
    console.error('Failed to switch pane theory:', err)
  } finally {
    isTransitioning = false
    setLoading(false)
  }
}

// ============================================================================
// Camera Framing & Multi-Pane Rendering
// ============================================================================

function computeSharedReferenceBounds() {
  const refPane = panes.find(p => p.theoryId === 'v1') ?? panes[0]
  _box.makeEmpty()
  if (refPane) {
    try {
      refPane.theory.getBounds?.(_box)
    } catch {
      /* fallback below */
    }
  }
  if (_box.isEmpty()) {
    for (const p of panes) {
      if (p === refPane) continue
      try {
        p.theory.getBounds?.(_box)
      } catch {
        /* ignore */
      }
      if (!_box.isEmpty()) break
    }
  }
  if (_box.isEmpty()) {
    _center.set(0, 0.9, 0)
    _size.set(0.55, 1.75, 0.4)
  } else {
    _box.getCenter(_center)
    _box.getSize(_size)
  }
}

function updateSharedCamera(aspect) {
  sharedCamera.aspect = aspect
  sharedCamera.updateProjectionMatrix()

  // In Motion Lab, keep frameHeight constant so zoom never pumps during tuck/open
  const horiz = Math.hypot(_size.x, _size.z)
  const frameHeight = state.workspace === 'motion'
    ? 2.05
    : Math.max(_size.y, horiz / Math.max(0.55, aspect), 0.78)

  const fovRad = sharedCamera.fov * DEG
  const baseDist = (frameHeight * 0.66) / Math.tan(fovRad * 0.5)
  const dist = baseDist / state.zoom

  _look.copy(_center)
  _look.y += state.offset * Math.max(_size.y, 1.1)

  const az = state.angle * DEG
  const elRad = state.pitch * DEG
  _dir.set(Math.sin(az) * Math.cos(elRad), Math.sin(elRad), Math.cos(az) * Math.cos(elRad))

  // Horizontal pan perpendicular to camera view direction
  if (Math.abs(state.panX) > 1e-5) {
    const rightX = Math.cos(az)
    const rightZ = -Math.sin(az)
    const panScale = frameHeight * 0.5
    _look.x += rightX * state.panX * panScale
    _look.z += rightZ * state.panX * panScale
  }

  sharedCamera.position.copy(_look).addScaledVector(_dir, dist)
  sharedCamera.lookAt(_look)
  sharedCamera.updateMatrixWorld()
}

function renderFrame(alpha = 1, forceHud = false) {
  if (!panes.length) return
  const rects = getStageRects()
  const now = performance.now()

  // Pass 1: Prepare all panes first so posed roots/cloth bounds are current
  const prepareCpu = new Array(panes.length).fill(0)
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i]
    if (!pane) continue
    const t0 = performance.now()
    try {
      pane.theory.prepareFrame?.(alpha, sharedCamera)
    } catch (err) {
      console.error(`prepareFrame error (${pane.theoryId}):`, err)
    }
    prepareCpu[i] = performance.now() - t0
  }

  // Compute ONE shared reference bounds so every pane shares identical camera & light aim
  computeSharedReferenceBounds()
  for (const pane of panes) {
    pane.studio.aim(_center)
  }

  // Clear entire WebGL2 framebuffer once cleanly before per-pane scissor renders
  glRenderer.setScissorTest(false)
  glRenderer.setViewport(0, 0, stageW, stageH)
  const bgHex = STUDIO_BACKGROUNDS[state.lightingMode] ?? STUDIO_BACKGROUNDS.birmingham
  glRenderer.setClearColor(bgHex, 1)
  glRenderer.clear(true, true, true)

  const hasWebGLPane = panes.some(p => p.backend === 'webgl2')
  const glSample = hasWebGLPane ? glTimer?.begin(now) : undefined
  if (typeof glSample === 'number') lastGlGpuMs = glSample

  // Pass 2: Render every pane using the exact shared reference framing
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i]
    const r = rects[i]
    if (!pane || !r) continue

    const t0 = performance.now()
    updateSharedCamera(r.aspect)

    if (pane.backend === 'webgl2') {
      const [vx, vy, vw, vh] = r.gl
      const [sx, sy, sw, sh] = r.scissor
      if (sw > 0 && sh > 0) {
        glRenderer.setViewport(vx, vy, vw, vh)
        glRenderer.setScissor(sx, sy, sw, sh)
        glRenderer.setScissorTest(true)
        if (needsShadowUpdate) {
          glRenderer.shadowMap.needsUpdate = true
        }
        try {
          if (pane.theory.render) {
            pane.theory.render(glRenderer, pane.studio.scene, sharedCamera)
          } else {
            glRenderer.render(pane.studio.scene, sharedCamera)
          }
        } catch (err) {
          console.error(`WebGL2 render error (${pane.theoryId}):`, err)
        }
      }
    } else {
      // Theory D WebGPU pane: render into its dedicated overlay canvas without overlapping promises
      if (!pane.renderPending) {
        try {
          const maybePromise = pane.theory.render?.(null, pane.studio.scene, sharedCamera)
          if (maybePromise && typeof maybePromise.then === 'function') {
            pane.renderPending = true
            maybePromise.finally(() => { pane.renderPending = false })
          }
        } catch (err) {
          console.error(`WebGPU render error (${pane.theoryId}):`, err)
        }
      }
    }
    pane.lastCpuMs = prepareCpu[i] + (performance.now() - t0)
  }

  glRenderer.setScissorTest(false)
  if (hasWebGLPane) glTimer?.end()
  needsShadowUpdate = false

  // FPS rolling window (500 ms)
  fpsAccumFrames++
  const elapsed = now - fpsAccumStart
  if (elapsed >= 500) {
    measuredFps = (fpsAccumFrames * 1000) / elapsed
    fpsAccumFrames = 0
    fpsAccumStart = now
  }

  if (forceHud || now - lastHudUpdate >= 120) {
    lastHudUpdate = now
    updateAllHUDs()
    updateKinematicReadout()
  }
}

// ============================================================================
// Telemetry HUD Formatting
// ============================================================================

const fmtMs = v => (v == null || Number.isNaN(v)) ? '—' : (v < 0.05 ? '<0.1' : v.toFixed(1)) + 'ms'
const fmtNum = (v, d = 1) => (v == null || Number.isNaN(v)) ? '—' : v.toFixed(d)

function updateAllHUDs() {
  const glPaneCount = Math.max(1, panes.filter(p => p.backend === 'webgl2').length)
  for (const pane of panes) {
    const h = pane.hudRefs
    let tel = {}
    try {
      tel = pane.theory.getTelemetry?.() ?? {}
    } catch {
      tel = {}
    }

    const rigMusMs = (tel.cpuPoseMs ?? 0) + (tel.cpuMuscleMs ?? 0)
    const clothMs = tel.cpuClothMs ?? 0
    const uploadMs = tel.cpuUploadMs ?? 0
    const totalCpu = Math.max(pane.lastCpuMs, rigMusMs + clothMs + uploadMs)
    const paneGpu = tel.gpuMs ?? (pane.backend === 'webgl2' && lastGlGpuMs != null ? lastGlGpuMs / glPaneCount : null)
    const frameBudgetMs = Math.max(totalCpu, paneGpu ?? 0)

    h.fps.textContent = measuredFps > 0 ? String(Math.round(measuredFps)) : '—'
    h.gpu.textContent = fmtMs(paneGpu)
    h.cpu.textContent = fmtMs(totalCpu)
    h.rig.textContent = fmtMs(rigMusMs)
    h.cloth.textContent = fmtMs(clothMs)
    h.up.textContent = fmtMs(uploadMs)

    h.verts.textContent = String(tel.clothVerts ?? 0)
    h.stretch.textContent = tel.maxStretchPct != null ? `${fmtNum(tel.maxStretchPct, 1)}%` : '—'
    h.pen.textContent = tel.p99PenetrationMm != null ? `${fmtNum(tel.p99PenetrationMm, 2)}mm` : '—'

    const pct = clamp((frameBudgetMs / BUDGET_MS) * 100, 2, 100)
    h.bar.style.width = `${pct.toFixed(1)}%`
    h.bar.className = 'budget-fill' + (frameBudgetMs > BUDGET_MS ? ' red' : frameBudgetMs > 6.5 ? ' amber' : '')

    // Status badges: Grip 5-pad, SSS, Backend, Stretch/Penetration
    const badges = []
    if (tel.gripPass != null) {
      const cls = tel.gripPass ? 'pass' : 'fail'
      const padStr = tel.gripPadMaxMm != null ? ` ${fmtNum(tel.gripPadMaxMm, 2)}mm` : ''
      badges.push(`<span class="hud-badge ${cls}">GRIP ${tel.gripPass ? 'PASS' : 'FAIL'}${padStr}</span>`)
    }
    if (pane.theoryId === 'C' || tel.sssActive != null) {
      if (tel.sssActive) {
        badges.push(`<span class="hud-badge info">SSS ON${tel.sssMs != null ? ' ' + fmtMs(tel.sssMs) : ''}</span>`)
      } else {
        badges.push(`<span class="hud-badge">SSS BYPASS</span>`)
      }
    }
    if (tel.backendUsed) {
      badges.push(`<span class="hud-badge info">${tel.backendUsed}</span>`)
    }
    if (tel.maxStretchPct != null && tel.maxStretchPct > 10) {
      badges.push(`<span class="hud-badge fail">STRETCH &gt;10%</span>`)
    }
    if (tel.fallbackCount > 0) {
      badges.push(`<span class="hud-badge warn">FB:${tel.fallbackCount}</span>`)
    }
    h.badges.innerHTML = badges.join('')

    const note = tel.fallbackNote || tel.fallbackReason || ''
    h.note.hidden = !note
    h.note.textContent = note
  }
}

function updateKinematicReadout() {
  if (state.workspace !== 'motion') return
  const take = motionFeed.getTake(state.takeId)
  const snap = motionFeed.sampleTake(state.takeId, state.tick)
  el('kin-g').textContent = `${snap.contactG.toFixed(2)} g`
  el('kin-bed').textContent = `${snap.bedY.toFixed(3)} m`
  el('kin-flip').textContent = `${snap.flipRate.toFixed(1)} rad/s`
  el('kin-twist').textContent = `${Math.round(snap.twistRate / DEG)}°/s`
  el('kin-y').textContent = `${snap.rootPos[1].toFixed(2)} m`
  el('kin-vy').textContent = `${snap.rootVel[1].toFixed(1)} m/s`
  el('launch-badge').hidden = !snap.launchImpulse

  const maxTick = take.frames.length - 1
  el('motion-time-output').textContent =
    `${snap.time.toFixed(3)}s · ${String(state.tick).padStart(3, '0')}/${maxTick}`
  el('tick-slider').max = String(maxTick)
  el('tick-slider').value = String(state.tick)
}

// ============================================================================
// Verify Scrub Invariance (Forward vs Backward Canonical Replay Vertex Diff)
// ============================================================================

function collectMeshPositions(root, theory) {
  const arrays = []
  if (root) {
    root.traverse(obj => {
      if (!obj.isMesh || !obj.visible) return
      const pos = obj.geometry?.attributes?.position
      if (pos?.array) {
        arrays.push(new Float32Array(pos.array))
      }
    })
  }
  if (theory?.getBounds) {
    const b = new THREE.Box3()
    theory.getBounds(b)
    if (!b.isEmpty()) {
      arrays.push(new Float32Array([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]))
    }
  }
  return arrays
}

function maxVertexDeltaMm(sampleA, sampleB) {
  if (sampleA.length !== sampleB.length) return Infinity
  let maxDistSq = 0
  for (let m = 0; m < sampleA.length; m++) {
    const a = sampleA[m]
    const b = sampleB[m]
    if (a.length !== b.length) return Infinity
    for (let i = 0; i < a.length; i += 3) {
      const dx = a[i] - b[i]
      const dy = a[i + 1] - b[i + 1]
      const dz = a[i + 2] - b[i + 2]
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 > maxDistSq) maxDistSq = d2
    }
  }
  return Math.sqrt(maxDistSq) * 1000
}

async function verifyScrubInvariance(requestedTick) {
  const prevPlaying = state.motionPlaying
  state.motionPlaying = false
  syncTransportButtons()

  const take = motionFeed.getTake(state.takeId)
  const maxTick = take.frames.length - 1
  const targetTick = requestedTick != null
    ? clamp(Math.round(requestedTick), 10, Math.max(10, maxTick - 20))
    : (state.tick >= 20 && state.tick <= maxTick - 20 ? state.tick : Math.min(Math.round(maxTick * 0.55), maxTick - 20))
  const overshootTick = Math.min(maxTick, targetTick + 45)

  const results = []
  for (const pane of panes) {
    // Pass 1: clean forward simulation from tick 0 -> targetTick
    pane.checkpoints.clear()
    pane.theory.resetToEquilibrium(take.frames[0])
    pane.currentTick = 0
    if (pane.theory.saveCheckpoint) pane.checkpoints.set(0, pane.theory.saveCheckpoint())
    seekPaneToTick(pane, targetTick)
    pane.theory.prepareFrame?.(1, sharedCamera)
    const forwardPos = collectMeshPositions(pane.theory.getRoot?.(), pane.theory)

    // Pass 2: advance forward to overshootTick, then seek BACKWARD to targetTick
    seekPaneToTick(pane, overshootTick)
    seekPaneToTick(pane, targetTick)
    pane.theory.prepareFrame?.(1, sharedCamera)
    const backwardPos = collectMeshPositions(pane.theory.getRoot?.(), pane.theory)

    const deltaMm = maxVertexDeltaMm(forwardPos, backwardPos)
    const pass = Number.isFinite(deltaMm) && deltaMm <= 0.05
    results.push({pane: pane.index, theory: pane.theoryId, maxDeltaMm: deltaMm, pass})
  }

  state.tick = targetTick
  state.simTime = targetTick * DT
  renderFrame(1, true)

  const allPass = results.every(r => r.pass)
  const box = el('scrub-result')
  box.className = 'scrub-result ' + (allPass ? 'pass' : 'fail')
  box.textContent =
    `Tick ${targetTick} (0→${targetTick} vs 0→${overshootTick}→${targetTick}): ${allPass ? 'PASS' : 'FAIL'}\n` +
    results.map(r => `  P${r.pane + 1} [${r.theory}]: Δ=${r.maxDeltaMm.toFixed(4)} mm ${r.pass ? '✓' : '✗'}`).join('\n')

  if (prevPlaying) {
    state.motionPlaying = true
    syncTransportButtons()
  }
  return {pass: allPass, targetTick, overshootTick, panes: results}
}

// ============================================================================
// Timeline Markers Canvas (Contact G heat + Launch Impulse ticks)
// ============================================================================

function drawTimelineMarkers() {
  const canvas = el('timeline-markers')
  const rect = canvas.getBoundingClientRect()
  const w = Math.max(120, Math.round(rect.width || 400))
  const h = 10
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, w, h)

  const take = motionFeed.getTake(state.takeId)
  const n = take.frames.length
  for (let i = 0; i < n; i++) {
    const f = take.frames[i]
    const x = (i / Math.max(1, n - 1)) * w
    if (f.contactG > 0.5) {
      const intensity = clamp(f.contactG / Math.max(20, take.peakG), 0.15, 1)
      ctx.fillStyle = `rgba(240, 109, 44, ${intensity.toFixed(2)})`
      ctx.fillRect(x, 2, Math.max(1.5, w / n + 0.5), h - 4)
    }
    if (f.launchImpulse) {
      ctx.fillStyle = '#38bdf8'
      ctx.fillRect(x - 1, 0, 2, h)
    }
  }
}

// ============================================================================
// UI Population & Synchronized Controls
// ============================================================================

function populateControls() {
  // Competition Kits (Training Kit + all 20 Championship Arenas)
  const kitSelect = el('kit-select')
  kitSelect.innerHTML = ''
  for (const entry of arenas) {
    const label = entry === gym ? 'Training Kit' : leotardName(entry)
    kitSelect.add(new Option(label, entry.id, false, entry.id === state.kitId))
  }

  // 9 Authoritative Poses
  const poseGrid = el('pose-grid')
  poseGrid.innerHTML = ''
  for (const id of STILL_POSES) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.dataset.pose = id
    btn.textContent = STILL_LABELS[id]
    btn.setAttribute('aria-pressed', String(id === state.pose))
    btn.onclick = () => selectPose(id)
    poseGrid.append(btn)
  }

  // 8 Camera Bookmarks (Full Body + 7 Macro Close-Ups)
  const bmList = el('bookmark-list')
  bmList.innerHTML = ''
  for (const bm of CAMERA_BOOKMARKS) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'bookmark-btn'
    btn.dataset.bookmark = bm.id
    btn.setAttribute('aria-pressed', String(bm.id === state.bookmark))
    btn.innerHTML = `<span>${bm.label}</span><span class="bookmark-meta">${bm.zoom.toFixed(1)}×</span>`
    btn.onclick = () => applyBookmark(bm.id)
    bmList.append(btn)
  }

  // 6 Dynamic 200 Hz Stress Takes
  const takeList = el('take-list')
  takeList.innerHTML = ''
  for (const tk of STRESS_TAKES) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'take-card'
    btn.dataset.take = tk.id
    btn.setAttribute('aria-pressed', String(tk.id === state.takeId))
    btn.innerHTML = `
      <div class="take-title">
        <span>${tk.label}</span>
        <span class="mini-tag mono">${tk.duration.toFixed(1)}s</span>
      </div>
      <div class="take-summary">${tk.summary}</div>
    `
    btn.onclick = () => selectTake(tk.id)
    takeList.append(btn)
  }

  // 45° Angle Stops in Turntable footer
  const stops = el('angle-stops')
  stops.innerHTML = ''
  for (let a = 0; a < 360; a += 45) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.style.left = `${(a / 360) * 100}%`
    btn.dataset.angle = String(a)
    btn.textContent = `${a}°`
    btn.onclick = () => {
      state.orbitPlaying = false
      state.angle = a
      state.pitch = 0
      syncCameraUI()
      renderFrame(1, false)
    }
    stops.append(btn)
  }
}

function syncHeaderUI() {
  document.body.dataset.workspace = state.workspace
  document.body.dataset.layout = state.layout
  document.body.classList.toggle('hud-hidden', !state.hudVisible)
  document.body.classList.toggle('chrome-hidden', !state.chromeVisible)
  el('workspace-body').classList.toggle('inspector-collapsed', !state.inspectorVisible)

  for (const b of el('workspace-switch').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.workspace === state.workspace))
  }
  for (const b of el('layout-switch').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.layout === state.layout))
  }
  for (const b of el('optical-switch').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.optical === state.opticalMode))
  }
  for (const b of el('athlete-switch').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.athlete === state.athlete))
  }

  el('kit-select').value = state.kitId
  el('lighting-select').value = state.lightingMode
  el('cloth-res-btn').textContent = state.clothResolution === 'high' ? '3k' : '2k'
  el('cloth-res-btn').setAttribute('aria-pressed', String(state.clothResolution === 'high'))
  el('hud-toggle-btn').setAttribute('aria-pressed', String(state.hudVisible))
  el('inspector-toggle-btn').setAttribute('aria-pressed', String(state.inspectorVisible))

  const isMotion = state.workspace === 'motion'
  el('turntable-panel').hidden = isMotion
  el('turntable-transport').hidden = isMotion
  el('motion-panel').hidden = !isMotion
  el('motion-transport').hidden = !isMotion

  for (const b of el('heatmap-grid').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.heatmap === state.heatmapMode))
  }
  el('heatmap-active-tag').textContent = HEATMAP_LABELS[state.heatmapMode] ?? 'Off'

  for (const b of el('pose-grid').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.pose === state.pose))
  }
  el('pose-active-tag').textContent = STILL_LABELS[state.pose] ?? state.pose

  for (const b of el('bookmark-list').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.bookmark === state.bookmark))
  }

  for (const b of el('take-list').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.take === state.takeId))
  }
  const activeTake = STRESS_TAKES.find(t => t.id === state.takeId)
  if (activeTake) el('take-active-tag').textContent = `${activeTake.peakG.toFixed(1)} g`

  for (const b of el('speed-switch').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === state.playbackSpeed))
  }

  syncCameraUI()
  syncTransportButtons()
}

function syncCameraUI() {
  const ang = wrapDeg(state.angle)
  el('angle-output').textContent = `${String(ang).padStart(3, '0')}°`
  el('angle-slider').value = String(ang)
  el('camera-readout').textContent = `${ang}° · ${state.zoom.toFixed(2)}×`
  for (const b of el('angle-stops').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.angle) === ang))
  }
}

function syncTransportButtons() {
  const op = el('orbit-play-btn')
  op.textContent = state.orbitPlaying ? '❚❚' : '▶'
  op.setAttribute('aria-pressed', String(state.orbitPlaying))
  const mp = el('motion-play-btn')
  mp.textContent = state.motionPlaying ? '❚❚' : '▶'
  mp.setAttribute('aria-pressed', String(state.motionPlaying))
}

function updateWipeDividerUI() {
  const pct = (state.wipePos * 100).toFixed(2)
  wipeDivider.style.left = `${pct}%`
  wipeDivider.setAttribute('aria-valuenow', String(Math.round(state.wipePos * 100)))
  syncWebGPUCanvases()
}

// ============================================================================
// State Actions
// ============================================================================

async function setWorkspace(ws) {
  if (state.workspace === ws) return
  state.workspace = ws
  state.orbitPlaying = false
  state.motionPlaying = false
  if (ws === 'motion') {
    const tk = STRESS_TAKES.find(t => t.id === state.takeId)
    if (tk?.defaultCamera) {
      state.angle = tk.defaultCamera.angle
      state.pitch = tk.defaultCamera.pitch
      state.zoom = tk.defaultCamera.zoom
      state.offset = tk.defaultCamera.offset
      state.panX = 0
    }
    state.tick = 0
    state.simTime = 0
  }
  for (const pane of panes) resetPaneSimulation(pane)
  syncHeaderUI()
  if (ws === 'motion') drawTimelineMarkers()
  renderFrame(1, true)
}

async function setLayout(layout) {
  if (state.layout === layout) return
  state.layout = layout
  syncHeaderUI()
  await rebuildAllPanes()
}

async function setAthlete(who) {
  if (state.athlete === who) return
  state.athlete = who
  syncHeaderUI()
  isTransitioning = true
  setLoading(true, `Switching athlete to ${who}…`)
  try {
    const kitEntry = arenaById(state.kitId)
    for (const pane of panes) {
      await pane.theory.setAthlete(who)
      pane.theory.setKit?.(kitEntry)
      pane.theory.setLightingMode?.(state.lightingMode)
      pane.theory.setOpticalMode?.(state.opticalMode)
      pane.theory.setHeatmap?.(state.heatmapMode)
      pane.theory.setClothResolution?.(state.clothResolution)
      resetPaneSimulation(pane)
    }
    renderFrame(1, true)
  } finally {
    isTransitioning = false
    setLoading(false)
  }
}

function setKit(kitId) {
  const entry = arenaById(kitId)
  state.kitId = entry.id
  for (const pane of panes) pane.theory.setKit?.(entry)
  needsShadowUpdate = true
  syncHeaderUI()
  renderFrame(1, false)
}

function setLighting(mode) {
  if (!lightingBanks[mode]) return
  state.lightingMode = mode
  for (const pane of panes) {
    pane.studio.applyLighting(mode)
    pane.theory.setLightingMode?.(mode)
  }
  needsShadowUpdate = true
  syncHeaderUI()
  renderFrame(1, false)
}

function setOpticalMode(mode) {
  state.opticalMode = mode === 'hero' ? 'hero' : 'parity'
  for (const pane of panes) pane.theory.setOpticalMode?.(state.opticalMode)
  syncHeaderUI()
  renderFrame(1, true)
}

function setHeatmap(mode) {
  state.heatmapMode = HEATMAP_LABELS[mode] ? mode : 'none'
  for (const pane of panes) pane.theory.setHeatmap?.(state.heatmapMode)
  syncHeaderUI()
  renderFrame(1, true)
}

function setClothResolution(res) {
  state.clothResolution = res === 'high' ? 'high' : 'portable'
  for (const pane of panes) {
    pane.theory.setClothResolution?.(state.clothResolution)
    resetPaneSimulation(pane)
  }
  syncHeaderUI()
  renderFrame(1, true)
}

function selectPose(poseName) {
  if (!STILL_POSES.includes(poseName)) return
  state.pose = poseName
  state.bookmark = ''
  if (state.workspace !== 'turntable') {
    state.workspace = 'turntable'
    state.motionPlaying = false
  }
  for (const pane of panes) resetPaneSimulation(pane)
  syncHeaderUI()
  renderFrame(1, true)
}

async function applyBookmark(bookmarkId) {
  const bm = CAMERA_BOOKMARKS.find(b => b.id === bookmarkId)
  if (!bm) return
  state.bookmark = bm.id
  state.pose = bm.pose
  state.angle = bm.angle
  state.pitch = bm.pitch
  state.zoom = bm.zoom
  state.offset = bm.offset
  state.panX = 0
  state.orbitPlaying = false
  if (state.workspace !== 'turntable') {
    state.workspace = 'turntable'
    state.motionPlaying = false
  }
  if (bm.athlete && bm.athlete !== state.athlete) {
    await setAthlete(bm.athlete)
  } else {
    for (const pane of panes) resetPaneSimulation(pane)
    syncHeaderUI()
    renderFrame(1, true)
  }
}

function selectTake(takeId) {
  const tk = STRESS_TAKES.find(t => t.id === takeId)
  if (!tk) return
  state.takeId = tk.id
  state.tick = 0
  state.simTime = 0
  state.motionPlaying = false
  if (tk.defaultCamera) {
    state.angle = tk.defaultCamera.angle
    state.pitch = tk.defaultCamera.pitch
    state.zoom = tk.defaultCamera.zoom
    state.offset = tk.defaultCamera.offset
    state.panX = 0
  }
  for (const pane of panes) resetPaneSimulation(pane)
  syncHeaderUI()
  drawTimelineMarkers()
  renderFrame(1, true)
}

function seekAllPanesToTick(targetTick) {
  const take = motionFeed.getTake(state.takeId)
  const clamped = clamp(Math.round(targetTick), 0, take.frames.length - 1)
  state.tick = clamped
  state.simTime = clamped * DT
  for (const pane of panes) seekPaneToTick(pane, clamped)
  updateKinematicReadout()
  renderFrame(1, true)
}

function stepMotionTicks(delta) {
  state.motionPlaying = false
  syncTransportButtons()
  seekAllPanesToTick(state.tick + delta)
}

function captureCompositeDataURL() {
  renderFrame(1, false)
  const out = document.createElement('canvas')
  out.width = glCanvas.width
  out.height = glCanvas.height
  const ctx = out.getContext('2d')
  ctx.drawImage(glCanvas, 0, 0)
  const rects = getStageRects()
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i]
    const r = rects[i]
    if (!pane?.webgpuCanvas || !r) continue
    ctx.save()
    const [sx, sy, sw, sh] = r.scissor
    const sxPx = Math.round(sx * stageDpr)
    const syPx = Math.round((stageH - sy - sh) * stageDpr)
    const swPx = Math.round(sw * stageDpr)
    const shPx = Math.round(sh * stageDpr)
    ctx.beginPath()
    ctx.rect(sxPx, syPx, swPx, shPx)
    ctx.clip()
    const dx = Math.round(r.css.left * stageDpr)
    const dy = Math.round(r.css.top * stageDpr)
    const dw = Math.round(r.css.width * stageDpr)
    const dh = Math.round(r.css.height * stageDpr)
    ctx.drawImage(pane.webgpuCanvas, dx, dy, dw, dh)
    ctx.restore()
  }
  return out.toDataURL('image/png')
}

// ============================================================================
// Event Wiring (Mouse Orbit/Pan/Zoom, Wipe Drag, Keyboard, Buttons)
// ============================================================================

function wireEvents() {
  for (const btn of el('workspace-switch').querySelectorAll('button')) {
    btn.onclick = () => setWorkspace(btn.dataset.workspace)
  }
  for (const btn of el('layout-switch').querySelectorAll('button')) {
    btn.onclick = () => setLayout(btn.dataset.layout)
  }
  for (const btn of el('optical-switch').querySelectorAll('button')) {
    btn.onclick = () => setOpticalMode(btn.dataset.optical)
  }
  for (const btn of el('athlete-switch').querySelectorAll('button')) {
    btn.onclick = () => setAthlete(btn.dataset.athlete)
  }
  el('kit-select').onchange = e => setKit(e.target.value)
  el('lighting-select').onchange = e => setLighting(e.target.value)
  el('cloth-res-btn').onclick = () => setClothResolution(state.clothResolution === 'high' ? 'portable' : 'high')
  el('hud-toggle-btn').onclick = () => {
    state.hudVisible = !state.hudVisible
    syncHeaderUI()
  }
  el('inspector-toggle-btn').onclick = () => {
    state.inspectorVisible = !state.inspectorVisible
    syncHeaderUI()
    resizeStage()
    renderFrame(1, false)
  }
  el('screenshot-btn').onclick = () => {
    const a = document.createElement('a')
    a.href = captureCompositeDataURL()
    const tag = state.workspace === 'motion' ? `${state.takeId}-t${state.tick}` : `${state.pose}-${wrapDeg(state.angle)}`
    a.download = `realism-v2-${state.athlete}-${tag}.png`
    a.click()
  }

  for (const btn of el('heatmap-grid').querySelectorAll('button')) {
    btn.onclick = () => setHeatmap(btn.dataset.heatmap)
  }
  for (const btn of el('zoom-presets').querySelectorAll('button')) {
    btn.onclick = () => {
      state.zoom = Number(btn.dataset.zoom)
      state.offset = clamp(state.offset, -0.5, 0.5)
      syncCameraUI()
      renderFrame(1, true)
    }
  }

  // Turntable transport
  el('orbit-play-btn').onclick = () => {
    state.orbitPlaying = !state.orbitPlaying
    syncTransportButtons()
  }
  el('angle-dec-btn').onclick = () => {
    state.orbitPlaying = false
    state.angle = wrapDeg(state.angle - 1)
    syncCameraUI()
    renderFrame(1, false)
  }
  el('angle-inc-btn').onclick = () => {
    state.orbitPlaying = false
    state.angle = wrapDeg(state.angle + 1)
    syncCameraUI()
    renderFrame(1, false)
  }
  el('angle-slider').oninput = e => {
    state.orbitPlaying = false
    state.angle = Number(e.target.value)
    syncCameraUI()
    renderFrame(1, false)
  }
  el('zoom-in-btn').onclick = () => {
    state.zoom = clamp(state.zoom * 1.25, 0.35, 4.5)
    syncCameraUI()
    renderFrame(1, true)
  }
  el('zoom-out-btn').onclick = () => {
    state.zoom = clamp(state.zoom * 0.8, 0.35, 4.5)
    syncCameraUI()
    renderFrame(1, true)
  }
  el('camera-reset-btn').onclick = () => {
    state.orbitPlaying = false
    state.angle = 24
    state.pitch = 0
    state.zoom = 1.0
    state.offset = 0
    state.panX = 0
    syncCameraUI()
    renderFrame(1, true)
  }

  // Motion Lab transport
  el('motion-play-btn').onclick = () => {
    state.motionPlaying = !state.motionPlaying
    syncTransportButtons()
  }
  el('tick-prev-btn').onclick = () => stepMotionTicks(-1)
  el('tick-next-btn').onclick = () => stepMotionTicks(1)
  el('motion-reset-btn').onclick = () => {
    state.motionPlaying = false
    syncTransportButtons()
    seekAllPanesToTick(0)
  }
  el('tick-slider').oninput = e => {
    state.motionPlaying = false
    syncTransportButtons()
    seekAllPanesToTick(Number(e.target.value))
  }
  for (const btn of el('speed-switch').querySelectorAll('button')) {
    btn.onclick = () => {
      state.playbackSpeed = Number(btn.dataset.speed)
      syncHeaderUI()
    }
  }
  el('verify-scrub-btn').onclick = async () => {
    const btn = el('verify-scrub-btn')
    btn.disabled = true
    try {
      await verifyScrubInvariance()
    } finally {
      btn.disabled = false
    }
  }

  // Synchronized Stage Orbit / Pan / Zoom
  let drag = null
  glCanvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    state.orbitPlaying = false
    syncTransportButtons()
    glCanvas.setPointerCapture(e.pointerId)
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      shift: e.shiftKey,
      angle: state.angle,
      pitch: state.pitch,
      offset: state.offset,
      panX: state.panX
    }
  }
  glCanvas.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (drag.shift || e.shiftKey) {
      state.offset = clamp(drag.offset + dy / Math.max(120, stageH * state.zoom), -0.55, 0.55)
      state.panX = clamp(drag.panX - dx / Math.max(120, stageH * state.zoom), -0.65, 0.65)
    } else {
      state.angle = wrapDeg(drag.angle - dx * 260 / Math.max(320, stageW))
      if (state.zoom > 1.35 && Math.abs(dy) > Math.abs(dx) * 1.4 && e.altKey) {
        state.offset = clamp(drag.offset + dy / Math.max(140, stageH * state.zoom), -0.55, 0.55)
      } else {
        state.pitch = clamp(drag.pitch + dy * 0.34, -58, 58)
      }
    }
    syncCameraUI()
    renderFrame(1, false)
  }
  glCanvas.onlostpointercapture = () => { drag = null }
  glCanvas.addEventListener('wheel', e => {
    e.preventDefault()
    state.zoom = clamp(state.zoom * Math.exp(-e.deltaY * 0.0018), 0.35, 4.5)
    syncCameraUI()
    renderFrame(1, true)
  }, {passive: false})

  // Split-Wipe Divider Drag
  let wipeDrag = null
  wipeDivider.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    wipeDivider.setPointerCapture(e.pointerId)
    wipeDrag = e.pointerId
  }
  wipeDivider.onpointermove = e => {
    if (wipeDrag !== e.pointerId) return
    const rect = stageWrap.getBoundingClientRect()
    state.wipePos = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0.04, 0.96)
    updateWipeDividerUI()
    renderFrame(1, false)
  }
  wipeDivider.onlostpointercapture = () => { wipeDrag = null }

  // Keyboard shortcuts
  addEventListener('keydown', e => {
    if (e.altKey || e.metaKey || e.ctrlKey || e.target?.closest?.('select,input')) return
    if (e.code === 'Space' && !e.target?.closest?.('button')) {
      e.preventDefault()
      if (e.repeat) return
      if (state.workspace === 'motion') state.motionPlaying = !state.motionPlaying
      else state.orbitPlaying = !state.orbitPlaying
      syncTransportButtons()
    } else if (e.key === 'h' || e.key === 'H') {
      state.hudVisible = !state.hudVisible
      syncHeaderUI()
    } else if (e.key === 'i' || e.key === 'I') {
      state.inspectorVisible = !state.inspectorVisible
      syncHeaderUI()
      resizeStage()
      renderFrame(1, false)
    } else if (e.key === '[') {
      if (state.workspace === 'motion') stepMotionTicks(-1)
    } else if (e.key === ']') {
      if (state.workspace === 'motion') stepMotionTicks(1)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const step = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 45 : 1)
      state.orbitPlaying = false
      state.angle = wrapDeg(state.angle + step)
      syncCameraUI()
      renderFrame(1, false)
    } else if ((e.key === 'r' || e.key === 'R') && state.workspace === 'motion') {
      seekAllPanesToTick(0)
    }
  })

  new ResizeObserver(() => {
    resizeStage()
    if (state.workspace === 'motion') drawTimelineMarkers()
    renderFrame(1, false)
  }).observe(stageWrap)
}

// ============================================================================
// Main Animation Loop (120 Hz Display + Fixed 200 Hz Motion Substep Clock)
// ============================================================================

function rafLoop(now) {
  const wallDt = Math.min(0.05, Math.max(0, (now - lastFrameMs) / 1000))
  lastFrameMs = now

  if (!isTransitioning && panes.length > 0) {
    let alpha = 1
    if (state.workspace === 'turntable' && state.orbitPlaying) {
      state.angle = (state.angle + wallDt * 34) % 360
      syncCameraUI()
    } else if (state.workspace === 'motion' && state.motionPlaying) {
      const take = motionFeed.getTake(state.takeId)
      const maxTime = (take.frames.length - 1) * DT
      state.simTime += wallDt * state.playbackSpeed
      if (state.simTime >= maxTime) {
        state.simTime = state.simTime % Math.max(DT, maxTime)
        state.tick = 0
        for (const pane of panes) resetPaneSimulation(pane)
      }
      const nextTick = Math.min(take.frames.length - 1, Math.floor(state.simTime / DT) + 1)
      alpha = clamp((state.simTime - (nextTick - 1) * DT) / DT, 0, 1)
      if (nextTick !== state.tick) {
        state.tick = nextTick
        for (const pane of panes) seekPaneToTick(pane, nextTick)
      }
    }
    renderFrame(alpha, false)
  }
  requestAnimationFrame(rafLoop)
}

// ============================================================================
// Deterministic Automation Hook (window.__REALISM_V2__)
// ============================================================================

let resolveReady
const readyPromise = new Promise(resolve => { resolveReady = resolve })

window.__REALISM_V2__ = {
  ready: readyPromise,
  STILL_POSES,
  STRESS_TAKES,
  CAMERA_BOOKMARKS,
  THEORY_IDS,
  getState() {
    return {
      ...state,
      paneTheoryIds: [...state.paneTheoryIds],
      activePanes: panes.map(p => ({index: p.index, theoryId: p.theoryId, backend: p.backend, tick: p.currentTick}))
    }
  },
  async setState(patch = {}) {
    if (patch.hud !== undefined) state.hudVisible = Boolean(patch.hud)
    if (patch.chrome !== undefined) state.chromeVisible = Boolean(patch.chrome)
    if (patch.inspector !== undefined) state.inspectorVisible = Boolean(patch.inspector)
    if (patch.optical !== undefined) state.opticalMode = patch.optical === 'hero' ? 'hero' : 'parity'
    if (patch.heatmap !== undefined && HEATMAP_LABELS[patch.heatmap]) state.heatmapMode = patch.heatmap
    if (patch.lighting !== undefined && lightingBanks[patch.lighting]) state.lightingMode = patch.lighting
    if (patch.kit !== undefined) state.kitId = arenaById(patch.kit).id
    if (patch.clothRes !== undefined) state.clothResolution = patch.clothRes === 'high' ? 'high' : 'portable'
    if (patch.wipe !== undefined) state.wipePos = clamp(Number(patch.wipe), 0.04, 0.96)
    if (patch.speed !== undefined) state.playbackSpeed = Number(patch.speed)

    const nextWorkspace = patch.workspace ?? patch.mode
    if (nextWorkspace === 'motion' || nextWorkspace === 'turntable') {
      state.workspace = nextWorkspace
      state.orbitPlaying = false
      state.motionPlaying = false
    }

    if (patch.bookmark) {
      const bm = CAMERA_BOOKMARKS.find(b => b.id === patch.bookmark)
      if (bm) {
        state.bookmark = bm.id
        state.pose = bm.pose
        state.angle = bm.angle
        state.pitch = bm.pitch
        state.zoom = bm.zoom
        state.offset = bm.offset
        state.panX = 0
        if (bm.athlete && !patch.athlete) patch.athlete = bm.athlete
      }
    }
    if (patch.pose && STILL_POSES.includes(patch.pose)) state.pose = patch.pose
    if (patch.take && STRESS_TAKES.some(t => t.id === patch.take)) {
      state.takeId = patch.take
      state.tick = 0
      state.simTime = 0
    }
    if (patch.angle !== undefined) state.angle = wrapDeg(Number(patch.angle))
    if (patch.pitch !== undefined) state.pitch = clamp(Number(patch.pitch), -58, 58)
    if (patch.zoom !== undefined) state.zoom = clamp(Number(patch.zoom), 0.35, 4.5)
    if (patch.offset !== undefined) state.offset = clamp(Number(patch.offset), -0.55, 0.55)
    if (patch.panX !== undefined) state.panX = clamp(Number(patch.panX), -0.65, 0.65)

    let needRebuild = false
    if (patch.layout) {
      const parsed = parseLayout(patch.layout)
      if (parsed && parsed !== state.layout) {
        state.layout = parsed
        needRebuild = true
      }
    }
    if (Array.isArray(patch.panes)) {
      for (let i = 0; i < Math.min(4, patch.panes.length); i++) {
        if (THEORY_IDS.includes(patch.panes[i]) && state.paneTheoryIds[i] !== patch.panes[i]) {
          state.paneTheoryIds[i] = patch.panes[i]
          needRebuild = true
        }
      }
    }

    const athleteChanged = patch.athlete && (patch.athlete === 'male' || patch.athlete === 'female') && patch.athlete !== state.athlete
    if (athleteChanged) state.athlete = patch.athlete

    syncHeaderUI()
    resizeStage()

    if (needRebuild) {
      await rebuildAllPanes()
    } else if (athleteChanged) {
      const kitEntry = arenaById(state.kitId)
      for (const pane of panes) {
        await pane.theory.setAthlete(state.athlete)
        pane.theory.setKit?.(kitEntry)
      }
    }

    const kitEntry = arenaById(state.kitId)
    for (const pane of panes) {
      pane.studio.applyLighting(state.lightingMode)
      pane.theory.setKit?.(kitEntry)
      pane.theory.setLightingMode?.(state.lightingMode)
      pane.theory.setOpticalMode?.(state.opticalMode)
      pane.theory.setHeatmap?.(state.heatmapMode)
      pane.theory.setClothResolution?.(state.clothResolution)
      resetPaneSimulation(pane)
    }

    if (state.workspace === 'motion') {
      drawTimelineMarkers()
      if (patch.tick !== undefined) {
        seekAllPanesToTick(Number(patch.tick))
      }
    }
    if (patch.playing !== undefined) {
      if (state.workspace === 'motion') state.motionPlaying = Boolean(patch.playing)
      else state.orbitPlaying = Boolean(patch.playing)
      syncTransportButtons()
    }

    updateWipeDividerUI()
    renderFrame(1, true)
    return this.getState()
  },
  stepTicks(n = 1) {
    stepMotionTicks(n)
    return {tick: state.tick, time: state.simTime}
  },
  seekTick(tick) {
    seekAllPanesToTick(tick)
    return {tick: state.tick, time: state.simTime}
  },
  renderNow() {
    renderFrame(1, true)
  },
  getTelemetry() {
    const glPaneCount = Math.max(1, panes.filter(p => p.backend === 'webgl2').length)
    const snap = state.workspace === 'motion'
      ? motionFeed.sampleTake(state.takeId, state.tick)
      : motionFeed.getStill(state.pose)
    return {
      fps: measuredFps,
      glTotalGpuMs: lastGlGpuMs,
      workspace: state.workspace,
      layout: state.layout,
      opticalMode: state.opticalMode,
      athlete: state.athlete,
      pose: state.pose,
      takeId: state.takeId,
      tick: state.tick,
      snapshot: {
        time: snap.time,
        contactG: snap.contactG,
        bedY: snap.bedY,
        flipRate: snap.flipRate,
        twistRate: snap.twistRate,
        launchImpulse: snap.launchImpulse
      },
      panes: panes.map(p => ({
        index: p.index,
        theoryId: p.theoryId,
        backend: p.backend,
        frameCpuMs: p.lastCpuMs,
        estimatedGpuMs: p.backend === 'webgl2' && lastGlGpuMs != null ? lastGlGpuMs / glPaneCount : (p.theory.getTelemetry?.()?.gpuMs ?? null),
        telemetry: p.theory.getTelemetry?.() ?? {}
      }))
    }
  },
  verifyScrubInvariance,
  captureCompositeDataURL,
  async benchmarkFrames(count = 60) {
    const cpuSamples = []
    const gpuSamples = []
    const tStart = performance.now()
    for (let i = 0; i < count; i++) {
      if (state.workspace === 'motion') {
        const take = motionFeed.getTake(state.takeId)
        const next = (state.tick + 1) % take.frames.length
        seekAllPanesToTick(next)
      } else {
        state.angle = (state.angle + 2) % 360
        renderFrame(1, false)
      }
      const frameCpu = panes.reduce((acc, p) => acc + p.lastCpuMs, 0)
      cpuSamples.push(frameCpu)
      if (lastGlGpuMs != null) gpuSamples.push(lastGlGpuMs)
      await new Promise(r => requestAnimationFrame(r))
    }
    const elapsedMs = performance.now() - tStart
    cpuSamples.sort((a, b) => a - b)
    const p95Idx = Math.min(cpuSamples.length - 1, Math.floor(cpuSamples.length * 0.95))
    return {
      count,
      elapsedMs,
      fps: (count * 1000) / Math.max(1, elapsedMs),
      avgCpuMs: cpuSamples.reduce((a, b) => a + b, 0) / cpuSamples.length,
      p95CpuMs: cpuSamples[p95Idx] ?? 0,
      avgGpuMs: gpuSamples.length ? gpuSamples.reduce((a, b) => a + b, 0) / gpuSamples.length : null,
      panes: this.getTelemetry().panes
    }
  }
}

// ============================================================================
// Bootstrap
// ============================================================================

async function boot() {
  populateControls()
  syncHeaderUI()
  wireEvents()
  resizeStage()
  await rebuildAllPanes()
  if (state.workspace === 'motion') {
    drawTimelineMarkers()
    if (state.tick > 0) seekAllPanesToTick(state.tick)
  }
  renderFrame(1, true)
  resolveReady(window.__REALISM_V2__)
  requestAnimationFrame(rafLoop)
}

boot().catch(err => {
  console.error('Realism v2 Studio boot failed:', err)
})
