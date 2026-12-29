// Evaluate the web's procedural venues on the build host where Canvas 2D
// is available. The phone reads only the buffers for the current room.
import {createCanvas,Path2D} from '@napi-rs/canvas'
import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {arenas,gym} from '../web/arenas/catalog.js'
import {championship,disposeRoom} from '../web/arenas/field.js'
import {badge} from '../web/arenas/art.js'
import {wardrobe} from './graphics-source.mjs'

const {leotardArt}=await import(wardrobe+'/web/arenas/leotards.js')

function geometryFor(mesh){
  if(!mesh.isInstancedMesh)return mesh.geometry
  const matrix=new T.Matrix4(),tint=new T.Color(),parts=[]
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,matrix)
    mesh.getColorAt(i,tint)
    const part=mesh.geometry.clone().applyMatrix4(matrix)
    const colors=part.attributes.color
    for(let j=0;j<colors.count;j++)
      colors.setXYZ(j,colors.getX(j)*tint.r,colors.getY(j)*tint.g,colors.getZ(j)*tint.b)
    parts.push(part)
  }
  const result=mergeGeometries(parts)
  for(const part of parts)part.dispose()
  return result
}

function pixels(image){
  if(!image)return {width:1,height:1,texture:new Uint8Array([255,255,255,255])}
  // Competition art is behind the apparatus. Pack half-resolution maps
  // and flip the rows to match the web CanvasTexture's UV origin.
  const width=image.width/2,height=image.height/2
  const canvas=createCanvas(width,height),c=canvas.getContext('2d')
  c.translate(0,height)
  c.scale(1,-1)
  c.drawImage(image,0,0,width,height)
  return {width,height,texture:new Uint8Array(c.getImageData(0,0,width,height).data)}
}

function bakeRoom(entry,save){
  const room=championship(entry,'trampoline',{grain:false})
  room.updateMatrixWorld(true)
  const objects=[]
  room.traverseVisible(mesh=>{
    if(!mesh.isMesh)return
    const g=geometryFor(mesh),a=g.attributes,m=mesh.material
    const n=a.position.count,rgb=new Float32Array(n*3)
    const c=a.color,color=m.color
    for(let i=0;i<n;i++){
      rgb[i*3]=color.r*(m.vertexColors?c.getX(i):1)
      rgb[i*3+1]=color.g*(m.vertexColors?c.getY(i):1)
      rgb[i*3+2]=color.b*(m.vertexColors?c.getZ(i):1)
    }
    const {width,height,texture}=pixels(m.map?.image)
    // Mode 9 is unlit canvas artwork with alpha cutouts. Solid hardware
    // uses the regular lit material and untextured signs use mode 1.
    const mode=m.alphaTest?9:m.isMeshBasicMaterial?1:0
    const spec={name:mesh.name,material:m.name,parent:0,matrix:mesh.matrixWorld.toArray(),
      mode,dynamic:false,width,height}
    const fields={pos:a.position.array,norm:a.normal.array,rgb,uv:a.uv.array,
      index:g.index?new Uint32Array(g.index.array):Uint32Array.from({length:n},(_,i)=>i),
      extra:new Float32Array(12),texture}
    for(const [field,data] of Object.entries(fields)){
      if(data instanceof Float32Array&&!data.every(Number.isFinite))throw Error('Invalid arena mesh')
      spec[field]=save(data)
    }
    objects.push(spec)
    if(g!==mesh.geometry)g.dispose()
  })
  disposeRoom(room)
  return objects
}

export function bakeArenas(save,artwork){
  const rooms={},catalog=[]
  // The web builders use only these two browser primitives.
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  try{
    for(const entry of arenas){
      if(entry!==gym)rooms[entry.id]=bakeRoom(entry,save)
      const {id,city,year,venue,series,winner,team}=entry
      // The full-screen wardrobe needs finer edges than the torso in play.
      const print=(swatch,female=false)=>artwork(leotardArt(swatch?createCanvas(512,640):createCanvas(256,320),entry,swatch,female)
        .toBuffer('image/webp',swatch?80:94))
      catalog.push({id,city,year,venue,series,winner,team,swatch:print(true),femaleSwatch:print(true,true),
        fabric:entry===gym?undefined:print(false),
        art:entry===gym?undefined:artwork(Buffer.from(badge(entry,'image/webp').split(',')[1],'base64'))})
    }
  }finally{
    delete globalThis.document
    delete globalThis.Path2D
  }
  return {rooms,catalog}
}
