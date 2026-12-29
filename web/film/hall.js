import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {training,championship,hallAtlas,chart,roomType} from './format.js'
import {terraceProjection,terraceRows} from './terrace.js'
import {openTunnels} from './tunnel.js'
import {storage} from './storage.js'
import {seating,upholstery} from './seats.js'
import {equipmentView,spareTrampolines} from './spare-trampoline.js'
import {decks} from './decks.js'
import {ribbon} from './ribbon.js'
import {court} from './floor.js'
import {layout} from './competition.js'

// The bake looks out from a common optical centre into four off-axis
// frusta. Draw the boundaries in metres, leaving all of the near field
// (equipment, floor, markings and the jumper) free to move in depth.
export function shell(room,map,event,curtain){
  const {half,rear,near,top}=room,mid=(near-rear)*.5,depth=near+rear
  const point=new T.Vector3()
  const project=event&&terraceProjection(room,curtain)
  function panel(name,w,h,x,y,z,rx,ry){
    const raked=event&&name!=='vault'
    const face=new T.PlaneGeometry(w,h,raked&&z!==near?56:1,raked?terraceRows:1)
    face.rotateX(rx).rotateY(ry).translate(x,y,z)
    const {uv,position}=face.attributes
    const [u,v,du,dv]=chart(hallAtlas,name)
    for(let i=0;i<uv.count;i++){
      let height=uv.getY(i)
      if(project){
        const elevation=project(point.fromBufferAttribute(position,i))
        if(raked)height=elevation
        position.setXYZ(i,point.x,point.y,point.z)
      }
      uv.setXY(i,u+du*uv.getX(i),v+dv*height)
    }
    if(raked)face.computeVertexNormals()
    return face
  }
  const geometry=mergeGeometries([
    panel('front',2*half,top,0,top/2,-rear,0,0),
    panel('left',depth,top,-half,top/2,mid,0,Math.PI/2),
    panel('right',depth,top,half,top/2,mid,0,-Math.PI/2),
    panel('vault',2*half,depth,0,top,mid,Math.PI/2,0),
    // A very wide oblique view can see around the end of a return.
    // Repeat the opposite wall behind the camera. Only the two outer
    // vertices on each row are needed to meet the side walls.
    panel('front',2*half,top,0,top/2,near,0,Math.PI)
  ])
  const surface=new T.MeshBasicMaterial({map,toneMapped:false,fog:false})
  if(event)surface.color.setScalar(curtain?1.03:1.26)
  const roomMesh=new T.Mesh(geometry,surface)
  roomMesh.name=event?'Competition hall':'Training hall'
  return roomMesh
}

// Balance the baked violet wash against the houselights seen at each
// meet. The fourth component is the proportion of neutral light. Use
// the blue upholstery mask before relighting, so it never tints rails.
const houselights={
  scoreCube:[.98,1.02,1.06,.92],sofia:[1.08,1.04,.95,.94],
  indoor:[1.08,.93,.86,.89],raceway:[1.02,.91,.83,.9],
  iceberg:[.85,1.01,1.17,.89],skk:[1.21,.99,.82,.92],
  pisuerga:[.37,.33,.4,.86],baku:[.59,.95,1,.9],
  acrobats:[.36,.46,.56,.86],loop:[.57,.25,.61,.57]
}

