// Art export only. Sample the same Watch pass replay as both Double Mini games.
import * as T from 'three'
import {performanceAthlete, lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {bodyMeter, poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {replay} from '../dmt/replay.js'
import {stride} from '../dmt/stride.js'
import {entryAnchor} from '../dmt/entry-contact.js'
import {apparatus} from '../dmt/apparatus.js'
import {materials} from '../dmt/materials.js'

async function entry(saved) {
  const clips = session(poses, saved).clips
  const pass = replay({}, bodyMeter(), null, clips)
  const g = pass.find(s => s.phase === 'hurdle' && Math.round(s.t * 1000) === 520)
  if (!g) throw Error('The demo no longer has the selected airborne entry frame')

  const scene = new T.Scene()
  const rig = await performanceAthlete()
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

  // Keep the actual sloped bed in the shot. Discard the runway, its floor
  // shadows and the landing area outside the frame.
  const equipment = new T.Group()
  const m = materials()
  apparatus(equipment, m, g.window)(g, patch)
  equipment.traverse(mesh => {
    if (!mesh.isMesh) return
    const box = new T.Box3().setFromObject(mesh)
    if (mesh.material.map === m.shadow || box.min.x < -1.8 || box.max.x > 3.5 ||
        box.max.z > 1.1 || box.min.z < -1.1 || box.min.x > 3.2) mesh.visible = false
  })
  scene.add(equipment)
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

window.renderStudy = {entry}
