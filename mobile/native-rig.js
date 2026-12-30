import {BufferGeometry,BufferAttribute,Color,Group,Mesh,Matrix4,Vector2} from 'three'
import {assembleTrampoline} from '../studies/trampoline/model.js'
import {bindBedMesh} from '../studies/trampoline/bed.js'
import {createView,playStage} from '../web/play-stage.js'
import {castRig} from '../web/visuals/rig.js'
import {weights,openLight} from '../web/visuals/pose-light.js'
import {createPalette} from '../web/cast/palette.js'
import {fitNeckline} from '../web/cast/neckline.js'
import {arenaById} from '../web/arenas/catalog.js'
import {seating} from '../web/film/seats.js'
import {eventFloor,layout,fitHall} from '../web/film/competition.js'
import {TRAMPOLINE} from '../studies/trampoline/dimensions.js'
import {women} from '../web/arenas/finals.js'
import {track,firstDrop} from '../web/film/camera.js'
import {shutter} from '../web/film/shutter.js'
import {focusPlane} from '../web/film/focus.js'
import {reach} from '../web/film/reach.js'
import {createFootRoll} from '../web/film/foot-roll.js'
import {createTension} from '../web/film/tension.js'
import {bedFit} from './bed-fit.js'
import {bedContacts} from '../web/film/bed-shadow.js'

const data=__DATA__
const unit=new Matrix4().elements
const types={Float32Array,Uint8Array,Uint16Array,Int16Array,Uint32Array}
const signature=new Uint8Array(32)
if(!globalThis.arenaRead(0,signature)||String.fromCharCode(...signature)!==data.signature)
  throw Error('Mismatched Tramped graphics. Rebuild the app bundle.')
globalThis.artRevision='web/cast + web/film · '+data.signature.slice(0,10)

function unpack([offset,n,type,length]){
  const out=new types[type](n)
  if(!(length?globalThis.arenaInflate(offset,length,out):globalThis.arenaRead(offset,out)))
    throw Error('Missing scene data at '+offset)
  return out
}

function drawable(spec,textures){
  const {name,mode,matrix,double,param,gain,image,width,height}=spec
  const item={name,mode,double,world:new Float32Array(17),param:new Float32Array([...(param??[0,0,0,0]),gain??0,Number(!!image),Number(!!spec.roots||mode===9&&!!spec.extra),Number(!!spec.uv)]),
    instances:spec.instances?unpack(spec.instances):new Float32Array(unit)}
  item.world.set(matrix??unit)
  for(const k of ['pos','index','norm','uv','rgb','extra','sculpt'])if(spec[k])item[k]=unpack(spec[k])
  if(spec.roots){
    item.roots=unpack(spec.roots)
    ;[item.rootWidth,item.rootHeight]=spec.rootSize
  }
  if(image){
    item.image=image
    if(globalThis.arenaTexture){
      const [offset,length]=image
      if(!textures.has(offset))textures.set(offset,globalThis.arenaTexture(offset,length,spec.patch??[]))
      item.upload=textures.get(offset)
    }
  }else if(spec.texture){
    item.width=width
    item.height=height
    item.texture=unpack(spec.texture)
  }
  return item
}

// Match the packed Frame and Exposure blocks in athlete.metal. Pass the
// palette, contact capsules and the lens sample, never posed vertices.
const lens=208+94*4
const light=globalThis.metalLight=new Float32Array(lens+124)
const poseWeights=light.subarray(0,9)
const edge=new Color()
const pad=globalThis.arenaPad=new Float32Array(4)
export function venueItems(id){
  const {interior,objects,seats,pad:colour}=data.rooms[id]
  light[21]=interior
  pad.set(colour)
  pad[3]=Number(interior!==0)
  const textures=new Map()
  const items=objects.map(spec=>drawable(spec,textures))
  if(seats){
    const entry=eventFloor(arenaById(id)),wall=new Group()
    const lower=seating(unpack(seats.bytes),seats.kind,entry,{},'trampoline')
    wall.add(lower)
    fitHall(wall,layout(entry,'trampoline'))
    wall.position.y=-TRAMPOLINE.height
    wall.updateMatrixWorld(true)
    for(const m of lower.children){
      const a=m.geometry.attributes,c=a.color,scale=m.material.color.r/65535
      const item=drawable({mode:9,double:true,name:m.name,image:seats.image,matrix:m.matrixWorld.elements},textures)
      item.pos=a.position.array
      item.index=new Uint32Array(m.geometry.index.array)
      item.uv=Float32Array.from(a.uv.array,x=>x/65535)
      item.param[7]=1
      const rgb=item.rgb=new Float32Array(c.count*4)
      for(let i=0,j=0;i<c.array.length;i+=3,j+=4){
        rgb[j]=scale*c.array[i]
        rgb[j+1]=scale*c.array[i+1]
        rgb[j+2]=scale*c.array[i+2]
        rgb[j+3]=1
      }
      items.push(item)
    }
  }
  return items
}

