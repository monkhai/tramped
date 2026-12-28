import {Group, OrthographicCamera, Scene, Vector3, WebGLRenderer} from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {createAthlete} from '../../pose/athlete.js'
import {measure} from '../../web/anatomy.js'
import {performanceAthlete, lighting} from '../../web/visuals/athlete.js'
import {fitArms, fittedPose} from '../../web/visuals/positions.js'
import {stillPose} from '../../web/visuals/stills.js'
import {clamp} from './motion.js'
import {minZoom, maxZoom} from './drafts.js'

const names = {Side: 0, '¾': Math.PI / 5, Front: Math.PI / 2}
const rad = Math.PI / 180

// Work in model space while skinning. Rotate about the same centre of mass
// as the game so the athlete doesn't drift when the legs swing forward.
function actor(rig, diagram = false) {
  const pivot = new Group()
  pivot.add(rig.root)
  return {rig, pivot, pose({pose, yaw}, roll, transformsOnly = false) {
    pivot.rotation.set(0, 0, 0)
    rig.root.position.set(0, 0, 0)
    pivot.updateMatrixWorld()
    rig.applyPose(diagram ? fittedPose(pose) : pose, diagram || transformsOnly)
    rig.root.position.copy(measure(rig, 'center').center).negate()
    pivot.rotation.set(0, rad * yaw, roll, 'ZYX')
    pivot.updateMatrixWorld()
  }}
}

function project(camera, aspect, compact, flip) {
  // Keep a fixed scale through the entire transition, including the toe
  // extent of an inverted layout. Leave room for the on-canvas controls.
  const height = compact ? 1.68 : 2.46
  const span = Math.max(height, (compact ? 1.83 : flip ? 2.55 : 1.98) / aspect)
  const y = flip ? 0 : compact ? -.035 : -.115
  camera.left = -span * aspect / 2
  camera.right = -camera.left
  camera.top = span / 2 + y
  camera.bottom = -span / 2 + y
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

// Use a lightweight projection of the real bones in the filmstrip. One
// measuring rig can update every thumbnail during a drag, even without GL.
function skeleton() {
  const rig = createAthlete({contactsOnly: true, arms: fitArms})
  rig.applyPose(fittedPose(stillPose('pike')), true)
  return actor(rig, true)
}

function diagram(ctx, camera, figure, sample, roll, x, width, height) {
  figure.pose(sample, roll)
  const {joints, sides} = figure.rig
  const at = joint => new Vector3().setFromMatrixPosition(joint.matrixWorld).project(camera)
  const parts = []
  function bone(a, b, thickness, color) {
    const u = at(a), v = at(b)
    parts.push({u, v, thickness, color, depth: u.z + v.z})
  }
  const {hip, lumbar, middle, chest, neck, head} = joints
  bone(hip, lumbar, .18, '#8f98de')
  bone(lumbar, middle, .19, '#969fe2')
  bone(middle, chest, .21, '#9ca5e9')
  bone(chest, neck, .21, '#a5aef5')
  bone(neck, head, .125, '#c7bfd3')
  for (const s of sides) {
    const far = at(s.shoulder).z > at(neck).z
    bone(s.shoulder, s.elbow, .102, far ? '#85869d' : '#dfd5cb')
    bone(s.elbow, s.wrist, .084, far ? '#9896ab' : '#efe0d3')
    bone(s.wrist, s.hand, .067, far ? '#9193a4' : '#e7dcda')
    bone(s.thigh, s.knee, .152, far ? '#979aad' : '#d8dbe9')
    bone(s.knee, s.ankle, .107, far ? '#9193a4' : '#d1d3e3')
    bone(s.ankle, s.toe, .08, '#b6b9c7')
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, 0, width, height)
  ctx.clip()
  ctx.lineCap = 'round'
  const scale = height * camera.zoom / (camera.top - camera.bottom)
  for (const {u, v, thickness, color} of parts.sort((a, b) => b.depth - a.depth)) {
    ctx.beginPath()
    ctx.moveTo(x + width * (1 + u.x) / 2, height * (1 - u.y) / 2)
    ctx.lineTo(x + width * (1 + v.x) / 2, height * (1 - v.y) / 2)
    ctx.strokeStyle = color
    ctx.lineWidth = thickness * scale
    ctx.stroke()
  }
  const p = at(head).lerp(at(neck), .3)
  ctx.beginPath()
  ctx.arc(x + width * (1 + p.x) / 2, height * (1 - p.y) / 2, .111 * scale, 0, Math.PI * 2)
  ctx.fillStyle = '#efe0d3'
  ctx.fill()
  ctx.restore()
}

const compact = id => id === 'tuck-pike' || id === 'pike-tuck'
const angle = (draft, t, flip) => flip ? t * Math.PI * (draft.direction === 'forward' ? -1 : 1) : 0

let thumbnails
export function filmstrip(canvas, draft, at, flip, count) {
  const w = canvas.width = canvas.clientWidth * 2
  const h = canvas.height = canvas.clientHeight * 2
  if (!w || !h) return
  const ctx = canvas.getContext('2d')
  thumbnails ??= skeleton()
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20)
  camera.position.set(1.5, 0, 5)
  camera.lookAt(0, 0, 0)
  project(camera, w / (count * h), compact(draft.id), flip)
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1)
    diagram(ctx, camera, thumbnails, at(t * draft.frames), angle(draft, t, flip), w * i / count, w / count, h)
  }
}

