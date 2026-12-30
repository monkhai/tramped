import {Group, MathUtils, OrthographicCamera, Plane, Scene, Vector3, WebGLRenderer} from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {measure} from '../../web/anatomy.js'
import {castRig} from '../../web/visuals/rig.js'
import {performanceAthlete, lighting} from '../../web/visuals/athlete.js'
import {gameLighting} from '../../web/visuals/game-light.js'
import {fitLeotard} from '../../web/arenas/fabric.js'
import {gym} from '../../web/arenas/catalog.js'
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
  const rig = thumbnails ??= castRig(athlete)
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
    const center = measure(rig, 'center').center
    if (frame.displayPose) rig.applyPose(frame.displayPose, true)
    rig.root.position.copy(center).negate()
    pivot.rotation.set(0, -frame.yaw, frame.visualAngle ?? frame.angle, 'ZYX')
    pivot.updateMatrixWorld(true)
    diagram(ctx, camera, rig, w * i / count, w / count, h)
  }
}

// Look over the near rail at full compression. Once a clip starts in
// flight, a flatter side view makes it easier to see the fold.
const takeoffView = {azimuth: .63, polar: Math.PI / 2 - .69, zoom: 1}
// Contact drafts use a fixed camera so the full descent and bed travel
// remain visible together, including the soles at maximum compression.
const contactView = {azimuth: 0, polar: Math.PI / 2 - .14, zoom: .74}
const contactTarget = new Vector3(0, 1.04, 0)
const airborneView = {azimuth: .32, polar: Math.PI / 2 - .13, zoom: 1}
const showsBed = take => take.lift !== null || take.contact !== undefined

export async function studioView(canvas, athlete) {
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true})
  const [rig, look] = context ? await Promise.all([
    performanceAthlete(athlete), gameLighting(athlete, {cutout: true})
  ]) : [castRig(athlete)]
  const trampoline = createTrampoline()
  look?.trampoline(trampoline)
  const actor = figure(rig, trampoline)
  const section = new Plane(new Vector3(0, 0, -1), .24)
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
    scene.add(actor.pivot, trampoline.root)
    aim = lighting(scene, renderer, false, look.keyPosition)
    fitLeotard(rig)(gym)
    look.light(scene, rig, trampoline)
    shadows = look.contact(trampoline, rig)
    // In profile the near rail obscures the legs during compression.
    // Cut away only the near side of the apparatus in draft views.
    trampoline.root.traverse(object => {
      if (object.material) object.material.clippingPlanes = [section]
    })
  } else {
    ctx = canvas.getContext('2d')
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!state || !w || !h) return
    const {take, cursor} = state
    project(camera, w / h, showsBed(take))
    const drawFrame = actor.place(take.frames[cursor])
    const {position} = drawFrame
    lens.copy(camera)
    // At the overview scale the hardware stays still. As the reviewer
    // zooms in, recenter on the body so the feet stay in the close-up.
    const follow = take.draft ? MathUtils.smoothstep(camera.zoom, contactView.zoom, 1.15) : 1
    lens.position.addScaledVector(contactTarget, 1 - follow).addScaledVector(position, follow)
    lens.updateMatrixWorld()
    if (renderer) {
      const ratio = renderer.getPixelRatio()
      if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
        renderer.setSize(w, h, false)
      }
      renderer.localClippingEnabled = !!take.draft
      section.normal.set(-camera.position.x, 0, -camera.position.z).normalize()
      aim(position)
      // The cutout uses one render pass. Let it set the transparent clear
      // colour before clearing, including on the first paused frame.
      look.draw(renderer, scene, lens, {...drawFrame, shadows})
    } else {
      canvas.width = w * 2
      canvas.height = h * 2
      ctx.scale(2, 2)
      diagram(ctx, lens, rig, 0, w, h)
    }
  }

  const home = take => take.draft ? contactView : showsBed(take) ? takeoffView : airborneView
  function atHome() {
    const {azimuth, polar, zoom} = home(state.take)
    return Math.abs(azimuth - controls.getAzimuthalAngle()) < 1e-6 &&
      Math.abs(polar - controls.getPolarAngle()) < 1e-6 && Math.abs(zoom - camera.zoom) < 1e-6
  }
  function restore(settings) {
    const {azimuth, polar, zoom} = settings ?? home(state.take)
    camera.position.setFromSphericalCoords(5, polar, azimuth)
    camera.zoom = zoom
    if (!controls.update()) draw()
  }
  controls.addEventListener('change', draw)
  const resize = new ResizeObserver(draw)
  resize.observe(canvas)
  return {
    mode: renderer ? '3d' : 'joints', restore,
    camera: () => ({azimuth: controls.getAzimuthalAngle(), polar: controls.getPolarAngle(), zoom: camera.zoom}),
    update(next) {
      const changeView = state?.take.id !== next.take.id || state?.take.direction !== next.take.direction ||
        state?.camera !== next.camera
      const refit = state && !!state.take.draft !== !!next.take.draft && atHome()
      state = next
      if (changeView) restore(next.camera)
      else if (refit) restore()
      else draw()
    },
    dispose() { resize.disconnect(); controls.dispose(); trampoline.dispose(); renderer?.dispose() }
  }
}
