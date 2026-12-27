import * as T from 'three'
import {transform} from 'arena-transform'
import {createSkeleton} from '../pose/skeleton.js'
import {assembleTrampoline} from '../studies/trampoline/model.js'
import {bindBedMesh} from '../studies/trampoline/bed.js'
import {legStorage,updateLeg,torsoInputs} from '../engine/packets.js'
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
function unpack([offset,n,t,length],reserve=0,destination){
  const result=destination??new types[t](n+reserve)
  const target=result.length===n?result:result.subarray(0,n)
  const ok=length?globalThis.arenaInflate(offset,length,target):globalThis.arenaRead(offset,target)
  if(!ok)throw Error('Missing art data at '+offset)
  return result
}
function read(name,reserve=0){
  return unpack(data.table[name],reserve)
}
function output(packet,key,n,table=data.table){
  return new Float32Array(packet.buffer,packet.byteOffset+table[key][1]*8,n)
}
function attach(spec,parents,load=read,table){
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
    // Static athlete columns can go from the mapped archive directly to
    // Metal. Retain typed arrays for live positions and index compaction.
    function attribute(key){
      const ref=spec[key]
      if(table&&globalThis.arenaAttribute){
        const [offset,n,type,length]=table[ref]
        if(length&&type==='Float32Array'){
          const job=globalThis.arenaAttribute(offset,length,4*n)
          if(job){(entry.prepared??={})[key]=job;return}
        }
      }
      entry[key]=load(ref)
    }
    if(!dynamic)attribute('norm')
    if(!dynamic||mode!==4)attribute('uv')
    attribute('rgb')
    attribute('extra')
    entry.index=load(spec.index)
    // The app consumes room images only through Metal. Hand it a checked
    // job instead of pinning a second RGBA copy in the JavaScript heap.
    const image=load===read?data.table[spec.texture]:load===unpack?spec.texture:null
    if(width>1 && image?.[3] && mode!==6 && globalThis.arenaTexture){
      const [offset,count,type,length]=image
      if(type!=='Uint8Array'||count!==width*height*4)throw Error('Invalid room texture')
      entry.upload=globalThis.arenaTexture(offset,length,width,height)
      if(!entry.upload)throw Error('Missing room texture at '+offset)
    }else entry.texture=load(spec.texture)
  }
  parents?.[spec.parent].add(m)
  return m
}
// Game logic and spring motion stay shared with the browser. Only mesh
// construction changes when restoring the baked trampoline and contact rig.
export function createAthlete(finish){
  return createSkeleton(finish,nativeRig)
}
export function createTrampoline(){
  return assembleTrampoline('game',{createSupports,createPads,createBed:dimensions=>bindBedMesh(dimensions,bedMesh)})
}
function createSupports(){
  const group=new T.Group()
  for(const spec of data.supports)attach(spec,[group])
  return group
}
function createPads(){
  return attach(data.pads)
}
function bedMesh(width,height,widthSegments,heightSegments){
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
function poseBatch(legs,{table,bodySlots}){
  const sizes=legs.map(leg=>legStorage(leg.geometry.attributes.position.count))
  sizes.push(0,bodySlots)
  const keys=['leg0','leg1','skin','body']
  const offsets=[8]
  for(let i=0;i<4;i++)offsets.push(offsets[i]+table[keys[i]][1]+sizes[i])
  const work=new Float64Array(offsets[4])
  work[0]=6;work.set(offsets,2)
  const parts=keys.map((key,i)=>{
    const p=work.subarray(offsets[i],offsets[i+1])
    unpack(table[key],0,p)
    return p
  })
  return {work,parts,table}
}

function legMesh(mesh,sock,index,side,state,batch){
  const pos=mesh.geometry.attributes.position,feet=sock.geometry.attributes.position
  const leg=batch.parts[index],foot=read('foot'+index,2*feet.count)
  const points=output(leg,'leg'+index,pos.count*5,batch.table)
  pos.array=points.subarray(0,pos.count*3)
  mesh.readyMesh.uv=points.subarray(pos.count*3)
  feet.array=output(foot,'foot'+index,feet.count*3)
  // Initial support is sampled before the first visible pose, in the same
  // neutral inspection stance as the original display rig.
  feet.array.set(foot.subarray(8,8+feet.array.length))
  const {thigh,knee,ankle}=side
  let first=true
  const prepare=()=>{
    const point=smooth(-ankle.rotation.z,9*rad,73*rad),squeeze=(state.grab??0)*point
    if(first||foot[2]!==point||foot[3]!==squeeze){
      foot[2]=point;foot[3]=squeeze
      globalThis.arenaMesh(foot)
      feet.needsUpdate=true
    }
    if(!updateLeg(leg,thigh,knee,ankle,state,first))return
    first=false
    batch.work[1]|=1<<index
  }
  return {prepare,flush(){pos.needsUpdate=true}}
}

function upperMesh(mesh,bones,joints,sides,state,batch){
  const p=mesh.geometry.attributes.position,n=p.count
  const skin=batch.parts[2],body=batch.parts[3]
  p.array=output(body,'body',n*3,batch.table)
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
    const m=attach(spec,bindings,load,athlete.table)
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
  const batch=poseBatch(legs,athlete)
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
