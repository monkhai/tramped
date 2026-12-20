import * as T from 'three'
import {createGym} from '../gym.js'
import {createAthlete} from '../../pose/athlete.js'
import {attachFace} from '../../pose/face.js'
import {loadDetail} from '../../pose/textile.js'
import card from '../../design/concepts/character-card.png'
import {measure} from '../anatomy.js'
import {apparatus} from './apparatus.js'
import {materials,decal,V} from './materials.js'
import {stride} from './stride.js'
import {launchHeight} from './approach.js'
import {smooth,trackHeight,floor,mat} from './course.js'

const lerp=T.MathUtils.lerp
function venue(scene){
  const gym=createGym({lane:true})
  gym.position.y=1.15
  scene.add(gym)
  for(const x of [-24,24]){
    const extension=gym.clone()
    extension.position.x=x
    scene.add(extension)
  }
}
function lighting(scene){
  const sun=new T.DirectionalLight(0xfff6e8,1.65)
  sun.castShadow=true
  sun.shadow.mapSize.set(1536,1536)
  Object.assign(sun.shadow.camera,{left:-5.3,right:5.3,top:5.1,bottom:-5.1,near:.5,far:22})
  sun.shadow.camera.updateProjectionMatrix()
  Object.assign(sun.shadow,{normalBias:.005,bias:-.00018,intensity:.56,radius:2})
  const rim=new T.DirectionalLight(0xfff6e8,1)
  rim.position.set(-4,5,-4)
  scene.add(sun,sun.target,rim,new T.HemisphereLight(0xfffcf4,0xffe9d8,1.91))
  return x=>{
    const center=Math.round(x/2)*2
    sun.position.set(center+3,9,3.4)
    sun.target.position.set(center,0,0)
  }
}
function view(camera,g,mode,x,y){
  const ratio=camera.aspect,side=mode===1,high=mode===2
  if(g.phase==='ready'){
    const f=Math.max(1,1.61/ratio)
    const aim=new V(1.68,.6,0)
    const eye=high?new V(-2.28,5.99,3.58):side?new V(0,1.68,6.75):new V(-4.18,2.04,5.02)
    camera.position.copy(aim).addScaledVector(eye,f)
    camera.fov=side?31:30
    camera.lookAt(aim)
  }else{
    const run=smooth((-x-2.2)/9)
    const finish=smooth((x-2.6)/2.6)
    const attention=smooth((x+6)/7)
    // Track the lane, settle on the bed, and follow the exit. An ankle
    // rolling from heel to toe should not pull the whole room sideways.
    const bedAim=1.48+.19*(x-1.25)
    const next=lerp(bedAim,x+.26,smooth((x-1.17)/3.56))
    const aim=lerp(x+1.44,next,smooth((x+4.6)/4.9))
    const azimuth=side?0:lerp(-.155,.31,run)+finish*.18
    const follow=smooth((y-2.0)/2.8)
    const focus=lerp(1.23,1.74,attention)-.41*finish*(1-follow)+1.38*follow
    const wide=lerp(4.32,5.39,attention)-.55*finish*(1-follow)+.43*follow
    const distance=10.4
    const span=Math.max(wide,7.25/ratio)
    camera.fov=2*Math.atan(span*.5/distance)*180/Math.PI
    if(high){
      // See past the near pad at full compression and keep the foot patch
      // and landing zones in view while scrubbing a pass.
      const target=1.03+follow*.75
      camera.position.set(aim-1.34,target+7.98,6.62)
      camera.lookAt(aim,target,0)
    }else{
      camera.position.set(aim+distance*Math.sin(azimuth),focus+(side?.85:1.68)+finish*.86,distance*Math.cos(azimuth))
      camera.lookAt(aim,focus,0)
    }
  }
  camera.updateProjectionMatrix()
}

export async function arena(canvas,window){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,65)
  scene.background=new T.Color(0xf3e8d9)
  const fabric=loadDetail(card,()=>{})
  venue(scene)
  const light=lighting(scene)
  const m=materials(),update=apparatus(scene,m,window)
  const person=new T.Group(),rig=createAthlete()
  attachFace(rig.joints.neck)
  person.add(rig.root)
  scene.add(person)
  if(!await fabric)throw Error('Athlete fabric could not load')
  const shadow=decal(scene,m.shadow,1.17,.42,0,0,0)
  function resize(){
    camera.aspect=innerWidth/innerHeight
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.8,Math.sqrt(3000000/(innerWidth*innerHeight))))
    renderer.setSize(innerWidth,innerHeight,false)
  }
  resize()
  let prevW=innerWidth,prevH=innerHeight
  return (g,mode=0)=>{
    if(innerWidth!==prevW||innerHeight!==prevH){
      resize()
      prevW=innerWidth
      prevH=innerHeight
    }
    const motion=g.fall??g
    const {x,pose,yaw,angle}=motion
    const legs=stride(g)
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    rig.applyPose(pose,false,.72*(motion.puckWeight??0),legs)
    const body=measure(rig)
    let y=motion.y??g.airY
    let anchor=x
    if(legs&&g.phase!=='landed'){
      if(g.phase==='run'){
        const planted=body.center.y-body.minY+trackHeight
        y=lerp(planted,Math.max(planted,trackHeight+legs.hipHeight+body.center.y),legs.weight)
      }else{
        // Starting the hurdle on a heel strike or between strides must
        // not teleport the hips to the neutral launch pose.
        const lift=g.airY-launchHeight
        const planted=Math.max(body.center.y-body.minY,legs.hipHeight+body.center.y)+trackHeight
        y=lerp(y,planted+lift,legs.weight)
      }
      anchor+=legs.weight*body.center.x
    }
    if(!g.stance)rig.root.position.copy(body.center).negate()
    person.rotation.set(0,yaw,angle,'ZYX')
    person.position.set(g.stance?.hipX??anchor,g.stance?.hipY??y,0)
    update(g)
    const contact=g.phase==='bed',sx=contact?g.plant:anchor
    const shadowY=floor(sx)-(contact?g.depth:0)
    shadow.position.set(sx,shadowY+.008,0)
    shadow.visible=g.phase!=='ready'&&(sx<0||sx>=mat)
    const lift=Math.max(0,y-shadowY-1)
    shadow.material.opacity=.48/(1+lift*1.8)
    shadow.scale.setScalar(.87+.54*lift)
    // Keep the mat fixed in the frame so the direction and distance of
    // a recovery step are visible against the original touchdown point.
    const focusX=g.landingX??x
    light(g.phase==='ready'?1:focusX)
    view(camera,g,mode,focusX,y)
    renderer.render(scene,camera)
  }
}
