import * as T from 'three'
import {gunzipSync} from 'three/addons/libs/fflate.module.js'
import compressed from 'sculpt:field'
import {performanceAthlete,lighting} from '../../web/visuals/athlete.js'
import {homeKit} from '../../pose/leotard.js'
import {bindSculpt} from './field.js'
import {finish} from './finish.js'
import {contactLight} from './contact.js'
import {framing} from './framing.js'

function data(){
  const frames=__FRAMES__
  const bytes=gunzipSync(compressed)
  const n=bytes.byteLength/2/frames.length
  if(!Number.isInteger(n)||n%3)throw Error('Incomplete pose data')
  const fields=frames.map((_,i)=>new Int16Array(bytes.buffer,bytes.byteOffset+2*n*i,n))
  return {fields,frames}
}

// The view matrix stays outside the deformation. A move of the camera
// never resamples the motion clip or interpolates a different body.
export async function stage(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true})
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,20)
  const rig=await performanceAthlete('male')
  // An explicit dye selection retains the painted sweep. The shared
  // homeKit object selects the current event print by identity.
  rig.dress({...homeKit})
  const pivot=new T.Group()
  scene.add(pivot)
  pivot.add(rig.root)
  const aim=lighting(scene,renderer,true)
  const pose=bindSculpt(rig,data())
  const material=finish(rig)
  const shade=contactLight(renderer)
  const center=new T.Vector3(),eye=new T.Vector3()
  const right=new T.Vector3(),up=new T.Vector3()
  let yaw=0,pitch=0,dirty=true,contact=true
  renderer.shadowMap.autoUpdate=false
  const meshes=rig.root.getObjectsByProperty('isMesh',true)

  function place(p,rotation,original=false){
    pivot.rotation.z=0
    pivot.updateMatrixWorld(true)
    pose(p,!original)
    material(original)
    contact=!original
    pivot.rotation.z=rotation
    pivot.updateMatrixWorld(true)
    dirty=true
  }

  function bounds(){
    const v=new T.Vector3()
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for(const m of meshes){
      const a=m.geometry.attributes.position.array
      for(let i=0;i<a.length;i+=3){
        v.fromArray(a,i).applyMatrix4(m.matrixWorld)
        const x=v.dot(right),y=v.dot(up)
        if(x<x0)x0=x
        if(x>x1)x1=x
        if(y<y0)y0=y
        if(y>y1)y1=y
      }
    }
    return {x0,x1,y0,y1}
  }

  function draw(options){
    const {width,height,angle,tilt=0}=options
    if(canvas.width!==width||canvas.height!==height)renderer.setSize(width,height,false)
    yaw=T.MathUtils.degToRad(angle)
    pitch=T.MathUtils.degToRad(tilt)
    eye.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
    right.set(Math.cos(yaw),0,-Math.sin(yaw))
    up.crossVectors(eye,right)
    const {w,h,x,y,rect}=framing(bounds(),options)
    center.copy(right).multiplyScalar(x).addScaledVector(up,y)
    Object.assign(camera,{left:-w/2,right:w/2,top:h/2,bottom:-h/2})
    camera.position.copy(center).addScaledVector(eye,5)
    camera.lookAt(center)
    camera.updateProjectionMatrix()
    if(dirty){
      aim(new T.Vector3(0,.12,0))
      renderer.shadowMap.needsUpdate=true
      dirty=false
    }
    if(contact)shade(scene,camera,width,height)
    else renderer.render(scene,camera)
    return rect
  }

  return {place,draw}
}
