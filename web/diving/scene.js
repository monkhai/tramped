import * as T from 'three'
import {measure} from '../anatomy.js'
import {paint} from '../dmt/materials.js'
import {lighting} from '../visuals/athlete.js'
import {divingAthlete} from './athlete.js'
import {focus} from './camera.js'
import {start as walkStart} from './hurdle.js'
import {hall, tower} from './pool.js'
import {poolWater} from './water.js'

// Trace the launch vector from the feet, clear of the diver's face.
// On a narrow screen the springboard tip is off camera until the hurdle.
function aimGuide(scene) {
  const map = paint(32,32,c => {
    c.beginPath()
    c.arc(16,16,13,0,2*Math.PI)
    c.fillStyle = '#ffc552'
    c.strokeStyle = '#102039'
    c.lineWidth = 5
    c.fill()
    c.stroke()
  })
  const points = new T.BufferAttribute(new Float32Array(16*3),3)
  const path = new T.BufferGeometry().setAttribute('position',points)
  const dots = new T.Points(path,new T.PointsMaterial({map,sizeAttenuation:false,
    transparent:true,depthWrite:false,depthTest:false,fog:false}))
  dots.renderOrder = 10
  dots.frustumCulled = false
  scene.add(dots)
  return (g,launch,size) => {
    dots.visible = !!launch
    if (!launch) return
    const {v,vx,gravity} = launch
    const x = g.phase === 'lean' && g.start.spring ? walkStart+.27 : .04
    const apex = v/gravity
    // Keep each point on the same part of the arc while it sweeps.
    const count = g.start.spring ? points.count : 7
    const spread = Math.min(1,2*vx/v)
    for (let i=0; i<count; i++) {
      const u = (i+1)/count
      const t = apex*((1-spread)*(1-Math.sqrt(1-u))+spread*u*1.25)
      points.setXYZ(i,x+vx*t,g.start.height+t*(v-gravity*t/2),0)
    }
    points.needsUpdate = true
    path.setDrawRange(0,count)
    dots.material.size = Math.max(5,Math.min(9,size/65))
  }
}

export async function divingScene(canvas, athlete, leotard) {
  const renderer = new T.WebGLRenderer({canvas, antialias:true, powerPreference:'high-performance'})
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(32,1,.1,115)
  scene.background = new T.Color(0xd4eaf8)
  scene.fog = new T.Fog(0xdaf0fc)
  const light = lighting(scene, renderer, false)
  const rig = divingAthlete(athlete,leotard)
  hall(scene)
  const water = poolWater(scene)
  const aim = aimGuide(scene)
  const platforms = new Map()
  let active, width, height, lastPose, lastWrap
  const person = new T.Group()
  person.add(rig.root)
  scene.add(person)
  canvas.setAttribute('aria-label',(rig.female ? 'Female' : 'Male')+' diver at the pool')
  return (g, view, launch) => {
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
      rig.applyPose(g.pose,false,g.puckWeight,g.stride)
      rig.root.position.copy(measure(rig,'center').center).negate()
    }
    person.rotation.set(0,g.yaw,g.angle,'ZYX')
    person.position.set(g.x,g.airY,0)
    aim(g,launch,Math.min(width,height))
    water(g)
    light(person.position)
    const distance = focus(camera,g,view)
    scene.fog.near = distance
    scene.fog.far = distance + 45
    renderer.render(scene,camera)
  }
}
