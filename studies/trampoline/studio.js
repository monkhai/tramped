import * as T from 'three'
import {createTrampoline} from './model.js'

export const views=[
  {name:'Three-quarter',az:-24,el:22,aim:[0,-.45,0]},
  {name:'Side',az:0,el:12,aim:[0,-.48,0]},
  {name:'End',az:90,el:14,aim:[0,-.48,0]},
  {name:'Above',az:0,el:89.99,aim:[0,0,0]},
  {name:'Springs',az:-36,el:42,aim:[2.238,-.008,1.101],width:.96},
  {name:'Weave',az:-13,el:57,aim:[0,0,0],width:.54}
]

// This soft studio floor is part of the viewer only. Its broad shadow
// follows the rectangle while the four feet and base bars make contact.
function backdrop(){
  const mat=new T.MeshBasicMaterial({color:0xfaeee5})
  mat.onBeforeCompile=shader=>{
    const varying='varying vec2 floorPos;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nfloorPos=position.xy;')
    shader.fragmentShader=varying+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 q=abs(floorPos);
      vec2 p=q-vec2(2.14,1.315);
      vec2 spread=max(abs(floorPos-vec2(.17,.04))-vec2(1.39,.72),0.);
      float shade=exp(-dot(spread,spread)*1.47);
      float feet=exp(-dot(p,p)*100.)*.61+exp(-dot(p,p)*16.)*.21;
      float strut=exp(-p.x*p.x*76.)*(1.-smoothstep(1.19,1.38,q.y));
      float pool=.028+.05*smoothstep(1.,7.,length(q));
      outgoingLight*=1.-pool;
      outgoingLight*=1.-.35*shade;
      outgoingLight*=1.-min(.92,feet+.26*strut);
      #include <opaque_fragment>
    `)
  }
  const floor=new T.Mesh(new T.PlaneGeometry(2000,2000),mat)
  floor.rotation.x=-Math.PI/2
  floor.position.y=-1.15
  return floor
}

export function createStudio(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,50)
  const equipment=createTrampoline({detail:'studio'})
  scene.add(equipment.root,backdrop())
  scene.background=new T.Color(0xf9ede4)
  scene.add(new T.HemisphereLight(0xfffbf9,0xffe7d3,1.68))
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
  let load=0
  function press(depth,x,z){
    load=depth
    equipment.setDeflection(depth,x,z)
    renderer.shadowMap.needsUpdate=true
  }
  function draw(view,w,h,zoom=1){
    const {aim,az,el}=view
    const a=az*rad,b=el*rad
    look.fromArray(aim)
    if(view.name==='Weave')look.y=equipment.heightAt(0,0)
    if(view.name==='Springs')look.y=-load*.012
    camera.position.set(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)).multiplyScalar(9).add(look)
    camera.lookAt(look)
    const c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a))
    const spanX=5.2*c+3.05*s
    const spanY=Math.abs(Math.sin(b))*(3.05*c+5.2*s)+1.45*Math.cos(b)
    const width=(view.width?Math.max(view.width,view.width*.71*w/h):Math.max(spanX*1.107,spanY*1.078*w/h))/zoom
    const height=width*h/w
    Object.assign(camera,{left:-width/2,right:width/2,top:height/2,bottom:-height/2})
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
