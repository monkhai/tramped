import * as T from 'three'
import {transform} from 'arena-transform'
import {updateLeg,torsoInputs} from '../engine/packets.js'
import {bedGrid} from '../engine/surface.js'

// Only static inputs are baked. Positions, UVs, normals and lights still
// follow the live skeleton, including interrupted transitions and seat drops.
const data=__DATA__
const smooth=T.MathUtils.smoothstep,rad=Math.PI/180
const unit=new Float32Array(new T.Matrix4().elements)
const types={Float32Array,Float64Array,Uint8Array,Uint32Array}
const signature=new Uint8Array(32)
if(!globalThis.arenaRead(0,signature)||String.fromCharCode(...signature)!==data.signature)
  throw Error('Mismatched Tramped graphics. Rebuild the app bundle.')
// Inflate straight into the final typed array, including when the kernel
// reserves output space after it. No full-room scratch copy or resident atlas.
function unpack([offset,n,t,length,filter],reserve=0,destination){
  const result=destination??new types[t](n+reserve)
  const target=result.length===n?result:result.subarray(0,n)
  const ok=length?globalThis.arenaInflate(offset,length,target,filter):globalThis.arenaRead(offset,target)
  if(!ok)throw Error('Missing art data at '+offset)
  return result
}
function read(name,reserve=0){
  return unpack(data.table[name],reserve)
}
// Restore the kernel's row order once on selection. The two fits reference
// shared streams directly, so neither needs the other's full packet in RAM.
function readPacket([blocks,length],target){
  let at=0
  const scratch=new Float64Array(Math.max(...blocks.map(b=>b.length>1?b[0][1]:0)))
  for(const columns of blocks){
    const count=columns[0][1],width=columns.length
    if(width===1)unpack(columns[0],0,target.subarray(at,at+count))
    else for(let c=0;c<width;c++){
      unpack(columns[c],0,scratch)
      for(let r=0;r<count;r++)target[at+r*width+c]=scratch[r]
    }
    at+=count*width
  }
  if(at!==length)throw Error('Incomplete pose packet')
}
function output(packet,key,n,table=data.table){
  return new Float32Array(packet.buffer,packet.byteOffset+table[key][1]*8,n)
}
function attach(spec,parents,load=read){
  const m=new T.Mesh()
  m.name=spec.name
  m.material.name=spec.material
  m.matrixAutoUpdate=false
  m.matrix.fromArray(spec.matrix)
  const pos=spec.pos?load(spec.pos):new Float32Array(spec.vertices*3)
  // The fixed room, frame and pads need positions only until Metal uploads
  // them. Retaining a Three attribute would pin a second copy in JSCore.
  if(spec.mode===undefined||spec.dynamic||spec.mode===6)
    m.geometry.setAttribute('position',new T.BufferAttribute(pos,3))
  if(spec.mode!==undefined){
    const {mode,dynamic,width,height}=spec
    const entry=m.readyMesh={m,pos,mode,dynamic,width,height,instances:unit,world:new Float32Array(17)}
    if(!dynamic)entry.norm=load(spec.norm)
    entry.uv=dynamic&&mode===4?new Float32Array(spec.vertices*2):load(spec.uv)
    for(const slot of ['index','texture','rgb','extra'])entry[slot]=load(spec[slot])
  }
  parents?.[spec.parent].add(m)
  return m
}
export function createSupports(){
  const group=new T.Group()
  for(const spec of data.supports)attach(spec,[group])
  return group
}
export function createPads(){
  return attach(data.pads)
}
export function bedMesh(width,height,widthSegments,heightSegments){
  const m=attach(data.bed)
  // The sole-contact solver samples this same grid. Deformation and
  // spring extension still run through the shared trampoline code.
  m.geometry.parameters={width,height,widthSegments,heightSegments}
  m.geometry.setAttribute('normal',new T.BufferAttribute(new Float32Array(data.bed.vertices*3),3))
  return m
}
export function createArenaRoom(id){
  const group=new T.Group()
  for(const spec of data.rooms[id])attach(spec,[group],unpack)
  return group
}
export function createGym(){
  const group=new T.Group()
  for(const spec of data.objects)attach(spec,[group])
  return group
}

// The contact rig only needs the skeleton and both unmodified soles. No
// duplicate jersey, face, lights or trouser mesh is required for inertia.
function measureOnly(sides){
  for(let i=0;i<2;i++)attach(data.meter[i],[sides[i].ankle])
  return {deform:()=>{},dress:null}
}
// The three independent mesh jobs share one bridge call. Each gets its own
// disjoint view, with a private output and scratch region after its bind data.
function poseBatch(legs,torso,table){
  const count=torso.geometry.attributes.position.count
  const sizes=[legs[0].geometry.attributes.position.count*4,legs[1].geometry.attributes.position.count*4,0,count*3+140]
  const keys=['leg0','leg1','skin','body']
  const offsets=[8]
  for(let i=0;i<4;i++)offsets.push(offsets[i]+table[keys[i]][1]+sizes[i])
  const work=new Float64Array(offsets[4])
  work[0]=6;work.set(offsets,2)
  const parts=keys.map((key,i)=>{
    const p=work.subarray(offsets[i],offsets[i+1])
    if(key==='skin')unpack(table[key],0,p)
    else readPacket(table[key],p)
    return p
  })
  return {work,parts,table}
}

