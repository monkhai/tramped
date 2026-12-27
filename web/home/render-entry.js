// Art export only. Sample the same Watch pass replay as both Double Mini games.
import * as T from 'three'
import {performanceAthlete, lighting} from '../visuals/athlete.js'
import {visibleBounds} from '../cast/framing.js'
import {measure} from '../anatomy.js'
import {bodyMeter, poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {replay} from '../dmt/replay.js'
import {stride} from '../dmt/stride.js'
import {entryAnchor} from '../dmt/entry-contact.js'
import {apparatus} from '../dmt/apparatus.js'
import {gameLighting} from '../visuals/game-light.js'
import {materials} from '../dmt/materials.js'

async function portrait(athlete, width, height) {
  const [rig, look] = await Promise.all([performanceAthlete(athlete), gameLighting(athlete, {cutout:true})])
  const scene = new T.Scene()
  const renderer = new T.WebGLRenderer({alpha:true, antialias:true, preserveDrawingBuffer:true})
  renderer.setSize(width, height, false)
  const aim = lighting(scene, renderer, true, look.keyPosition)
  const course = new T.Group()
  scene.add(course)
  look.light(scene, rig)
  function capture(camera, target, frame) {
    look.venue(course, null)
    aim(target)
    scene.updateMatrixWorld(true)
    look.draw(renderer, scene, camera, frame)
    const png = renderer.domElement.toDataURL().split(',')[1]
    renderer.dispose()
    return png
  }
  return {rig, scene, course, look, capture}
}

async function entry(saved, athlete) {
  const clips = session(poses, saved).clips
  const pass = replay({}, bodyMeter(), null, clips)
  const g = pass.find(s => s.phase === 'hurdle' && Math.round(s.t * 1000) === 520)
  if (!g) throw Error('The demo no longer has the selected airborne entry frame')

  const {scene, rig, course, look, capture} = await portrait(athlete, 2560, 1280)
  const person = new T.Group()
  person.add(rig.root)
  scene.add(person)
  const legs = stride(g)
  rig.applyPose(legs.pose, false, g.puckWeight, legs)
  const {center} = measure(rig, 'center')
  const {x, y, patch} = entryAnchor(g, rig, center, legs.placement)
  rig.root.position.copy(center).negate()
  person.rotation.set(0, g.yaw, g.angle, 'ZYX')
  person.position.set(x, y, 0)

  // The poster crops the runway and landing mats. Use the same sprung
  // webbing, hooks and upholstery as the interactive course.
  const full = new T.Group()
  const update = apparatus(full, materials(), g.window, null, look)
  const bind = look.double(full, null)
  update(g, patch)
  bind()
  course.add(full.getObjectByName('Double Mini Ultimate'))

  const rad = Math.PI / 180
  const camera = new T.OrthographicCamera(-1.48, 3.16, 1.16, -1.16, .05, 80)
  const target = new T.Vector3(.22, 1.46, 0)
  camera.position.setFromSphericalCoords(10, 77 * rad, 18 * rad).add(target)
  camera.lookAt(target)
  camera.rotateZ(-11 * rad)
  return capture(camera, person.position, {state:g, legs})
}

// The blue panel uses a tight crop of the actual rotating tuck. Include
// the bun and pointed socks in the bounds, even at the edge of the poster.
async function tuck(athlete) {
  const {scene, rig, capture} = await portrait(athlete, 1060, 960)
  const fitted = rig.applyPose(poses.tuck)
  const pivot = new T.Group()
  pivot.add(rig.root)
  // Show the singlet's back panel or the leotard's raglan sleeves.
  if (athlete === 'female') pivot.rotation.set(0, -.48, 2.30, 'ZXY')
  else pivot.rotation.set(0, .38, 2.20, 'ZXY')
  scene.add(pivot)
  rig.castSurface.userData.cast.update(null, null, fitted)
  const bounds = visibleBounds(pivot)
  const target = bounds.getCenter(new T.Vector3()), size = bounds.getSize(new T.Vector3())
  const aspect = 1060 / 960, height = .522 * Math.max(size.y, size.x / aspect)
  const camera = new T.OrthographicCamera(-height * aspect, height * aspect, height, -height, .05, 20)
  camera.position.copy(target)
  camera.position.z += 4
  return capture(camera, target, {fitted})
}

window.renderStudy = {entry, tuck}
