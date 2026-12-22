import * as T from 'three'
import {createTrampoline,TRAMPOLINE} from './model.js'

export const views=[
  {name:'Three-quarter',az:-34.5,el:18.5,aim:[0,-.61,0],distance:12},
  {name:'Side',az:0,el:15.9,aim:[0,-.59,0],distance:8.2},
  {name:'End',az:90,el:14,aim:[0,-.48,0]},
  {name:'Above',az:0,el:89.99,aim:[0,0,0]},
  {name:'Springs',az:-152,el:-40,aim:[1.76,-.012,1.26],width:.89},
  {name:'Weave',az:-13,el:57,aim:[0,0,0],width:.54}
]

// This soft studio floor is part of the viewer only. Its broad shadow
// follows the rectangle while the four feet and base bars make contact.
function backdrop(){
  const {footX,footZ}=TRAMPOLINE
  const mat=new T.MeshBasicMaterial({color:0xfffefd})
  mat.onBeforeCompile=shader=>{
    const varying='varying vec2 floorPos;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nfloorPos=position.xy;')
    shader.fragmentShader=varying+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 q=abs(floorPos);
      vec2 p=q-vec2(${footX},${footZ});
      vec2 spread=max(abs(floorPos-vec2(.17,.04))-vec2(1.39,.72),0.);
      float shade=exp(-dot(spread,spread)*1.47);
      float feet=exp(-dot(p,p)*370.)*.6+exp(-dot(p,p)*36.)*.16;
      float strut=exp(-p.x*p.x*116.)*(1.-smoothstep(-.07,.08,p.y));
      float pool=.004+.018*smoothstep(1.,7.,length(q));
      outgoingLight*=1.-pool;
      outgoingLight*=1.-.20*shade;
      outgoingLight*=1.-min(.92,feet+.21*strut);
      #include <opaque_fragment>
    `)
  }
  const floor=new T.Mesh(new T.PlaneGeometry(2000,2000),mat)
  floor.rotation.x=-Math.PI/2
  floor.position.y=-TRAMPOLINE.height
  return floor
}

// Project the corners of the deck and the narrower footprint separately.
// A near corner can extend past the centre-plane width in perspective.
const limits=[]
for(const x of [-1,1])for(const z of [-1,1]){
  const {length,width,padTop,footX,hingeZ,height}=TRAMPOLINE
  for(const y of [padTop,-.12])limits.push(new T.Vector3(x*length/2,y,z*width/2))
  limits.push(new T.Vector3(x*(footX+.03),-height,z*(hingeZ+.025)))
}
const local=new T.Vector3()
export function frameWidth(camera,distance,aspect){
  camera.updateMatrixWorld()
  let extent=0
  for(const corner of limits){
    local.copy(corner).applyMatrix4(camera.matrixWorldInverse)
    const scale=camera.isPerspectiveCamera?-distance/local.z:1
    extent=Math.max(extent,scale*Math.max(Math.abs(local.x),Math.abs(local.y)*aspect))
  }
  return 2*extent*1.07
}

export function createStudio(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
  const scene=new T.Scene()
  const orthographic=new T.OrthographicCamera(-1,1,1,-1,.1,50)
  const perspective=new T.PerspectiveCamera(20,1,.1,50)
  let camera=orthographic
  const equipment=createTrampoline({detail:'studio'})
  scene.add(equipment.root,backdrop())
  scene.background=new T.Color(0xfffefd)
  scene.add(new T.HemisphereLight(0xffffff,0xe9edf4,1.85))
  const key=new T.DirectionalLight(0xfffaf6,1.55)
  key.position.set(-3.3,5.8,3.5)
  key.castShadow=true
  key.shadow.mapSize.setScalar(2048)
  key.shadow.normalBias=.0014
  key.shadow.bias=-.00026
  key.shadow.intensity=.65
  Object.assign(key.shadow.camera,{left:-3.45,right:3.45,top:3.45,bottom:-3.45,near:1,far:13})
  key.shadow.camera.updateProjectionMatrix()
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.needsUpdate=true
  const rim=new T.DirectionalLight(0xfff6ed,.66)
  rim.position.set(3.3,2.6,-4)
  const fill=new T.DirectionalLight(0xe4eeff,.45)
  fill.position.set(4,2,2)
  scene.add(key,rim,fill)
  const look=new T.Vector3(),rad=Math.PI/180
  function press(depth,x,z){
    equipment.setDeflection(depth,x,z)
    renderer.shadowMap.needsUpdate=true
  }
  function draw(view,w,h,zoom=1){
    const {aim,az,el}=view
    const a=az*rad,b=el*rad
    look.fromArray(aim)
    if(view.name==='Weave')look.y=equipment.heightAt(0,0)
    if(view.name==='Springs')look.y=equipment.heightAt(look.x,TRAMPOLINE.bedWidth/2)*.5-.012
    // Match the product views with perspective cameras. The inspection
    // views keep parallel edges and a constant scale for measurements.
    camera=view.distance?perspective:orthographic
    const distance=view.distance??12
    camera.position.set(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)).multiplyScalar(distance).add(look)
    camera.lookAt(look)
    const fit=view.width?Math.max(view.width,view.width*.71*w/h):frameWidth(camera,distance,w/h)
    const width=fit/zoom
    const height=width*h/w
    if(view.distance){
      camera.aspect=w/h
      camera.fov=2*Math.atan(height/(2*distance))/rad
    }else Object.assign(camera,{left:-width/2,right:width/2,top:height/2,bottom:-height/2})
    camera.updateProjectionMatrix()
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false)
    renderer.render(scene,camera)
  }
  function hit(u,v){
    const ray=new T.Raycaster()
    ray.setFromCamera(new T.Vector2(u,v),camera)
    return ray.intersectObject(equipment.bed)[0]?.point
  }
  return {draw,press,hit}
}