export async function studioView(canvas, onCamera, athleteName) {
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20)
  camera.position.z = 5
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = minZoom
  controls.maxZoom = maxZoom
  controls.rotateSpeed = .6
  const scene = new Scene()
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true})
  let renderer, athlete, ctx, state
  if (context) {
    renderer = new WebGLRenderer({canvas, context, alpha: true, antialias: true})
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    renderer.autoClear = false
    athlete = actor(await performanceAthlete(athleteName))
    scene.add(athlete.pivot)
    lighting(scene, renderer)(new Vector3())
  } else {
    ctx = canvas.getContext('2d')
    athlete = skeleton()
  }

  // Project trial poses through the live camera for Pose Studio's drag solver.
  // During comparison, only the right-hand view can be edited.
  function point(key, trial) {
    if (trial) {
      const {at, draft, frame, flip} = state
      athlete.pose({pose: trial, yaw: at(frame).yaw}, angle(draft, frame / draft.frames, flip), true)
    }
    const p = new Vector3().setFromMatrixPosition(athlete.rig.joints[key].matrixWorld).project(camera)
    const width = canvas.clientWidth / (state.compare ? 2 : 1)
    return {x: canvas.clientWidth - (1 - p.x) * width / 2, y: (1 - p.y) * canvas.clientHeight / 2}
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!state || !w || !h) return
    const {at, original, draft, frame, compare, flip, elapsed} = state
    const width = w / (compare ? 2 : 1)
    project(camera, width / h, compact(draft.id), flip)
    if (renderer) {
      if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
          canvas.height !== Math.floor(h * renderer.getPixelRatio())) renderer.setSize(w, h, false)
      renderer.clear()
      renderer.setScissorTest(true)
    } else {
      canvas.width = w * 2
      canvas.height = h * 2
      ctx.scale(2, 2)
    }
    function show(sample, progress, x) {
      const roll = angle(draft, progress, flip)
      if (!renderer) return diagram(ctx, camera, athlete, sample, roll, x, width, h)
      athlete.pose(sample, roll)
      renderer.setScissor(x, 0, width, h)
      renderer.setViewport(x, 0, width, h)
      renderer.render(scene, camera)
    }
    // In a duration comparison the shorter motion holds its end pose.
    // Matching percentages instead would make every retime look identical.
    if (compare) show(original.at(elapsed), Math.min(1, elapsed / original.frames), 0)
    show(at(frame), frame / draft.frames, w - width)
    renderer?.setScissorTest(false)
    if (state.handles) for (const button of state.handles.children) {
      const {x, y} = point(button.dataset.joint)
      button.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    }
  }

  function report() {
    const yaw = controls.getAzimuthalAngle()
    const flat = Math.abs(controls.getPolarAngle() - Math.PI / 2) < .01
    const view = Object.keys(names).find(k => flat && Math.abs(names[k] - yaw) < .01)
    onCamera({view: view ?? '', percent: Math.round(100 * camera.zoom)})
    draw()
  }
  function restore({azimuth, polar, zoom}) {
    camera.position.setFromSphericalCoords(5, polar, azimuth)
    camera.zoom = zoom
    if (!controls.update()) report()
  }
  function view(name) {
    restore({azimuth: names[name], polar: Math.PI / 2, zoom: 1})
  }
  controls.addEventListener('change', report)
  const resize = new ResizeObserver(draw)
  resize.observe(canvas)
  view('¾')
  return {
    mode: renderer ? '3d' : 'joints', view, point, restore,
    camera: () => ({azimuth: controls.getAzimuthalAngle(), polar: controls.getPolarAngle(), zoom: camera.zoom}),
    update(next) { state = next; draw() },
    zoom(factor) {
      camera.zoom = factor ? clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom) : 1
      report()
    },
    dispose() { resize.disconnect(); controls.dispose(); renderer?.dispose() }
  }
}
