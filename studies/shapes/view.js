import {Group, OrthographicCamera, Scene, Vector3, WebGLRenderer} from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {createAthlete} from '../../pose/athlete.js'
import {measure, sockSupport} from '../../web/anatomy.js'
import {soleSupport} from '../../web/visuals/contact.js'
import {createTrampoline} from '../trampoline/model.js'
import {performanceAthlete, lighting} from '../../web/visuals/athlete.js'
import {fitArms, fittedPose} from '../../web/visuals/positions.js'
import {stillPose} from '../../web/visuals/stills.js'
import {clamp, fps, rollAt} from './motion.js'
import {minZoom, maxZoom} from './drafts.js'

const names = {Side: 0, '¾': Math.PI / 5, Front: Math.PI / 2}
const rad = Math.PI / 180

// Work in model space while skinning. Rotate about the same centre of mass
// as the game so the athlete doesn't drift when the legs swing forward.
function actor(rig, diagram = false) {
  const pivot = new Group()
  pivot.add(rig.root)
  return {rig, pivot, pose({pose, yaw}, draft, frame, flip, transformsOnly = false) {
    pivot.rotation.set(0, 0, 0)
    pivot.position.set(0, 0, 0)
    rig.root.position.set(0, 0, 0)
    pivot.updateMatrixWorld()
    rig.applyPose(diagram ? fittedPose(pose) : pose, diagram || transformsOnly)
    rig.root.position.copy(measure(rig, 'center').center).negate()
    pivot.rotation.set(0, rad * yaw, rollAt(draft, frame, flip), 'ZYX')
    pivot.updateMatrixWorld()
    if (draft.launch && frame < draft.launch.push) {
      const t = frame / draft.launch.push
      // Track the feet during extension, then follow the centre of mass.
      pivot.position.set(-sockSupport(rig).footX * (1 - t ** 4), -.42 * (1 - t * t), 0)
      pivot.updateMatrixWorld()
    }
  }}
}

