import * as T from 'three'
import {measure} from '../anatomy.js'
import {lighting, performanceAthlete} from '../visuals/athlete.js'
import {fitLeotard} from '../arenas/fabric.js'
import {focus} from './camera.js'
import {hall, tower} from './pool.js'
import {poolWater} from './water.js'

export async function divingScene(canvas, athlete, leotard) {
  const renderer = new T.WebGLRenderer({canvas, antialias:true, powerPreference:'high-performance'})
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(32,1,.1,115)
  scene.background = new T.Color(0xd4eaf8)
  scene.fog = new T.Fog(0xdaf0fc)
  const light = lighting(scene, renderer, false)
  const swimmer = performanceAthlete(athlete)
  hall(scene)
  const water = poolWater(scene)
  const platforms = new Map()
  let active, width, height, lastPose, lastWrap
  const rig = await swimmer, person = new T.Group()
  fitLeotard(rig)(leotard)
  person.add(rig.root)
  scene.add(person)
  canvas.setAttribute('aria-label',(rig.female ? 'Female' : 'Male')+' gymnast at the diving pool')
  return (g, view) => {
    if (!canvas.clientWidth || !canvas.clientHeight) return
    if (width !== canvas.clientWidth || height !== canvas.clientHeight) {
      width = canvas.clientWidth
      height = canvas.clientHeight
      camera.aspect = width/height
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8, Math.sqrt(2400000/(width*height))))
      renderer.setSize(width,height,false)
    }
    if (active?.start !== g.start) {
      if (active) active.group.visible = false
      if (!platforms.has(g.start)) {
        const group = new T.Group()
        scene.add(group)
        platforms.set(g.start, {group, start:g.start, flex:tower(group,g.start)})
      }
      active = platforms.get(g.start)
      active.group.visible = true
    }
    active.flex(g.depth)
    if (lastPose !== g.pose || lastWrap !== g.puckWeight) {
      lastPose = g.pose
      lastWrap = g.puckWeight
      person.position.set(0,0,0)
      person.rotation.set(0,0,0)
      rig.root.position.set(0,0,0)
      person.updateMatrixWorld(true)
      rig.applyPose(g.pose,false,g.puckWeight)
      rig.root.position.copy(measure(rig,'center').center).negate()
    }
    person.rotation.set(0,g.yaw,g.angle,'ZYX')
    person.position.set(g.x,g.airY,0)
    water(g)
    light(person.position)
    const distance = focus(camera,g,view)
    scene.fog.near = distance
    scene.fog.far = distance + 45
    renderer.render(scene,camera)
  }
}