// Keep positions, normals and indices in a single typed array for native
// builds. A kit change refits the mesh in place. The JS reference uses
// Three's indexed normal calculation on the same geometry.
class CastGeometry extends BufferGeometry {
  constructor(skin){
    super()
    if(__PACKED__&&globalThis.arenaCastNormals){
      const n=skin.pos.length
      this.stream=new Uint8Array(8*n+4*skin.index.length)
      const pos=new Float32Array(this.stream.buffer,0,n)
      const norm=new Float32Array(this.stream.buffer,4*n,n)
      const index=new Uint32Array(this.stream.buffer,8*n)
      pos.set(skin.pos)
      index.set(skin.index)
      skin.pos=pos
      skin.index=index
      this.setAttribute('normal',new BufferAttribute(norm,3))
    }
    this.setAttribute('position',new BufferAttribute(skin.pos,3))
    this.setIndex(new BufferAttribute(skin.index,1))
  }
  computeVertexNormals(){
    if(!this.stream)return super.computeVertexNormals()
    if(!globalThis.arenaCastNormals(this.stream,this.attributes.position.count))
      throw Error('Invalid cast geometry')
    this.attributes.normal.needsUpdate=true
  }
}

function makeCast(id){
  const {body,hair}=data.athletes[id]
  const rig=castRig(id),palette=createPalette(rig)
  const skin=drawable(body),locks=hair.map(o=>drawable(o))
  const joints=unpack(body.joints),rows=unpack(body.rows)
  const g=new CastGeometry(skin)
  g.setAttribute('cut',new BufferAttribute(skin.uv,4))
  g.setAttribute('castWeight',new BufferAttribute(skin.rgb,4,true))
  g.setAttribute('castIndex',new BufferAttribute(joints,4))
  g.setAttribute('castRow',new BufferAttribute(rows,1))
  // The web loader constructs this field from the same positions and
  // topology. Recreate it once before the neckline takes its bind copy.
  g.computeVertexNormals()
  skin.norm=g.attributes.normal.array
  g.userData.shoulders={image:{data:skin.sculpt}}
  // Keep the three normalized light channels and the four joint indices
  // byte-packed. A signed row selects shoulder or toe displacement.
  const columns=[joints,...body.shade.map(unpack)].map(a=>new Uint32Array(a.buffer))
  const binding=skin.extra=new Uint32Array(5*rows.length)
  for(let i=0;i<rows.length;i++){
    for(let j=0;j<4;j++)binding[5*i+j]=columns[j][i]
    binding[5*i+4]=rows[i]
  }
  const subject=rig.castSurface=new Mesh(g)
  subject.userData.cast=palette
  rig.root.add(subject)
  light[31]=Number(rig.female)
  const fit=rig.female?fitNeckline(g):null
  function dress(id){
    light[27]=Number(rig.female||id!=='gym')
    if(!fit)return
    const pattern=women[id]
    fit(pattern)
    light[22]=pattern.sleeve
    light[23]=pattern.stand
    edge.setHex(pattern.edge).toArray(light,24)
    return {pos:g.attributes.position.array,norm:g.attributes.normal.array,uv:g.attributes.cut.array}
  }
  function pose(feet,fitted,state){
    palette.update(feet.right,feet.left,fitted,state)
    weights(fitted,poseWeights)
    light[10]=openLight(light[0],fitted.grab??0)
    light[11]=openLight(light[1],fitted.cradle??0)
    light.set(palette.capWeights.value,12)
    light[20]=palette.toePoint.value
    light.set(palette.uniform.value,208)
    skin.world.set(subject.matrixWorld.elements)
    for(const lock of locks)lock.world.set(rig.joints.neck.matrixWorld.elements)
  }
  return {rig,pose,dress,items:[skin,...locks]}
}

