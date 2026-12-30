// Build the live game's geometry once. Keep the original indices, bones,
// motion correctives, maps and instance transforms. Only the GPU bindings
// differ between the Three renderer and the native render pass.
import {createHash} from 'node:crypto'
import {createCanvas} from '@napi-rs/canvas'
import {officials} from '../web/film/scenery.js'
import {printBytes} from './print.mjs'
import {readFileSync} from 'node:fs'
import {packStream} from './streams.mjs'
import {bakeArenas} from './bake-arenas.mjs'
import {unpackAthlete} from '../web/cast/unpack.js'
import {capSurface} from '../web/cast/scalp.js'
import {castRig} from '../web/visuals/rig.js'
import {dressHair} from '../web/film/groom.js'
import {dressHardware} from '../web/film/hardware.js'
import {dressPads} from '../web/film/padding.js'
import {weaveBed} from '../web/film/webbing.js'
import {createTrampoline} from '../studies/trampoline/model.js'
import {splitLighting,extendAtlas} from '../web/film/irradiance.js'
import {radiance} from '../web/visuals/radiance.js'
import {shaderSource} from './metal-source.mjs'

const read=name=>readFileSync('../web/'+name)
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')

function packBuffers(){
  const parts=[],streams=new Map(),images=new Map(),checks={}
  let offset=32
  function append(bytes){
    const at=offset,pad=(8-bytes.length%8)%8
    parts.push(bytes,Buffer.alloc(pad))
    offset+=bytes.length+pad
    return at
  }
  function stream(array,stride){
    if(array instanceof Float32Array&&!array.every(Number.isFinite))throw Error('Invalid mesh data')
    const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength)
    const key=hash(bytes)
    if(!streams.has(key)){
      const packed=packStream(bytes,stride)
      const at=append(packed),length=packed.length<bytes.length?packed.length:0
      streams.set(key,[at,length])
      checks[at]={hash:key,bytes:bytes.length,length}
    }
    const [at,length]=streams.get(key)
    return [at,array.length,array.constructor.name,length]
  }
  // Reuse the encoded plate, not a decoded RGBA bitmap for every venue.
  function artwork(bytes){
    const key=hash(bytes)
    if(!images.has(key))images.set(key,[append(bytes),bytes.byteLength])
    return images.get(key)
  }
  return {parts,stream,artwork,checks,get size(){return offset}}
}

function attribute(a){
  if(a.array instanceof Float32Array&&!a.isInterleavedBufferAttribute)return a.array
  const result=new Float32Array(a.count*a.itemSize)
  for(let i=0,k=0;i<a.count;i++)for(let j=0;j<a.itemSize;j++)result[k++]=a.getComponent(i,j)
  return result
}

// Mode is a function constant. The driver removes the other materials
// and their unused textures from the pipeline for each draw.
function modeFor({name,material,geometry:{attributes:a}}){
  if(a.lockDirection)return material.transparent?4:6
  if(a.stockFinish)return 0
  if(a.sew)return 5
  if(a.deckFinish)return 10
  if(name==='Jumping bed')return 2
  if(name==='Spare landing beds')return 11
  if(name==='Championship felt'||name==='Varnished maple')return 7
  if(material.transparent)return 8
  if(material.alphaTest)return 9
  if(material.isMeshBasicMaterial)return 1
  throw Error('Unknown scene material '+name)
}

