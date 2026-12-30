import * as T from 'three'
import {TRAMPOLINE} from './dimensions.js'
import {bindSuspension} from '../../engine/surface.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

const up=new T.Vector3(0,1,0),tau=2*Math.PI
const point=(x,y,z=0)=>new T.Vector3(x,y,z)

function steel(wound=false){
  const material=new T.MeshStandardMaterial({color:0xb7b4b1,roughness:.41,metalness:.71})
  material.name=wound?'Galvanised extension springs':'Flat-oval galvanized rail'
  material.customProgramCacheKey=()=> 'spring-steel-'+wound
  material.onBeforeCompile=shader=>{
    const varying='varying vec3 springCoord;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nspringCoord=position;')
    shader.fragmentShader=varying+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
      vec3 room=mix(vec3(.27,.236,.189),vec3(.033,.035,.051),smoothstep(-.43,.03,ray.y));
      room+=vec3(.59,.61,.65)*smoothstep(.03,.3,ray.y)*(1.-smoothstep(.47,.77,ray.y));
      room+=vec3(.12,.11,.10)*smoothstep(.58,.98,ray.y);
      outgoingLight=(outgoingLight+room*.83)*${wound?'1.0':'.63'};
      ${wound?`
        // Filter the winding pitch at the same rate as the fabric weave.
        float x=springCoord.x;
        float winding=2.*3.14159265*(x-.038)*44./.124;
        float fade=1.-smoothstep(.7,3.6,fwidth(winding));
        float tube=smoothstep(.032,.041,x)*(1.-smoothstep(.159,.168,x));
        outgoingLight*=1.-tube*(.072+fade*(.28*cos(winding)+.08*cos(2.*winding)));
      `:''}
      #include <opaque_fragment>
    `)
  }
  return material
}

function frame(){
  const pieces=[]
  const {railX:hx,railZ:hz,cornerRadius:r}=TRAMPOLINE
  const tube=.03
  for(const s of [-1,1]){
    pieces.push(new T.CylinderGeometry(tube,tube,(hx-r)*2,16,1,true)
      .rotateZ(Math.PI/2).translate(0,0,s*hz))
    pieces.push(new T.CylinderGeometry(tube,tube,(hz-r)*2,16,1,true)
      .rotateX(Math.PI/2).translate(s*hx,0,0))
  }
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2
    pieces.push(new T.TorusGeometry(r,tube,16,16,Math.PI/2)
      .rotateZ(a).rotateX(Math.PI/2)
      .translate(Math.sign(Math.cos(a+.75))*(hx-r),0,Math.sign(Math.sin(a+.75))*(hz-r)))
  }
  const rail=mergeGeometries(pieces).scale(1,.69,1).translate(0,-.009,0)
  const mesh=new T.Mesh(rail,steel())
  mesh.name='Folding frame · spring rails'
  mesh.castShadow=mesh.receiveShadow=true
  return mesh
}

function woundWire(detailed){
  const segments=detailed?9:5
  const pieces=[]
  // Rolled hooks pierce the folded webbing on one end and curl around
  // the retaining lip below the protective pad on the other end.
  for(const end of [0,1]){
    const path=[[.038,.013,0],[.034,.009,.005],[.022,.004,0],[.011,.011,0],
      [.001,.010,0],[-.005,.003,0],[-.003,-.006,0],[.004,-.009,0],[.009,-.007,0]]
    const wire=path.map(([x,y,z])=>point(end?.2-x:x,y,end?-z:z))
    const curve=new T.CatmullRomCurve3(wire)
    pieces.push(new T.TubeGeometry(curve,detailed?22:9,.0037,segments,false))
  }
  pieces.push(new T.TorusGeometry(.0067,.0014,5,detailed?18:10)
    .rotateX(Math.PI/2).translate(-.005,.00085,0))
  if(detailed){
    const helix=new T.Curve()
    helix.getPoint=(t,v=new T.Vector3())=>v.set(.038+.124*t,.012*Math.cos(t*44*tau),.012*Math.sin(t*44*tau))
    pieces.push(new T.TubeGeometry(helix,44*9,.0025,6,false))
  }else{
    // From the playing camera the wire is smaller than a pixel. The
    // material preserves its pitch without drawing thousands of rings.
    pieces.push(new T.CylinderGeometry(.0145,.0145,.124,12).rotateZ(Math.PI/2).translate(.10,0,0))
  }
  return mergeGeometries(pieces)
}

// Unloaded attachment points in bed coordinates. The competition
// scenery uses the same pattern without allocating a live suspension.
export function springLayout(){
  const {bedLength,bedWidth,railX,railZ}=TRAMPOLINE
  const x=bedLength/2-.006,z=bedWidth/2-.006
  const anchors=[]
  // The Ultimate service manual specifies 37 per long rail and 18 per
  // short rail, plus a pair of reinforced springs at each corner.
  for(const side of [-1,1]){
    for(let i=-18;i<=18;i++){
      const u=i*.108
      anchors.push([u,side*z,u,side*(railZ-.030)])
    }
    for(let i=0;i<18;i++){
      const v=(i-8.5)*.106
      anchors.push([side*x,v,side*(railX-.030),v])
    }
  }
  const corners=anchors.length
  for(const end of [-1,1])for(const side of [-1,1]){
    anchors.push([end*(x-.055),side*z,end*2.08,side*(railZ-.030)])
    anchors.push([end*x,side*(z-.055),end*(railX-.030),side*1.01])
  }
  return {anchors,corners}
}

export function createSuspension(detail){
  const suspension=new T.Group()
  suspension.name='Suspension'
  const {anchors,corners}=springLayout()
  const coils=new T.InstancedMesh(woundWire(detail==='studio'),steel(true),anchors.length)
  coils.name='Ultimate suspension springs'
  coils.castShadow=coils.receiveShadow=true
  coils.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const delta=new T.Vector3(),a=new T.Vector3(),vertical=new T.Vector3(),lateral=new T.Vector3()
  const m=new T.Matrix4()
  const nativeStretch=bindSuspension(anchors,coils)
  function updateMatrices(heightAt){
    for(let i=0;i<anchors.length;i++){
      const [x,z,u,v]=anchors[i]
      a.set(x,heightAt(x,z),z)
      delta.set(u,-.024,v).sub(a)
      lateral.crossVectors(delta,up).normalize()
      vertical.crossVectors(lateral,delta).normalize()
      m.makeBasis(delta.multiplyScalar(5),vertical,lateral).setPosition(a)
      coils.setMatrixAt(i,m)
    }
    coils.instanceMatrix.needsUpdate=true
    coils.boundingSphere=null
  }
  function stretch(heightAt){
    if(!nativeStretch?.(heightAt))updateMatrices(heightAt)
    coils.boundingBox=null
    // Scale just the radial axes from 29 to 39 mm. Both hooks stay fixed.
    const matrices=coils.instanceMatrix.array
    for(let i=corners;i<anchors.length;i++){
      for(let j=4;j<12;j++)matrices[16*i+j]*=39/29
    }
  }
  stretch(()=>0)
  suspension.add(frame(),coils)
  return {suspension,stretch}
}
