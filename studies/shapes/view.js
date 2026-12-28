import {Group, OrthographicCamera, Scene, Vector3, WebGLRenderer} from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {measure} from '../../web/anatomy.js'
import {displayRig} from '../../web/visuals/rig.js'
import {performanceAthlete, lighting} from '../../web/visuals/athlete.js'
import {contactLight} from '../../web/visuals/contact-light.js'
import {createTrampoline} from '../trampoline/model.js'
import {figure} from './figure.js'

function project(camera, aspect, takeoff) {
  const span = takeoff ? Math.max(3.22, 2.78 / aspect) : Math.max(2.68, 2.46 / aspect)
  camera.left = -span * aspect / 2
  camera.right = -camera.left
  camera.top = span / 2
  camera.bottom = -camera.top
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

// The small diagrams project real rig joints from individual game ticks.
function diagram(ctx, camera, rig, x, width, height) {
  const {joints, sides} = rig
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

let thumbnails
export function filmstrip(canvas, take, count, athlete) {
  const w = canvas.width = canvas.clientWidth * 2
  const h = canvas.height = canvas.clientHeight * 2
  if (!w || !h) return
  const ctx = canvas.getContext('2d')
  const rig = thumbnails ??= displayRig(athlete)
  const pivot = new Group()
  pivot.add(rig.root)
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20)
  camera.position.set(1.4, 0, 5)
  camera.lookAt(0, 0, 0)
  project(camera, w / (count * h), false)
  for (let i = 0; i < count; i++) {
    const frame = take.frames[Math.round(i / (count - 1) * (take.frames.length - 1))]
    pivot.rotation.set(0, 0, 0)
    rig.root.position.set(0, 0, 0)
    pivot.updateMatrixWorld(true)
    rig.applyPose(frame.pose, true)
    rig.root.position.copy(measure(rig, 'center').center).negate()
    pivot.rotation.set(0, -frame.yaw, frame.visualAngle ?? frame.angle, 'ZYX')
    pivot.updateMatrixWorld(true)
    diagram(ctx, camera, rig, w * i / count, w / count, h)
  }
}

// Look over the near rail at full compression. Once a clip starts in
// flight, a flatter side view makes it easier to see the fold.
const takeoffView = {azimuth: .63, polar: Math.PI / 2 - .69, zoom: 1}
const airborneView = {azimuth: .32, polar: Math.PI / 2 - .13, zoom: 1}

export async function studioView(canvas, athlete) {
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true})
  const rig = context ? await performanceAthlete(athlete) : displayRig(athlete)
  const trampoline = createTrampoline()
  const actor = figure(rig, trampoline)
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20)
  const lens = camera.clone()
  camera.position.z = 5
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = .55
  controls.maxZoom = 3.5
  controls.rotateSpeed = .6
  const scene = new Scene()
  let renderer, ctx, aim, shadows, state
  if (context) {
    renderer = new WebGLRenderer({canvas, context, alpha: true, antialias: true})
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    renderer.autoClear = false
    scene.add(actor.pivot, trampoline.root)
    aim = lighting(scene, renderer)
    shadows = contactLight(trampoline, rig)
  } else {
    ctx = canvas.getContext('2d')
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!state || !w || !h) return
    const {takes, cursor} = state
    const stacked = takes.length === 2 && h > w
    canvas.parentElement.dataset.stacked = stacked
    const width = stacked ? w : w / takes.length
    const height = stacked ? h / 2 : h
    project(camera, width / height, takes[0].lift !== null)
    if (renderer) {
      const ratio = renderer.getPixelRatio()
      if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
        renderer.setSize(w, h, false)
      }
      renderer.clear()
      renderer.setScissorTest(true)
    } else {
      canvas.width = w * 2
      canvas.height = h * 2
      ctx.scale(2, 2)
    }
    for (const [i, take] of takes.entries()) {
      const frame = take.frames[cursor]
      const position = actor.place(frame)
      const x = stacked ? 0 : i * width
      const y = stacked ? i * height : 0
      // Track the centre of mass with just the camera. Both the apparatus
      // and the athlete keep their original Free Play world coordinates.
      lens.copy(camera)
      lens.position.add(position)
      lens.updateMatrixWorld()
      if (renderer) {
        aim(position)
        shadows()
        renderer.setScissor(x, h - y - height, width, height)
        renderer.setViewport(x, h - y - height, width, height)
        renderer.render(scene, lens)
      } else {
        ctx.save()
        ctx.translate(0, y)
        diagram(ctx, lens, rig, x, width, height)
        ctx.restore()
      }
    }
    renderer?.setScissorTest(false)
  }

  let automatic = true
  function restore(settings, takeoff = state?.takes[0].lift !== null) {
    const {azimuth, polar, zoom} = settings ?? (takeoff ? takeoffView : airborneView)
    automatic = !settings
    camera.position.setFromSphericalCoords(5, polar, azimuth)
    camera.zoom = zoom
    if (!controls.update()) draw()
  }
  controls.addEventListener('start', () => { automatic = false })
  controls.addEventListener('change', draw)
  const resize = new ResizeObserver(draw)
  resize.observe(canvas)
  return {
    mode: renderer ? '3d' : 'joints', restore,
    camera: () => ({azimuth: controls.getAzimuthalAngle(), polar: controls.getPolarAngle(), zoom: camera.zoom}),
    update(next) {
      const takeoff = next.takes[0].lift !== null
      const changeView = automatic && takeoff !== (state?.takes[0].lift !== null)
      state = next
      if (changeView) restore(undefined, takeoff)
      else draw()
    },
    dispose() { resize.disconnect(); controls.dispose(); trampoline.dispose(); renderer?.dispose() }
  }
}