function apparatus(){
  const items=data.frame.map(s=>drawable(s))
  const cloth=items.find(m=>m.mode===2)
  const wire=items.find(m=>m.instances.length>16)
  cloth.dynamic=true
  wire.moving=true
  const trampoline=assembleTrampoline('game',{
    createSupports:()=>new Group(),createPads:()=>new Group(),
    createBed:dimensions=>bindBedMesh(dimensions,(w,h,nx,nz)=>{
      const g=new BufferGeometry()
      g.parameters={width:w,height:h,widthSegments:nx,heightSegments:nz}
      g.setAttribute('position',new BufferAttribute(cloth.pos.slice(),3))
      g.setAttribute('normal',new BufferAttribute(cloth.norm.slice(),3))
      g.setIndex(new BufferAttribute(cloth.index,1))
      return new Mesh(g)
    })
  })
  const {bed,suspension}=trampoline
  const coils=suspension.children.find(m=>m.isInstancedMesh)
  if(coils.instanceMatrix.array.length!==wire.instances.length)throw Error('Spring layout changed')
  let last,version=-1
  function capture(){
    // Tension temporarily swaps draw buffers. Keep stable views on the
    // Swift side and include the transition back to the measured surface.
    const {position,normal}=bed.geometry.attributes
    if(position!==last||position.version!==version){
      cloth.pos.set(position.array)
      cloth.norm.set(normal.array)
      wire.instances.set(coils.instanceMatrix.array)
      cloth.world[16]++
      last=position
      version=position.version
    }
  }
  return {items,trampoline,capture}
}

export function stage(canvas,camera,arenas,id,kit){
  const cast=makeCast(id),{rig}=cast
  cast.dress(kit)
  const {items,trampoline,capture}=apparatus()
  const fit=bedFit(trampoline.bed)
  const feet=createFootRoll(rig,trampoline,fit.gap),tension=createTension(trampoline,rig,fit)
  const contacts=bedContacts(trampoline,rig,fit.section)
  if(contacts.points.length!==44||contacts.detail.length!==16)throw Error('Bed contact layout changed')
  const vp=new Matrix4(),focus=new Vector2(),flow=shutter(rig)
  const {cameraStep,priorEye,olderEye,landmarks,athleteBounds}=flow.uniforms
  function expose(cam,sample){
    const height=canvas.pixels??canvas.height,width=Math.round(cam.aspect*height)
    focusPlane(focus,cam,rig.joints.hip,height)
    flow.sample(sample,cam,width,height)
    light[lens]=1/width
    light[lens+1]=1/height
    focus.toArray(light,lens+2)
    cameraStep.value.toArray(light,lens+4)
    priorEye.value.toArray(light,lens+8)
    olderEye.value.toArray(light,lens+24)
    athleteBounds.value.toArray(light,lens+40)
    for(let i=0;i<20;i++)landmarks.value[i].toArray(light,lens+44+i*4)
  }
  const look={
    track,reach,firstDrop,light(){},prepare(){},contact(){},
    draw(_,scene,cam,{state,fitted,sample}){
      try{
        feet.apply(state,fitted)
        cast.pose(feet,fitted,state)
        tension.apply(state)
        contacts.update()
        for(let i=0;i<contacts.points.length;i++)contacts.points[i].toArray(light,32+4*i)
        capture()
        cam.updateMatrixWorld()
        cam.position.toArray(light,28)
        expose(cam,sample)
        camera.set(vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).elements)
      }finally{
        tension.restore()
        feet.restore()
      }
    }
  }
  const view=createView(canvas,null,arenas,look)
  const world=playStage(view,trampoline,new Group(),rig,()=>{})
  view.scene.updateMatrixWorld(true)
  globalThis.inspectCast?.(rig.root.parent.position,rig.castSurface)
  return {render:world.render,dress:cast.dress,items:[...items,...cast.items]}
}
