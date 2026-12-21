import * as T from 'three'
import {transform} from 'arena-transform'

// Only static inputs are baked. Positions, UVs, normals and lights still
// follow the live skeleton, including interrupted transitions and seat drops.
const data=__DATA__
const smooth=T.MathUtils.smoothstep,rad=Math.PI/180
const unit=new Float32Array(new T.Matrix4().elements)
const types={Float32Array,Float64Array,Uint8Array,Uint32Array}
const signature=new Uint8Array(32)
if(!globalThis.arenaRead(0,signature)||String.fromCharCode(...signature)!==data.signature)
  throw Error('Mismatched Tramped graphics. Rebuild the app bundle.')
export function read(name,reserve=0){
  const [offset,n,t]=data.table[name]
  const result=new types[t](n+reserve)
  if(!globalThis.arenaRead(offset,reserve?result.subarray(0,n):result))throw Error('Missing art data for '+name)
  return result
}
function output(packet,key,n){
  return new Float32Array(packet.buffer,packet.byteOffset+data.table[key][1]*8,n)
}
function attach(spec,parents){
  const m=new T.Mesh()
  m.name=spec.name
  m.material.name=spec.material
  m.matrixAutoUpdate=false
  m.matrix.fromArray(spec.matrix)
  const position=new T.BufferAttribute(read(spec.pos),3)
  m.geometry.setAttribute('position',position)
  if(spec.norm){
    const {mode,dynamic,width,height}=spec
    const entry=m.readyMesh={m,pos:position.array,mode,dynamic,width,height,instances:unit,world:new Float32Array(17)}
    for(const slot of ['norm','uv','index','texture','rgb','extra'])entry[slot]=read(spec[slot])
  }
  parents[spec.parent].add(m)
  return m
}
export function createGym(){
  const group=new T.Group()
  for(const spec of data.objects)if(spec.gym)attach(spec,[group])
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
function poseBatch(legs,torso){
  const count=torso.geometry.attributes.position.count
  const sizes=[legs[0].geometry.attributes.position.count*4,legs[1].geometry.attributes.position.count*4,0,count*3+140]
  const keys=['leg0','leg1','skin','body']
  const offsets=[8]
  for(let i=0;i<4;i++)offsets.push(offsets[i]+data.table[keys[i]][1]+sizes[i])
  const work=new Float64Array(offsets[4])
  work[0]=6;work.set(offsets,2)
  const parts=keys.map((key,i)=>{
    const p=work.subarray(offsets[i],offsets[i+1])
    p.set(read(key))
    return p
  })
  return {work,parts}
}

function legMesh(mesh,sock,index,side,state,batch){
  const pos=mesh.geometry.attributes.position,feet=sock.geometry.attributes.position
  // Initial support is sampled before the first visible pose, in the same
  // neutral inspection stance as the original display rig.
  feet.array.set(read('flat'+index))
  const leg=batch.parts[index],foot=read('foot'+index,2*feet.count)
  const points=output(leg,'leg'+index,pos.count*5),uv=points.subarray(pos.count*3)
  const xyz=points.subarray(0,pos.count*3),sole=output(foot,'foot'+index,feet.count*3)
  const {thigh,knee,ankle}=side
  let first=true
  const prepare=()=>{
    const a=thigh.rotation,b=knee.rotation,k=ankle.rotation.z
    const grab=state.grab??0,cradle=state.cradle??0,sit=state.sit??0,lean=sit>.84?state.lean:0
    const point=smooth(-k,9*rad,73*rad),squeeze=grab*point
    if(first||foot[2]!==point||foot[3]!==squeeze){
      foot[2]=point;foot[3]=squeeze
      globalThis.arenaMesh(foot)
      feet.array.set(sole)
      feet.needsUpdate=true
    }
    if(!first&&leg[11]===a.x&&leg[12]===a.y&&leg[13]===a.z&&leg[14]===b.x&&leg[15]===b.y&&
        leg[16]===b.z&&leg[17]===k&&leg[18]===grab&&leg[19]===cradle&&leg[20]===sit&&leg[21]===lean)return
    first=false
    leg[11]=a.x;leg[12]=a.y;leg[13]=a.z
    leg[14]=b.x;leg[15]=b.y;leg[16]=b.z;leg[17]=k
    leg[18]=grab;leg[19]=cradle;leg[20]=sit;leg[21]=lean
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
  const out=output(body,'body',n*3)
  const transforms=bones.map(transform),chest=transforms[3].t
  const armRotation=new T.Quaternion()
  const curl=[0,0]
  const oldSkin=new Float64Array(91),oldBody=new Float64Array(196)
  const skinState=skin.subarray(0,91),bodyState=body.subarray(0,196)
  let valid=false
  function unchanged(){
    if(!valid||body[9])return false
    for(let i=0;i<91;i++)if(skin[i]!==oldSkin[i])return false
    for(let i=3;i<196;i++)if(body[i]!==oldBody[i])return false
    return true
  }
  for(let i=0;i<2;i++)sides[i].wrist.userData.curl=v=>{curl[i]=v}
  body[2]=data.table.body[1]
  const nodes=[joints.lumbar,joints.middle,joints.chest,...sides.flatMap(s=>[s.shoulder,s.elbow,s.wrist,s.knee])]
  state.plantHands=(_,weight)=>{
    if(!weight||!state.sit||!globalThis.bedGrid)return
    valid=false
    body[0]=5;body[18]=weight
    body.set(mesh.matrixWorld.elements,196)
    body.set(globalThis.bedGrid,body[2]+n*3)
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
    for(let i=0;i<transforms.length;i++)skin.set(transforms[i].t,8*i)
    skin[88]=lift;skin[89]=curl[0];skin[90]=curl[1]
    body[0]=4;body[3]=lift;body[4]=angle;body[5]=state.hold;body[6]=state.grab
    body[7]=state.cradle;body[8]=state.reach;body[9]=state.sit;body[10]=state.gripArc
    body[11]=state.ankle;body[12]=state.hip
    for(let i=0;i<2;i++){
      body[13+2*i]=sides[i].elbow.rotation.z
      body[14+2*i]=sides[i].shoulder.rotation.x
    }
    for(let i=0;i<nodes.length;i++)body.set(nodes[i].matrixWorld.elements,20+16*i)
    // The controller can emit a new pose object for an unchanged hold.
    // World rotation alone has no effect on skinning in model space.
    if(unchanged())return
    batch.work[1]|=4
  }
  const flush=()=>{
    p.array.set(out)
    p.needsUpdate=true
    oldSkin.set(skinState);oldBody.set(bodyState);valid=true
  }
  return {prepare,flush}
}

export function nativeRig(root,base,joints,sides,finish){
  if(!finish)return measureOnly(sides)
  // Wrist-to-shin transforms are calibrated from the complete pike on the
  // build host, never from the first interrupted grip during a live run.
  for(let i=0;i<2;i++)sides[i].wrist.userData.calf=new T.Matrix4().fromArray(data.calves[i])
  const bindings=[root,joints.neck,base,...sides.map(s=>s.ankle)]
  const legs=[],feet=[]
  let torso
  for(const spec of data.objects)if(!spec.gym){
    const m=attach(spec,bindings)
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
  const batch=poseBatch(legs,torso)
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
export function prepareBed(position){
  const d=new Float64Array(144+Math.ceil(position.array.length/2))
  const v=new Float32Array(d.buffer,144*8,position.array.length)
  d[0]=1;d[1]=position.count
  v.set(position.array)
  return (grid,depth,x,z,hx,hz,nx,nz)=>{
    if(grid){
      globalThis.bedGrid=grid.data
      globalThis.bedFall=null
      d[0]=1;d.set(grid.data,2)
    }else{
      // The fall uses the analytic bed profile. Pass the same clamped
      // contact and dimensions as the display mesh.
      globalThis.bedGrid=null
      globalThis.bedFall=d
      d[0]=8;d[2]=depth;d[3]=x;d[4]=z;d[5]=hx;d[6]=hz;d[7]=nx;d[8]=nz
    }
    globalThis.arenaMesh(d)
    position.array.set(v)
    position.needsUpdate=true
  }
}