async function collect(asset,root,sources=new WeakMap()){
  const {stream,artwork}=asset,objects=[]
  root.updateMatrixWorld(true)
  const meshes=[]
  root.traverseVisible(m=>{if(m.isMesh)meshes.push(m)})
  for(const m of meshes){
    const {geometry:g,material:mat,name}=m,a=g.attributes,n=a.position.count
    const mode=modeFor(m),map=mode===5||mode===10?mat.bumpMap:mat.map
    const spec={name,mode,matrix:m.matrixWorld.toArray(),double:mat.side===2}
    if(m.instanceColor)throw Error('Unexpected instance colours on '+name)
    if(m.isInstancedMesh)spec.instances=stream(m.instanceMatrix.array.slice(0,16*m.count))
    spec.pos=stream(attribute(a.position),-12)
    spec.index=stream(g.index?new Uint32Array(g.index.array):Uint32Array.from({length:n},(_,i)=>i),-4)
    if(a.normal&&!mat.isMeshBasicMaterial)spec.norm=stream(attribute(a.normal),-12)
    if(a.uv)spec.uv=stream(attribute(a.uv),-8)
    const detail=mat.alphaMap??mat.userData.shaderTextures?.[0]
    if(detail){
      const {data,width,height}=detail.image
      spec.roots=stream(data,-2)
      spec.rootSize=[width,height]
    }
    if(map){
      const im=map.image
      if(map.isDataTexture){
        spec.texture=stream(im.data,-4)
        spec.width=im.width
        spec.height=im.height
        if(im.data.length!==4*im.width*im.height)throw Error('Invalid '+name+' texture')
      }else{
        // The officials are identical in every perimeter atlas. Keep one
        // original rectangle and composite before generating native mipmaps.
        if(a.courtGloss){
          const [x,y,w,h]=officials
          const tile=createCanvas(w,h)
          tile.getContext('2d').drawImage(im,-x,-y)
          spec.patch=[...artwork(await printBytes(tile)),x,y]
          im.getContext('2d').clearRect(x,y,w,h)
        }
        spec.image=artwork(sources.get(im)??await printBytes(im))
        if(!map.flipY)throw Error('Unexpected texture orientation on '+name)
      }
    }
    // A vertex can carry either opacity or per-vertex light. Keep both
    // distinct from the theatre-wide tint on the background shell.
    const tint=mat.color.toArray()
    const rgba=new Float32Array(n*4)
    for(let i=0;i<n;i++){
      const c=mat.vertexColors&&a.color
      for(let j=0;j<3;j++)rgba[4*i+j]=tint[j]*(c?c.getComponent(i,j):1)
      rgba[4*i+3]=(c?.itemSize===4?c.getW(i):1)*mat.opacity
    }
    if(mode===7||name==='Competition hall'){
      const shader={uniforms:{},vertexShader:'',fragmentShader:''}
      mat.onBeforeCompile(shader)
      const u=shader.uniforms
      if(u.houseLight){
        spec.param=u.houseLight.value.toArray()
        spec.gain=tint[0]
        for(let i=0;i<n;i++)for(let j=0;j<3;j++)rgba[4*i+j]/=tint[j]
      }
      if(u.feltMap){
        const {data,width,height}=u.feltMap.value.image
        spec.roots=stream(data,-2)
        spec.rootSize=[width,height]
      }
      if(u.floorTone)spec.param=[...u.floorTone.value.toArray(),u.courtReach?.value??0]
    }
    spec.rgb=stream(rgba,4)
    const extras=[a.stockFinish,a.sew,a.finish,a.deckFinish,a.deckCut,a.lockDirection,a.lockEdge,a.courtGloss,a.courtOffset].filter(Boolean)
    if(extras.length){
      const extra=new Float32Array(8*n)
      let cursor=0
      for(const field of extras){
        const values=attribute(field)
        if(field.itemSize+cursor>8)throw Error('Excess attributes on '+name)
        for(let i=0;i<n;i++)for(let j=0;j<field.itemSize;j++)extra[8*i+cursor+j]=values[field.itemSize*i+j]
        cursor+=field.itemSize
      }
      spec.extra=stream(extra,-32)
    }
    objects.push(spec)
  }
  return objects
}

async function actor(asset,id){
  const rig=castRig(id),g=unpackAthlete(read('cast/'+id+'.bin'),rig.female)
  rig.root.traverse(o=>{if(o.isMesh)o.visible=false})
  dressHair(rig,capSurface(g,rig.female))
  const hair=await collect(asset,rig.root)
  if(hair.length!==2||hair.some(o=>![4,6].includes(o.mode)))throw Error('Missing groom')
  for(const m of hair)delete m.matrix // attached to the neck in play
  const {position,cut,castWeight,castIndex,castRow,shadeA,shadeB,shadeC}=g.attributes
  const {stream}=asset
  const body={mode:3,name:id+' · fitted athlete',pos:stream(position.array,-12),
    uv:stream(cut.array),index:stream(g.index.array,24),rgb:stream(castWeight.array),
    joints:stream(castIndex.array),rows:stream(castRow.array,-2),sculpt:stream(g.userData.shoulders.image.data,8),
    shade:[shadeA,shadeB,shadeC].map(a=>stream(a.array,-4))}
  return {body,hair}
}

function warmStreams(actor,checks){
  const table=new Map()
  for(const mesh of [actor.body,...actor.hair])for(const ref of [...Object.values(mesh),...mesh.shade??[]]){
    if(!Array.isArray(ref)||typeof ref[2]!=='string')continue
    const [offset,,,length]=ref,{bytes}=checks[offset]
    if(length&&bytes>=32768)table.set(offset,[offset,length,bytes])
  }
  return [...table.values()]
}

export async function bake(){
  const asset=packBuffers()
  const {parts,checks,artwork}=asset
  const athletes={male:await actor(asset,'male'),female:await actor(asset,'female')}
  const t=createTrampoline()
  dressHardware(t)
  dressPads(t)
  weaveBed(t)
  const frame=await collect(asset,t.root)
  const {rooms,catalog}=await bakeArenas(asset,(...args)=>collect(asset,...args))
  const {probes,field}=splitLighting(new Uint8Array(read('film/assets/lighting.bin')))
  const atlas=extendAtlas(await radiance(null,probes),field)
  if(atlas.width!==198||atlas.height!==284)throw Error('Unexpected light grid')
  const maps=['cast/textile','visuals/elbow','visuals/womens-arm','visuals/knee'].map(name=>artwork(read(name+'.webp')))
  const lighting=artwork(Buffer.from(atlas.data.buffer))
  const shader=artwork(Buffer.from(shaderSource()))
  const warm=Object.fromEntries(Object.entries(athletes).map(([id,a])=>[id,warmStreams(a,checks)]))
  const digest=createHash('sha256')
  for(const part of parts)digest.update(part)
  const signature=digest.digest('hex').slice(0,32)
  return {parts,maps,lighting,shader,catalog,warm,checks,cache:{athletes,frame,rooms,signature,bytes:asset.size}}
}
