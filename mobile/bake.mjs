// Build-time only. Record the actual rig, cloth cuts and bind data from the
// approved web scene. The phone reuses these immutable inputs across poses.
import {bodyPackets,footPacket} from '../engine/packets.js'
import {createHash} from 'node:crypto'
import {packStream} from './streams.mjs'
import {bakeArenas} from './bake-arenas.mjs'

export function captureEdits(path,art){
  if(!path.startsWith(art))return []
  if(path.endsWith('/pose/athlete.js')){
    // Keep the pinned skeleton, but build its leg buffers with the same
    // ring counts, attached pelvis and hinge definitions as the web.
    const loft=/function loft\([\s\S]*?\n\}/
    return [[loft,"import {loft} from 'arena-loft'"]]
  }
  const records={
    'web/visuals/feet.js':[['  let previous=-1,lastSqueeze=-1','  arenaBake.feet.push({side,flat,extended,squeeze,rise})\n  let previous=-1,lastSqueeze=-1']],
    'pose/body.js':[['  const next=new Float32Array(positions.array.length)','  arenaBake.cap=relax\n  const next=new Float32Array(positions.array.length)'],
      ['  const curl=[0,0]','  Object.assign(arenaBake,{weights,rest,transforms})\n  const curl=[0,0]']]
  }
  for(const [file,edits] of Object.entries(records))if(path.endsWith('/'+file))return edits
  return []
}

function attached(m,bones){
  const relative=m.matrix.clone()
  let parent=m.parent
  while(!bones.includes(parent)){
    if(!parent)throw Error('Unexpected parent for '+m.name)
    relative.premultiply(parent.matrix)
    parent=parent.parent
  }
  return {parent:bones.indexOf(parent),matrix:relative.toArray(),name:m.name,material:m.material.name}
}

function packBuffers(start=0){
  const parts=[],table={},streams=new Map(),checks={}
  let offset=start
  function append(bytes){
    const at=offset,pad=(8-bytes.length%8)%8
    parts.push(bytes,Buffer.alloc(pad))
    offset+=bytes.length+pad
    return at
  }
  // Shared meshes, flags and colour planes recur across rooms. Keep one
  // independent stream per unique byte sequence for random access on device.
  // The table stores [offset, elements, type, Brotli length]. Zero means raw.
  function stream(array){
    const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength)
    const key=createHash('sha256').update(bytes).digest('hex')
    if(!streams.has(key)){
      const packed=packStream(bytes)
      const at=append(packed),length=packed.length<bytes.length?packed.length:0
      streams.set(key,[at,length])
      checks[at]={hash:key,bytes:bytes.length,length}
    }
    const [offset,length]=streams.get(key)
    return [offset,array.length,array.constructor.name,length]
  }
  function save(name,array,target=table){
    if(target[name])throw Error('Duplicate buffer '+name)
    // 'extra' begins with three uchar4 values stored in the same byte plane.
    if(!name.endsWith('extra')&&(array instanceof Float64Array||array instanceof Float32Array)&&!array.every(Number.isFinite))
      throw Error('Invalid numeric data for '+name)
    target[name]=stream(array)
    return name
  }
  // PNGs, swatches and badges are already compressed. Swift can give the
  // system decoders a slice of the file without copying through JSCore.
  const artwork=bytes=>[append(bytes),bytes.byteLength]
  return {parts,table,save,stream,artwork,checks,get size(){return offset}}
}

function reference(src,athlete){
  const b={legs:[],feet:[]}
  // The generated IIFE exports its inputs and draw list onto its own global.
  const ctx={performance:globalThis.performance,console,athlete}
  new Function('globalThis','arenaBake',src)(ctx,b)
  ctx.tick(0,1232/2029,1.2)
  return {b,ctx}
}

function meshSpec(item,i,bones,save){
  const {m,mode,dynamic,width,height}=item
  const mesh={...attached(m,bones),mode,dynamic,width,height}
  // Live positions and leg UVs come from the first pose. Metal recomputes
  // dynamic normals before the first draw, just as it does on later frames.
  if(dynamic)mesh.vertices=item.pos.length/3
  for(const field of ['pos','norm','rgb','uv','index','extra','texture']){
    if(dynamic&&(field==='pos'||field==='norm'||(field==='uv'&&mode===4)))continue
    mesh[field]=save(i+field,item[field])
  }
  return mesh
}

