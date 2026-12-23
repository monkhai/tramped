// Build-time only. Record the actual rig, cloth cuts and bind data from the
// approved web scene. The phone reuses these immutable inputs across poses.
import {writeFileSync,readFileSync,existsSync} from 'node:fs'
import {legPacket,bodyPackets,footPacket} from '../engine/packets.js'
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'
import {bakeArenas} from './bake-arenas.mjs'

export function captureEdits(path,art){
  const main=path.startsWith(art)
  if(path.endsWith('/pose/athlete.js'))return main?
    [['  const bend = () => {', '  if(shape&&down)arenaBake.hinges.push({rows,stride,bends,rise,cos,lateral})\n  const bend = () => {']]:
    [['  return {root,joints,applyPose,sides,dress}', '  arenaBake.meter={root,joints,sides}\n  return {root,joints,applyPose,sides,dress}']]
  if(!main&&!path.endsWith('/web/scene.js')&&!path.endsWith('/web/visuals/trousers.js'))return []
  const records={
    'web/scene.js':[['  person.add(rig.root)','  arenaBake.rig=rig;arenaBake.gym=gym\n  arenaBake.flat=rig.sides.map(s=>s.ankle.getObjectsByProperty("isMesh",true)[0].geometry.attributes.position.array.slice())\n  person.add(rig.root)']],
    'web/visuals/trousers.js':[['    const base=color.array.slice()', '    arenaBake.legs.push({side,heights:heights.array,fixedX,fixedZ,tucked,piked,pressure,seat,bend,cut:cut.array,sin,cos})\n    const base=color.array.slice()']],
    'web/visuals/feet.js':[['  let previous=-1,lastSqueeze=-1','  arenaBake.feet.push({side,flat,extended,squeeze,rise})\n  let previous=-1,lastSqueeze=-1']],
    'web/visuals/hands.js':[['  function onLeg(v,k,weight,d,f,z){','  arenaBake.hands=verts\n  function onLeg(v,k,weight,d,f,z){']],
    'web/visuals/muscles.js':[['  const a=p.array\n  return ()=>{','  arenaBake.arms=arms\n  const a=p.array\n  return ()=>{']],
    'web/visuals/anatomy.js':[['  const temp=new Float32Array(rings.length*3)','  arenaBake.rings=rings\n  const temp=new Float32Array(rings.length*3)'],
      ['  const flex=[0,0]','  Object.assign(arenaBake,{muscle,forearm,raised,elevation})\n  const flex=[0,0]']],
    'web/visuals/singlet.js':[['  return ()=>{\n    const {grab','  arenaBake.jersey=profile\n  return ()=>{\n    const {grab']],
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
  const parts=[],table={}
  let offset=start
  function append(bytes){
    const at=offset,pad=(8-bytes.length%8)%8
    parts.push(bytes,Buffer.alloc(pad))
    offset+=bytes.length+pad
    return at
  }
  function save(name,array){
    if(table[name])throw Error('Duplicate buffer '+name)
    // 'extra' begins with three uchar4 values stored in the same byte plane.
    if(!name.endsWith('extra')&&(array instanceof Float64Array||array instanceof Float32Array)&&!array.every(Number.isFinite))
      throw Error('Invalid numeric data for '+name)
    const offset=append(Buffer.from(array.buffer,array.byteOffset,array.byteLength))
    table[name]=[offset,array.length,array.constructor.name]
    return name
  }
  return {parts,table,save,append,get size(){return offset}}
}

function reference(src,athlete){
  const b={legs:[],feet:[],hinges:[]}
  // The generated IIFE exports its inputs and draw list onto its own global.
  const ctx={performance:globalThis.performance,console,athlete}
  new Function('globalThis','arenaBake',src)(ctx,b)
  ctx.tick(0,1232/2029,1.2)
  return {b,ctx}
}

function meshSpec(item,i,bones,save){
  const {m,mode,dynamic,width,height}=item
  const mesh={...attached(m,bones),mode,dynamic,width,height}
  for(const field of ['pos','norm','rgb','uv','index','extra','texture'])mesh[field]=save(i+field,item[field])
  return mesh
}

export function bake(src,revision){
  const male=reference(src,'male'),{b,ctx}=male
  const asset=packBuffers(32)
  const {parts,table,save}=asset
  const meter=b.meter.sides.map(({ankle},i)=>{
    const m=ankle.getObjectsByProperty('isMesh',true).find(o=>o.material.name==='Rib knit socks')
    return {...attached(m,[ankle]),pos:save('meter'+i,m.geometry.attributes.position.array)}
  })
  // The gym is first, then eight live trampoline meshes. Both athletes
  // share the gym, measuring soles, sock deformations and weave atlas.
  const objects=ctx.drawList.slice(0,5).map((item,i)=>meshSpec(item,i,[b.gym],save))
  for(let i=0;i<2;i++){
    save('foot'+i,footPacket(b.feet[i]))
    save('flat'+i,b.flat[i])
  }
  ctx.artMaps.forEach((map,i)=>save('map'+i,map))
  function compress(build){
    const block=packBuffers()
    const objects=build(block.save)
    const compressed=deflateSync(Buffer.concat(block.parts))
    const offset=asset.append(compressed)
    return {objects,table:block.table,offset,length:compressed.length,size:block.size}
  }
  function packAthlete({b,ctx}){
    const rig=b.rig,bones=[rig.root,rig.joints.neck,rig.joints.hip.children[0],...rig.sides.map(v=>v.ankle)]
    const block=compress(save=>{
      const {skin,body}=bodyPackets(b)
      save('skin',skin);save('body',body)
      for(let i=0;i<2;i++)save('leg'+i,legPacket(b.legs[i],b.hinges[i]))
      const meshes=ctx.drawList.slice(13).map((item,i)=>meshSpec(item,i,bones,save))
      if(meshes.length!==9||meshes.filter(x=>x.dynamic).length!==5)throw Error('Unexpected mesh layout')
      return meshes
    })
    return {...block,calves:rig.sides.map(s=>s.wrist.userData.calf.toArray())}
  }
  const athletes={male:packAthlete(male),female:packAthlete(reference(src,'female'))}
  const {rooms,catalog}=bakeArenas(compress)
  const offset=asset.size
  const hash=createHash('sha256')
  for(const part of parts)hash.update(part)
  const signature=hash.digest('hex').slice(0,32)
  const file='game.generated.bin'
  if(!existsSync(file)||readFileSync(file).byteLength!==offset||!existsSync('.expo/art-signature')||readFileSync('.expo/art-signature','utf8')!==signature){
    writeFileSync(file,Buffer.concat([Buffer.from(signature),...parts]))
    writeFileSync('.expo/art-signature',signature)
  }
  console.log('Baked '+revision.slice(0,7)+' · '+(offset/1048576).toFixed(1)+' MiB')
  return {catalog,cache:{table,objects,meter,athletes,rooms,signature,bytes:offset}}
}
