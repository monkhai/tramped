// Build-time only. Record the actual rig, cloth cuts and bind data from the
// approved web scene. The phone reuses these immutable inputs across poses.
import {writeFileSync,readFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'

export function captureEdits(path,art){
  const main=path.startsWith(art)
  if(path.endsWith('/pose/athlete.js'))return main?
    [['  const bend = () => {', '  if(shape&&down)arenaBake.hinges.push({rows,stride,bends,rise,cos,lateral})\n  const bend = () => {']]:
    [['  return {root,joints,applyPose,sides,dress}', '  arenaBake.meter={root,joints,sides}\n  return {root,joints,applyPose,sides,dress}']]
  if(!main)return []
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

function legPacket(data,h){
  const {rows,stride,bends,rise,cos,lateral}=h
  const {side,heights,fixedX,fixedZ,tucked,piked,pressure,seat,bend,cut}=data
  // Header, hinge/axis data per ring, static vertex coefficients. Scratch
  // positions, UVs and the Jacobi output follow the immutable part at runtime.
  const count=stride*rows.length
  const d=new Float64Array(32+rows.length*8+stride*2+11*count)
  d.set([2,count,rows.length,stride,side,...[-.068,.076,.399,.518].map(y=>rows.findIndex(([t])=>t>y)),lateral(0),lateral(.445)])
  let k=32
  const smooth=(x,a,b)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
  for(let r=0;r<rows.length;r++){
    const [t,,,,,fan]=rows[r]
    d.set([t,fan??-1,lateral(t),bends[0][2][r],bends[1][2][r],cut[3*r*stride+2],smooth(t,.082,.194),0],k)
    k+=8
  }
  for(let j=0;j<stride;j++){d[k++]=data.cos[j];d[k++]=data.sin[j]}
  for(let i=0;i<count;i++){
    d.set([fixedX[i],fixedZ[i],seat[i],bend[i],pressure[i],tucked[i],piked[i],
      ...heights.subarray(4*i,4*i+4)],k)
    k+=11
  }
  // The rise term is independent of pose. Its cosine uses full precision.
  const elevations=new Float64Array(count)
  for(let i=0;i<count;i++)elevations[i]=rise(rows[Math.floor(i/stride)][0],cos[i%stride])
  const together=new Float64Array(d.length+count)
  together.set(d);together.set(elevations,d.length)
  return together
}

function bodyPackets(b){
  const n=b.weights.length
  // Store only actual bone influences. Most points follow a single
  // joint. Keep rest coordinates and all blend weights in double precision.
  const skin=new Float64Array(96+b.weights.reduce((count,{links})=>count+6+links.length*2,0))
  skin[91]=n
  let cursor=96
  for(let i=0;i<n;i++){
    const {links,finger,shoulder}=b.weights[i]
    skin.set([b.rest.getX(i),b.rest.getY(i),b.rest.getZ(i),finger,shoulder?(b.rest.getZ(i)>0?6:9):0,links.length],cursor)
    cursor+=6
    if(!links.length||links.length>7)throw Error('Unexpected skin weights')
    for(const [bone,w] of links){
      const joint=b.transforms.findIndex(t=>t.t===bone)
      if(joint<0||joint>10||!w)throw Error('Invalid skin influence')
      skin[cursor++]=joint;skin[cursor++]=w
    }
  }
  // All secondary offsets use the current joint matrices, never cached frames.
  const d=new Array(256).fill(0)
  d[0]=4;d[1]=n
  const group=(a,f)=>{d.push(a.length);for(const v of a)d.push(...f(v))}
  group(b.cap,v=>[v.i,v.strength,v.side?.s??0,v.cap,v.ring.length,...v.ring])
  group(b.muscle,v=>[v.i,v.key,v.lift-v.round,v.width])
  group(b.forearm,v=>[v.i,v.key,v.x,v.z])
  for(const arm of b.arms)group(arm,v=>[v.i,v.relax,v.width,v.cap,v.weight,v.stretch,v.contraction,
    v.f,v.u,v.lateral,v.inward,v.shorten,v.blend])
  group(b.jersey,v=>[v.j,['lumbar','middle','chest'].indexOf(v.node.name),v.x,v.z,v.back])
  group(b.rings,v=>[v.at,v.amount,v.n.length,...v.n])
  group(b.elevation,v=>[v.i,v.depth,v.breadth])
  group(b.raised,v=>[v.i,v.key,v.shift,v.taper])
  for(const hand of b.hands)group(hand,v=>[3*v.i,v.x,v.y,v.z,v.straight,v.sweep,v.strength,
    v.u,v.b,v.f,v.sign,v.calf.x,v.calf.y,v.calf.z,v.pad,v.support,v.close])
  return {skin,body:Float64Array.from(d)}
}

function footPacket(f){
  const n=f.rise.length
  const d=new Float64Array(8+8*n)
  d.set([3,n])
  d.set(f.flat,8);d.set(f.extended,8+3*n);d.set(f.rise,8+6*n);d.set(f.squeeze,8+7*n)
  return d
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

export function bake(src,revision){
  const b={legs:[],feet:[],hinges:[]}
  // The generated IIFE exports its inputs and draw list onto its own global.
  const ctx={performance:globalThis.performance,console}
  new Function('globalThis','arenaBake',src)(ctx,b)
  ctx.tick(0,1232/2029,1.2)
  const parts=[],table={}
  let offset=32
  function save(name,array){
    if(table[name])throw Error('Duplicate buffer '+name)
    // 'extra' begins with three uchar4 values stored in the same byte plane.
    if(!name.endsWith('extra')&&(array instanceof Float64Array||array instanceof Float32Array)&&!array.every(Number.isFinite))
      throw Error('Invalid numeric data for '+name)
    const type=array.constructor.name
    const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength)
    const pad=(8-bytes.length%8)%8
    parts.push(bytes,Buffer.alloc(pad));table[name]=[offset,array.length,type];offset+=bytes.length+pad
    return name
  }
  const meter=b.meter.sides.map(({ankle},i)=>{
    const m=ankle.getObjectsByProperty('isMesh',true).find(o=>o.material.name==='Rib knit socks')
    return {...attached(m,[ankle]),pos:save('meter'+i,m.geometry.attributes.position.array)}
  })
  const rig=b.rig,bones=[rig.root,rig.joints.neck,rig.joints.hip.children[0],...rig.sides.map(v=>v.ankle)]
  const objects=[]
  for(const [i,item] of ctx.drawList.entries()){
    if(i>=5&&i<13)continue // The bed and suspension stay live.
    const {m,mode,dynamic,width,height}=item
    const mesh={...attached(m,i<5?[b.gym]:bones),gym:i<5,mode,dynamic,width,height}
    for(const field of ['pos','norm','rgb','uv','index','extra','texture'])mesh[field]=save(i+field,item[field])
    objects.push(mesh)
  }
  if(objects.length!==14||objects.filter(x=>x.dynamic).length!==5)throw Error('Unexpected mesh layout')
  const {skin,body}=bodyPackets(b)
  save('skin',skin);save('body',body)
  for(let i=0;i<2;i++){
    save('leg'+i,legPacket(b.legs[i],b.hinges[i]))
    save('foot'+i,footPacket(b.feet[i]))
    save('flat'+i,b.flat[i])
    save('map'+i,ctx.artMaps[i])
  }
  const hash=createHash('sha256')
  for(const part of parts)hash.update(part)
  const signature=hash.digest('hex').slice(0,32)
  const file='game.generated.bin'
  if(!existsSync(file)||readFileSync(file).byteLength!==offset||!existsSync('.expo/art-signature')||readFileSync('.expo/art-signature','utf8')!==signature){
    writeFileSync(file,Buffer.concat([Buffer.from(signature),...parts]))
    writeFileSync('.expo/art-signature',signature)
  }
  console.log('Baked '+revision.slice(0,7)+' · '+(offset/1048576).toFixed(1)+' MiB')
  const calves=rig.sides.map(s=>s.wrist.userData.calf.toArray())
  return {table,objects,meter,calves,signature,bytes:offset}
}