function project(camera, aspect, draft, flip) {
  // Keep a fixed scale through the entire transition, including the toe
  // extent of an inverted layout. Leave room for the on-canvas controls.
  const compact = draft.id === 'tuck-pike' || draft.id === 'pike-tuck'
  const height = draft.launch ? 3.38 : compact ? (flip ? 2.05 : 1.68) : (flip ? 2.86 : 2.46)
  const span = Math.max(height, (draft.launch ? 2.85 : compact ? 1.83 : flip ? 2.55 : 1.98) / aspect)
  const y = draft.launch ? -.1 : flip ? 0 : compact ? -.035 : -.115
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

// The preview follows the athlete after toe-off. Move the bed out of the
// field of view on a short ballistic rise, independent of the flip switch.
function clearance(draft, frame) {
  const time = clamp((frame - draft.launch.push) / fps, 0, .6)
  return 6 * time - 4.905 * time * time
}

function diagram(ctx, camera, figure, sample, draft, frame, flip, x, width, height) {
  figure.pose(sample, draft, frame, flip)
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
  if (draft.launch) {
    const gap = clearance(draft, frame)
    const low = frame <= draft.launch.push ? sockSupport(figure.rig).minY : -1.25 - gap
    const y = height * (1 - new Vector3(0, low, 0).project(camera).y) / 2
    const dip = .24 * clamp(1 - frame / draft.launch.push, 0, 1) * scale
    ctx.beginPath()
    ctx.moveTo(x, y - dip)
    ctx.quadraticCurveTo(x + width / 2, y + dip, x + width, y - dip)
    ctx.strokeStyle = '#91a3b5'
    ctx.lineWidth = Math.max(2, .023 * scale)
    ctx.stroke()
  }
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

let thumbnails
export function filmstrip(canvas, draft, at, flip, count, duration) {
  const w = canvas.width = canvas.clientWidth * 2
  const h = canvas.height = canvas.clientHeight * 2
  if (!w || !h) return
  const ctx = canvas.getContext('2d')
  thumbnails ??= skeleton()
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20)
  camera.position.set(1.5, 0, 5)
  camera.lookAt(0, 0, 0)
  project(camera, w / (count * h), draft, flip)
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1)
    const f = Math.min(draft.frames, t * duration)
    diagram(ctx, camera, thumbnails, at(f), draft, f, flip, w * i / count, w / count, h)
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
  let renderer, athlete, ctx, state, trampoline, support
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

  // Keep the selected direction editable even when it is on the left.
  const onLeft = () => state.compare === 'directions' && state.draft.direction === 'forward'
  function point(key, trial) {
    if (trial) {
      const {at, draft, frame, flip} = state
      athlete.pose({pose: trial, yaw: at(frame).yaw}, draft, frame, flip, true)
    }
    const p = new Vector3().setFromMatrixPosition(athlete.rig.joints[key].matrixWorld).project(camera)
    const width = canvas.clientWidth / (state.compare ? 2 : 1)
    return {x: (onLeft() ? width : canvas.clientWidth) - (1 - p.x) * width / 2, y: (1 - p.y) * canvas.clientHeight / 2}
  }

  // Align the actual sock meshes with the deformed competition bed.
  // Cache the release height by sampler so scrubbing never depends on
  // having played the preceding frame. Each side has its own lift time.
  const releases = new WeakMap()
  function drawPose(draft, at, frame, flip) {
    if (trampoline) trampoline.root.visible = !!draft.launch
    if (!draft.launch) return athlete.pose(at(frame), draft, frame, flip)
    if (!trampoline) {
      trampoline = createTrampoline()
      scene.add(trampoline.root)
      support = soleSupport(athlete.rig, trampoline.bed)
    }
    const {push} = draft.launch
    if (frame > push && !releases.has(at)) {
      athlete.pose(at(push), draft, push, flip)
      releases.set(at, sockSupport(athlete.rig).minY)
    }
    athlete.pose(at(frame), draft, frame, flip)
    trampoline.setDeflection(frame < push ? .31 * Math.cos(Math.PI / 2 * frame / push) : 0)
    if (frame <= push) {
      trampoline.root.position.y = -support(0, -Infinity)
      if (frame === push) releases.set(at, trampoline.root.position.y)
    } else {
      trampoline.root.position.y = releases.get(at) - clearance(draft, frame)
    }
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!state || !w || !h) return
    const {at, other, draft, frame, compare, flip, elapsed} = state
    const width = w / (compare ? 2 : 1)
    project(camera, width / h, draft, flip)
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
    function show(d, sample, f, x) {
      if (!renderer) return diagram(ctx, camera, athlete, sample(f), d, f, flip, x, width, h)
      drawPose(d, sample, f, flip)
      renderer.setScissor(x, 0, width, h)
      renderer.setViewport(x, 0, width, h)
      renderer.render(scene, camera)
    }
    // In a duration comparison the shorter motion holds its end pose.
    // Matching percentages instead would make every retime look identical.
    if (compare) show(other.draft, other.at, Math.min(elapsed, other.draft.frames), onLeft() ? width : 0)
    show(draft, at, frame, onLeft() ? 0 : w - width)
    renderer?.setScissorTest(false)
    if (state.handles) for (const button of state.handles.children) {
      const {x, y} = point(button.dataset.joint)
      button.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    }
  }

  // Look just over the near pad so the loaded bed never hides the feet.
  const pitch = name => state?.draft.launch ? {Side: .4, '¾': .31, Front: .22}[name] : 0
  const selectedView = () => {
    const yaw = controls.getAzimuthalAngle()
    const tilt = Math.PI / 2 - controls.getPolarAngle()
    return Object.keys(names).find(k => Math.abs(tilt - pitch(k)) < .01 && Math.abs(names[k] - yaw) < .01)
  }
  function report() {
    onCamera({view: selectedView() ?? '', percent: Math.round(100 * camera.zoom)})
    draw()
  }
  function restore({azimuth, polar, zoom}) {
    camera.position.setFromSphericalCoords(5, polar, azimuth)
    camera.zoom = zoom
    if (!controls.update()) report()
  }
  function view(name) {
    restore({azimuth: names[name], polar: Math.PI / 2 - pitch(name), zoom: 1})
  }
  controls.addEventListener('change', report)
  const resize = new ResizeObserver(draw)
  resize.observe(canvas)
  view('¾')
  return {
    mode: renderer ? '3d' : 'joints', view, point, restore,
    camera: () => ({azimuth: controls.getAzimuthalAngle(), polar: controls.getPolarAngle(), zoom: camera.zoom}),
    update(next) {
      const preset = !!state?.draft.launch !== !!next.draft.launch && selectedView()
      state = next
      if (preset) restore({azimuth: names[preset], polar: Math.PI / 2 - pitch(preset), zoom: camera.zoom})
      else draw()
    },
    zoom(factor) {
      camera.zoom = factor ? clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom) : 1
      report()
    },
    dispose() { resize.disconnect(); controls.dispose(); trampoline?.dispose(); renderer?.dispose() }
  }
}