function legMesh(mesh,sock,index,side,state,batch){
  const pos=mesh.geometry.attributes.position,feet=sock.geometry.attributes.position
  // Initial support is sampled before the first visible pose, in the same
  // neutral inspection stance as the original display rig.
  feet.array.set(read('flat'+index))
  const leg=batch.parts[index],foot=read('foot'+index,2*feet.count)
  const points=output(leg,'leg'+index,pos.count*5,batch.table),uv=points.subarray(pos.count*3)
  const xyz=points.subarray(0,pos.count*3),sole=output(foot,'foot'+index,feet.count*3)
  const {thigh,knee,ankle}=side
  let first=true
  const prepare=()=>{
    const point=smooth(-ankle.rotation.z,9*rad,73*rad),squeeze=(state.grab??0)*point
    if(first||foot[2]!==point||foot[3]!==squeeze){
      foot[2]=point;foot[3]=squeeze
      globalThis.arenaMesh(foot)
      feet.array.set(sole)
      feet.needsUpdate=true
    }
    if(!updateLeg(leg,thigh,knee,ankle,state,first))return
    first=false
    batch.work[1]|=1<<index
  }
  const flush=()=>{
    pos.array.set(xyz)
    mesh.readyMesh.uv.set(uv)
    pos.needsUpdate=true
  }
  return {prepare,flush}
}

function upperMesh(mesh,bones,joints,sides,state,batch){
  const p=mesh.geometry.attributes.position,n=p.count
  const skin=batch.parts[2],body=batch.parts[3]
  const out=output(body,'body',n*3,batch.table)
  const transforms=bones.map(transform),chest=transforms[3].t
  const armRotation=new T.Quaternion()
  const curl=[0,0]
  for(let i=0;i<2;i++)sides[i].wrist.userData.curl=v=>{curl[i]=v}
  body[2]=batch.table.body[1]
  const inputs=torsoInputs(skin,body,transforms,joints,sides,state)
  state.plantHands=(heightAt,weight)=>{
    const grid=bedGrid(heightAt)
    if(!weight||!state.sit||!grid)return
    inputs.plant(grid,mesh.matrixWorld.elements,weight)
    batch.work[1]=8
    globalThis.arenaMesh(batch.work)
    p.array.set(out)
    p.needsUpdate=true
  }
  const prepare=()=>{
    const angle=joints.shoulder.rotation.z,lift=smooth(angle,65*rad,175*rad)
    for(let i=0;i<transforms.length;i++)transforms[i].update()
    if(lift)for(let i=0;i<2;i++)
      transforms[5+3*i].update(armRotation.fromArray(chest).multiply(sides[i].shoulder.quaternion))
    if(inputs.prepare(lift,angle,curl))batch.work[1]|=4
  }
  const flush=()=>{
    p.array.set(out)
    p.needsUpdate=true
    inputs.save()
  }
  return {prepare,flush}
}

export function nativeRig(root,base,joints,sides,finish){
  if(!finish||finish.contactsOnly)return measureOnly(sides)
  const athlete=data.athletes[finish.state.female?'female':'male']
  const load=name=>unpack(athlete.table[name])
  // Wrist-to-shin transforms are calibrated from the complete pike on the
  // build host, never from the first interrupted grip during a live run.
  for(let i=0;i<2;i++)sides[i].wrist.userData.calf=new T.Matrix4().fromArray(athlete.calves[i])
  const bindings=[root,joints.neck,base,...sides.map(s=>s.ankle)]
  const legs=[],feet=[]
  let torso
  for(const spec of athlete.objects){
    const m=attach(spec,bindings,load)
    if(spec.mode===3)torso=m
    else if(spec.mode===4)legs.push(m)
    else if(spec.dynamic)feet.push(m)
  }
  // Retain the web rig's draw order at the two shared sock cuffs.
  base.children.splice(base.children.indexOf(legs[0]),1)
  base.children.splice(base.children.indexOf(sides[1].thigh),0,legs[0])
  root.updateMatrixWorld(true)
  const bones=[base,joints.lumbar,joints.middle,joints.chest,joints.neck,
    ...sides.flatMap(s=>[s.shoulder,s.elbow,s.wrist])]
  const batch=poseBatch(legs,torso,athlete.table)
  if(finish.state.female)finish.state.hips={1:sides[0].thigh,[-1]:sides[1].thigh}
  const a=legMesh(legs[0],feet[0],0,sides[0],finish.state,batch)
  const b=legMesh(legs[1],feet[1],1,sides[1],finish.state,batch)
  const c=upperMesh(torso,bones,joints,sides,finish.state,batch)
  function deform(){
    batch.work[1]=0
    a.prepare();b.prepare();c.prepare()
    const dirty=batch.work[1]
    if(!dirty)return
    globalThis.arenaMesh(batch.work)
    if(dirty&1)a.flush()
    if(dirty&2)b.flush()
    if(dirty&4)c.flush()
  }
  return {deform,dress:null}
}
