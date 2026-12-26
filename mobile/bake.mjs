// Build-time only. Record the actual rig, cloth cuts and bind data from the
// approved web scene. The phone reuses these immutable inputs across poses.
import {readFileSync} from 'node:fs'
import {bodyPackets,footPacket} from '../engine/packets.js'
import {createHash} from 'node:crypto'
import {packStream} from './streams.mjs'
import {bakeArenas} from './bake-arenas.mjs'

export function captureEdits(path,art){
  const main=path.startsWith(art)
  if(path.endsWith('/pose/athlete.js')){
    if(!main)return [['  return {root,joints,applyPose,sides,dress}', '  arenaBake.meter={root,joints,sides}\n  return {root,joints,applyPose,sides,dress}']]
    // Keep the pinned skeleton, but build its leg buffers with the same
    // ring counts, attached pelvis and hinge definitions as the web.
    const loft=/function loft\([\s\S]*?\n\}/
    return [[loft,readFileSync('../pose/athlete.js','utf8').match(loft)[0]]]
  }
  // Use the web fit's own packet inputs so the sleeve and waist shaping
  // are captured together with the skin, without duplicating its rules.
  if(path.endsWith('/web/visuals/rig.js'))
    return [['fitUpper(m,j,s,state,binding)','fitUpper(m,j,s,state,arenaBake)']]
  if(!main&&!path.endsWith('/web/scene.js')&&!path.endsWith('/web/visuals/trousers.js'))return []
  const records={
    'web/scene.js':[['  person.add(rig.root)',`  arenaBake.rig=rig;arenaBake.gym=gym
  arenaBake.frame=trampoline.root
  arenaBake.flatBed=trampoline.bed.geometry.attributes.position.array.slice()
  arenaBake.flat=rig.sides.map(s=>s.ankle.getObjectsByProperty("isMesh",true)[0].geometry.attributes.position.array.slice())
  person.add(rig.root)`]],
    'web/visuals/trousers.js':[['    const base=color.array.slice()', '    arenaBake.legs.push(packet())\n    const base=color.array.slice()']],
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
  // A zero compressed length means a raw copy.
  function stream(array,width){
    const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength)
    const key=createHash('sha256').update(bytes).digest('hex')
    if(!streams.has(key)){
      const {bytes:packed,filter}=packStream(array,width,key)
      const at=append(packed),length=packed.length<bytes.length?packed.length:0
      streams.set(key,[at,length,filter])
      checks[at]={hash:key,bytes:bytes.length,length,filter}
    }
    const [offset,length,filter]=streams.get(key)
    return [offset,array.length,array.constructor.name,length,filter]
  }
  function save(name,array,target=table){
    if(target[name])throw Error('Duplicate buffer '+name)
    // 'extra' begins with three uchar4 values stored in the same byte plane.
    if(!name.endsWith('extra')&&(array instanceof Float64Array||array instanceof Float32Array)&&!array.every(Number.isFinite))
      throw Error('Invalid numeric data for '+name)
    // Match the 12-float material record in surface.js.
    const width=name.endsWith('extra')?12*4:undefined
    target[name]=stream(array,width)
    return name
  }
  // PNGs, swatches and badges are already compressed. Swift can give the
  // system decoders a slice of the file without copying through JSCore.
  const artwork=bytes=>[append(bytes),bytes.byteLength]
  return {parts,table,save,stream,artwork,checks,get size(){return offset}}
}

// Many arm, hand and leg coefficients are identical across fits or sides,
// interleaved with a few that differ. Share matching columns and keep the
// header and variable-width neighbour lists contiguous.
function packPacket(packet,sections,stream){
  if(!packet.every(Number.isFinite))throw Error('Invalid numeric data in pose packet')
  const blocks=[]
  let cursor=0
  for(const {start,end,count} of sections){
    const width=(end-start)/count
    if(!Number.isInteger(width)||width<2)continue
    if(cursor<start)blocks.push([stream(packet.subarray(cursor,start))])
    const columns=[]
    for(let c=0;c<width;c++){
      const field=new Float64Array(count)
      for(let r=0;r<count;r++)field[r]=packet[start+r*width+c]
      columns.push(stream(field))
    }
    blocks.push(columns)
    cursor=end
  }
  if(cursor<packet.length)blocks.push([stream(packet.subarray(cursor))])
  return [blocks,packet.length]
}

// See legPacket in engine/packets.js. The hinge header precedes eleven
// coefficients per vertex, a rise column and the optional pelvis.
function legSections(leg){
  const rows=leg[2],stride=leg[3],count=rows*stride,extra=leg[23]
  const start=32+rows*8+stride*2,end=start+count*11
  if(end+count+extra*7!==leg.length)throw Error('Unexpected leg packet layout')
  const sections=[{start,end,count}]
  if(extra)sections.push({start:end+count,end:leg.length,count:extra})
  return sections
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
    save('foot'+i,footPacket(b.feet[i]))
    save('flat'+i,b.flat[i])
  }
  const maps=ctx.artMaps.map(asset.artwork)
  const shader=asset.artwork(Buffer.from(ctx.arenaSource))
  // Each fit has a local name table but shares identical streams with
  // the other athlete. Only the chosen table is read on the phone.
  function packAthlete({b,ctx}){
    const rig=b.rig,bones=[rig.root,rig.joints.neck,rig.joints.hip.children[0],...rig.sides.map(v=>v.ankle)]
    const table={}
    const store=(key,array)=>save(key,array,table)
    const sections=[]
    const {skin,body}=bodyPackets(b,sections)
    store('skin',skin)
    table.body=packPacket(body,sections,asset.stream)
    for(const [i,leg] of b.legs.entries())table['leg'+i]=packPacket(leg,legSections(leg),asset.stream)
    const objects=ctx.drawList.slice(13).map((item,i)=>meshSpec(item,i,bones,store))
    if(objects.length!==9||objects.filter(x=>x.dynamic).length!==5)throw Error('Unexpected mesh layout')
    return {table,objects,calves:rig.sides.map(s=>s.wrist.userData.calf.toArray())}
  }
  const athletes={male:packAthlete(male),female:packAthlete(reference(src,'female'))}
  const {rooms,catalog}=bakeArenas(asset.stream,asset.artwork)
  const offset=asset.size
  const hash=createHash('sha256')
  for(const part of parts)hash.update(part)
  const signature=hash.digest('hex').slice(0,32)
  return {parts,maps,shader,catalog,checks:asset.checks,cache:{table,objects,supports,pads,bed,meter,athletes,rooms,signature,bytes:offset}}
}