// File ranges are independent of the JS binding layout. Include only the
// larger streams for the requested gymnast and leave venue choices lazy.
function warmStreams(athletes,checks){
  function offsets(table){
    const found=new Set()
    for(const [offset] of Object.values(table))found.add(offset)
    return Array.from(found).flatMap(offset=>{
      const {length,bytes}=checks[offset]
      return length && bytes>=32768 ? [[offset,length,bytes]] : []
    })
  }
  return Object.fromEntries(Object.entries(athletes).map(([name,athlete])=>[name,offsets(athlete.table)]))
}

export function bake(src){
  const male=reference(src,'male'),{b,ctx}=male
  const asset=packBuffers(32)
  const {parts,table,save}=asset
  const meter=b.meter.sides.map(({ankle},i)=>{
    const m=ankle.getObjectsByProperty('isMesh',true).find(o=>o.material.name==='Rib knit socks')
    return {...attached(m,[ankle]),pos:save('meter'+i,m.geometry.attributes.position.array)}
  })
  // The gym is first, followed by four supports, two suspension meshes,
  // the pads and the bed. Keep the moving spring instances live. The grid
  // starts flat so the first tick can deform it for the current pose.
  const objects=ctx.drawList.slice(0,5).map((item,i)=>meshSpec(item,i,[b.gym],save))
  const frame=ctx.drawList.slice(5,13)
  if(frame[6].mode!==5||frame[7].mode!==2||!frame[7].dynamic||
    frame.slice(0,4).some(item=>item.dynamic||item.instances.length!==16))
    throw Error('Unexpected trampoline layout')
  const supports=frame.slice(0,4).map((item,i)=>meshSpec(item,'support'+i,[b.frame],save))
  const pads=meshSpec(frame[6],'pads',[b.frame],save)
  const bed=meshSpec(frame[7],'bed',[b.frame],save)
  bed.pos=save('flatBed',b.flatBed)
  for(let i=0;i<2;i++){
    const foot=footPacket(b.feet[i])
    if(!b.flat[i].every((x,j)=>Object.is(x,foot[8+j])))throw Error('Foot packet has a different neutral pose')
    save('foot'+i,foot)
  }
  const maps=ctx.artMaps.map(asset.artwork)
  const shader=asset.artwork(Buffer.from(ctx.arenaSource))
  // Each fit has a local name table but shares identical streams with
  // the other athlete. Only the chosen table is read on the phone.
  function packAthlete({b,ctx}){
    const rig=b.rig,bones=[rig.root,rig.joints.neck,rig.joints.hip.children[0],...rig.sides.map(v=>v.ankle)]
    const table={}
    const store=(key,array)=>save(key,array,table)
    const {skin,body,bodySlots}=bodyPackets(b)
    store('skin',skin)
    store('body',body)
    for(const [i,leg] of b.legs.entries())store('leg'+i,leg)
    const objects=ctx.drawList.slice(13).map((item,i)=>meshSpec(item,i,bones,store))
    if(objects.length!==9||objects.filter(x=>x.dynamic).length!==5)throw Error('Unexpected mesh layout')
    return {table,objects,bodySlots,calves:rig.sides.map(s=>s.wrist.userData.calf.toArray())}
  }
  const athletes={male:packAthlete(male),female:packAthlete(reference(src,'female'))}
  const {rooms,catalog}=bakeArenas(asset.stream,asset.artwork)
  const offset=asset.size
  const hash=createHash('sha256')
  for(const part of parts)hash.update(part)
  const signature=hash.digest('hex').slice(0,32)
  const warm=warmStreams(athletes,asset.checks)
  return {parts,maps,shader,catalog,warm,checks:asset.checks,cache:{table,objects,supports,pads,bed,meter,athletes,rooms,signature,bytes:offset}}
}