function upperSeats({geometry,material},entry){
  if(!upholstery(entry,0,-28))return
  const position=geometry.attributes.position
  const dye=new T.BufferAttribute(new Float32Array(position.count*3),3)
  const {smoothstep}=T.MathUtils
  for(let i=0;i<position.count;i++){
    const y=position.getY(i)
    const weight=smoothstep(y,7.43,7.88)*(1-smoothstep(y,12.05,12.74))
    if(!weight)continue
    const c=upholstery(entry,position.getX(i),position.getZ(i))
    dye.setXYZ(i,weight*c.r,weight*c.g,weight*c.b)
  }
  geometry.setAttribute('color',dye)
  material.vertexColors=true
  const wash=houselights[entry.stand]??[.94,.97,1.02,.76]
  material.onBeforeCompile=shader=>{
    shader.uniforms.houseLight={value:new T.Vector4(...wash)}
    shader.fragmentShader='uniform vec4 houseLight;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      vec3 rec709=vec3(.2126,.7152,.0722);
      vec3 lit=diffuseColor.rgb;
      float blue=smoothstep(.003,.031,lit.b-2.1*lit.r-.75*lit.g);
      float lux=dot(lit,rec709);
      vec3 bank=mix(lit,lux*houseLight.rgb,houseLight.a);
      diffuseColor.rgb=bank+.75*blue*(lux*vColor-dot(vColor,rec709)*bank);
    `)
  }
}

// Gel the two wings using the event ink. The blue curtain pass already
// contains the light on each pleat. Tint its vertices once at setup,
// fading out at the roof truss and the portable seating on either side.
function stageLight({geometry,material},entry){
  const {smoothstep}=T.MathUtils
  const gel=new T.Color(entry.colors[1])
  gel.multiplyScalar(1/Math.max(gel.r,gel.g,gel.b,.01))
  const {position}=geometry.attributes
  const tint=new T.BufferAttribute(new Float32Array(position.count*3),3)
  for(let i=0;i<position.count;i++){
    const x=Math.abs(position.getX(i)),y=position.getY(i)
    const beam=(.26+.74*smoothstep(x,.3,6.9))*(1-smoothstep(x,9.6,13.8))
    const w=beam*smoothstep(-position.getZ(i),15,18)*(1-smoothstep(y,9,11.4))
    tint.setXYZ(i,1+w*(1.58*gel.r-.24),1+w*(.81*gel.g-.28),1+w*(.56*gel.b-.51))
  }
  geometry.setAttribute('color',tint)
  material.vertexColors=true
}

// House lights in Ariake fall off quickly beyond the occupied centre
// blocks. Tint the raked geometry, leaving the lamps in the vault alone.
function ariakeLight({geometry,material}){
  const {smoothstep}=T.MathUtils
  const p=geometry.attributes.position
  const light=new T.BufferAttribute(new Float32Array(p.count*3),3)
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i)
    const rake=smoothstep(y,4.9,7.4)*(1-smoothstep(y,12.12,15.1))
    const wing=smoothstep(x,21.4,30.3)*(1-smoothstep(z,-26,-14))
    const level=1-rake*(.22+.71*wing)
    light.setXYZ(i,level,level,level)
  }
  geometry.setAttribute('color',light)
  material.vertexColors=true
}

function texture(image){
  const map=new T.Texture(image)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  map.needsUpdate=true
  return map
}

// Fit the straight run behind the floor, keeping each tier at the depth
// at which the chair backs, front rail and tunnel lips meet the bake.
// Stretch only the returns behind the active apparatus. Translating the
// whole room alone would put the Wide camera outside the near wall.
export function fitHall(wall,plan){
  const dz=championship.rear-plan.rear
  wall.position.set(plan.mid,0,dz)
  wall.scale.x=plan.half/championship.half
  const stretch=(plan.near-dz)/championship.near
  if(stretch===1)return
  wall.traverse(mesh=>{
    if(!mesh.isMesh)return
    const p=mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const z=p.getZ(i)
      if(z>0)p.setZ(i,z*stretch)
    }
  })
}

export function venue(images,background,entry,sport,transmission,reflection){
  const type=roomType(entry)
  const root=new T.Group(),space=entry?championship:training
  const plan=entry&&layout(entry,sport)
  if(plan)root.userData.court=plan
  root.name=entry?entry.venue+' · '+entry.year:'Training centre'
  if(sport==='trampoline')root.position.y=-TRAMPOLINE.height
  const atlas=texture(images[type])
  const wall=shell(space,atlas,!!entry,type==='drape')
  openTunnels(wall.geometry,type)
  if(type==='bowl')upperSeats(wall,entry)
  if(type==='timber')ariakeLight(wall)
  if(type==='drape')stageLight(wall,entry)
  if(entry){
    wall.add(seating(images.seats[type],type,entry,images.gallery.people,sport))
    fitHall(wall,plan)
  }
  background(wall)
  root.add(wall)
  const equipment=entry?null:storage(images.gear)
  reflection?.mount(equipment,root.position.y,sport==='dmt')
  root.add(court(space,atlas,texture(images.floor),entry,sport,transmission,reflection,plan))
  if(equipment)root.add(equipment)
  else{
    ribbon(root,entry,sport,images.gallery.staff,images.skyline,plan)
    const apparatus=new T.Group()
    apparatus.name='Competition trampolines'
    decks(apparatus,entry,plan)
    spareTrampolines(apparatus,entry,plan)
    root.add(apparatus)
    root.userData.frameView=equipmentView(apparatus)
  }
  return root
}
