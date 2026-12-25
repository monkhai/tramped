// Art export only. Sample the same Watch pass replay as both Double Mini games.
import * as T from 'three'
import {performanceAthlete, lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {bodyMeter, poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {replay} from '../dmt/replay.js'
import {stride} from '../dmt/stride.js'
import {entryAnchor} from '../dmt/entry-contact.js'
import {doubleMini} from '../dmt/apparatus.js'
import {materials} from '../dmt/materials.js'
import {Vault} from '../vault/pass.js'
import {preview} from '../vault/replay.js'
import {vaultTable} from '../vault/apparatus.js'
import {gymnast} from '../vault/arena.js'

async function entry(saved, athlete) {
  const clips = session(poses, saved).clips
  const pass = replay({}, bodyMeter(), null, clips)
  const g = pass.find(s => s.phase === 'hurdle' && Math.round(s.t * 1000) === 520)
  if (!g) throw Error('The demo no longer has the selected airborne entry frame')

  const scene = new T.Scene()
  const rig = await performanceAthlete(athlete)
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

  doubleMini(scene, materials())(g, patch)
  const renderer = new T.WebGLRenderer({alpha:true, antialias:true, preserveDrawingBuffer:true})
  renderer.setSize(2560, 1280, false)
  lighting(scene, renderer, true)(person.position)
  const [key, rim, fill] = scene.children.filter(c => c.isLight)
  key.intensity = 2.32
  rim.intensity = 2.7
  rim.position.set(-3, 3, -3)
  fill.intensity = 1.67
  fill.groundColor.set(0xffe0bd)

  const rad = Math.PI / 180
  const camera = new T.OrthographicCamera(-1.48, 3.16, 1.16, -1.16, .05, 80)
  const target = new T.Vector3(.22, 1.46, 0)
  camera.position.setFromSphericalCoords(10, 77 * rad, 18 * rad).add(target)
  camera.lookAt(target)
  camera.rotateZ(-11 * rad)
  renderer.render(scene, camera)
  const png = renderer.domElement.toDataURL().split(',')[1]
  renderer.dispose()
  return png
}

// The blue panel uses a tight crop of the actual rotating tuck. Include
// the bun and pointed socks in the bounds, even at the edge of the poster.
async function tuck(athlete) {
  const rig = await performanceAthlete(athlete)
  rig.applyPose(poses.tuck)
  const scene = new T.Scene(), pivot = new T.Group()
  pivot.add(rig.root)
  // Show the singlet's back panel or the long sleeve and chest crest.
  if (athlete === 'female') pivot.rotation.set(0, -.48, 2.30, 'ZXY')
  else pivot.rotation.set(0, .38, 2.20, 'ZXY')
  scene.add(pivot)
  const bounds = new T.Box3().setFromObject(pivot, true)
  const target = bounds.getCenter(new T.Vector3()), size = bounds.getSize(new T.Vector3())
  const aspect = 1060 / 960, height = .522 * Math.max(size.y, size.x / aspect)
  const camera = new T.OrthographicCamera(-height * aspect, height * aspect, height, -height, .05, 20)
  camera.position.copy(target)
  camera.position.z += 4
  const renderer = new T.WebGLRenderer({alpha:true, antialias:true, preserveDrawingBuffer:true})
  renderer.setSize(1060, 960, false)
  lighting(scene, renderer, true)(target)
  renderer.render(scene, camera)
  const png = renderer.domElement.toDataURL().split(',')[1]
  renderer.dispose()
  return png
}

// The two Vault posters use the actual hand plant and table height.
async function vault(athlete) {
  const scene = new T.Scene()
  const rig = await performanceAthlete(athlete)
  const g = preview(new Vault({athlete}))
  const person = gymnast(scene, rig)(g)
  vaultTable(scene, g.tableHeight)
  const renderer = new T.WebGLRenderer({alpha:true, antialias:true, preserveDrawingBuffer:true})
  renderer.setSize(1120, 1280, false)
  lighting(scene, renderer, true)(person)
  const camera = new T.OrthographicCamera(-1.54, 1.54, 1.76, -1.76, .05, 30)
  const target = new T.Vector3(.18, 1.56, 0)
  camera.position.setFromSphericalCoords(10, 1.38, .54).add(target)
  camera.lookAt(target)
  camera.rotateZ(-.10)
  renderer.render(scene, camera)
  const png = renderer.domElement.toDataURL().split(',')[1]
  renderer.dispose()
  return png
}

window.renderStudy = {entry, tuck, vault}
