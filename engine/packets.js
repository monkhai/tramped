// Shared immutable mesh inputs. Metal bakes these on the build host.
// Browser rigs build the identical arrays once, after fitting the athlete.
export function legPacket(data,h){
  const {rows,stride,bends,rise,cos,lateral}=h
  const {side,heights,fixedX,fixedZ,tucked,piked,pressure,seat,bend,cut,skin}=data
  // Header, hinge/axis data per ring and static vertex coefficients.
  // Output arrays and a cached cross-section follow the immutable part.
  const count=stride*rows.length
  // The optional pelvis follows the regular rings, with seven bind
  // coefficients per vertex. Slots 24–26 carry the other hip's rotation.
  const extra=skin?skin.length/7:0
  // These fields are authored in Float32 buffers. Keep columns contiguous
  // and widen on use. The other fit has no four-way trouser drape at all.
  if(!(heights instanceof Float32Array)||heights.length<4*count)throw Error('Unexpected drape plane')
  const columns=heights.some(x=>x!==0)?11:7,slots=Math.ceil(count/2)
  const d=new Float64Array(48+rows.length*8+stride*2+columns*slots+count+7*extra)
  d.set([2,count+extra,rows.length,stride,side,...[-.068,.076,.399,.518].map(y=>rows.findIndex(([t])=>t>y)),lateral(0),lateral(.445)])
  d[23]=extra
  d[27]=columns
  let k=48
  const smooth=(x,a,b)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
  for(let r=0;r<rows.length;r++){
    const [t,,,,,fan]=rows[r]
    d.set([t,fan??-1,lateral(t),bends[0][2][r],bends[1][2][r],cut[3*r*stride+2],smooth(t,.082,.194),0],k)
    k+=8
  }
  for(let j=0;j<stride;j++){d[k++]=data.cos[j];d[k++]=data.sin[j]}
  for(const field of [fixedX,fixedZ,seat,bend,pressure,tucked,piked]){
    if(!(field instanceof Float32Array)||field.length<count)throw Error('Unexpected profile plane')
    new Float32Array(d.buffer,k*8,count).set(field.subarray(0,count))
    k+=slots
  }
  for(let c=0;c<columns-7;c++){
    const target=new Float32Array(d.buffer,k*8,count)
    for(let i=0;i<count;i++)target[i]=heights[4*i+c]
    k+=slots
  }
  // The rise term is independent of pose. Its cosine uses full precision.
  for(let i=0;i<count;i++)d[k++]=rise(rows[Math.floor(i/stride)][0],cos[i%stride])
  if(skin)d.set(skin,k)
  return d
}

// Positions, UVs and a pair of profile coordinates. WebGL also keeps
// original and current fold colors. Two float components fill one slot.
export function legStorage(count,colors=false){
  return Math.ceil((colors?13:7)*count/2)
}

// Group points with the same ordered influences. The sign of each
// quaternion pair depends on the pose, but is common to the entire group.
// A rigid point needs no weights. Keep bind positions in their source
// Float32 format and every authored scalar coefficient in double.
function skinPacket({weights,transforms,rest}){
  if(!(rest.array instanceof Float32Array))throw Error('Unexpected bind precision')
  const joints=new Map(transforms.map(({t},i)=>[t,i]))
  const groups=new Map()
  for(let i=0;i<weights.length;i++){
    const {links,finger,shoulder}=weights[i]
    if(!links.length||links.length>7)throw Error('Unexpected skin weights')
    const anchor=shoulder?(rest.getZ(i)>0?6:9):0
    const rigid=!anchor&&links.length===1&&links[0][1]===1
    const grip=!!finger
    let key=0
    for(const [bone,w] of links){
      const joint=joints.get(bone)
      if(!Number.isInteger(joint)||joint>10||!w)throw Error('Invalid skin influence')
      key=12*key+joint+1
    }
    key=key*40+anchor*4+2*Number(grip)+Number(rigid)
    let group=groups.get(key)
    if(!group){
      const bones=links.map(([bone])=>joints.get(bone))
      group={anchor,rigid,grip,bones,rows:[]}
      groups.set(key,group)
    }
    group.rows.push(i)
  }
  let length=96
  for(const {rows,bones,rigid,grip} of groups.values()){
    length+=5+bones.length+rows.length*(2+Number(grip)+(rigid?0:bones.length))
  }
  const skin=new Float64Array(length)
  skin[91]=weights.length
  skin[92]=groups.size
  let at=96
  for(const {anchor,rigid,grip,bones,rows} of groups.values()){
    skin.set([rows.length,bones.length,anchor,Number(rigid),Number(grip),...bones],at)
    at+=5+bones.length
    const points=new Float32Array(skin.buffer,8*at,4*rows.length)
    at+=2*rows.length
    let k=0
    for(const i of rows){
      points[k++]=rest.getX(i)
      points[k++]=rest.getY(i)
      points[k++]=rest.getZ(i)
      points[k++]=i
      if(grip)skin[at++]=weights[i].finger
      if(!rigid)for(const [,w] of weights[i].links)skin[at++]=w
    }
  }
  return skin
}

export function bodyPackets(b){
  const n=b.weights.length,skin=skinPacket(b)
  // All secondary offsets use the current joint matrices, never cached frames.
  const d=new Array(256).fill(0)
  d[0]=4;d[1]=n
  const group=(a,f)=>{
    d.push(a.length)
    for(const v of a)d.push(...f(v))
  }
  // Jacobi smoothing needs two small XYZ buffers rather than a second
  // copy of the torso. Put moving points first and fixed neighbors last.
  // Each row keeps its original neighbor order, including irregular rings.
  let scratch=140 // shared with the planted-hand height grid
  function smoothing(rows,cap){
    const points=[],local=new Map()
    function vertex(offset){
      const index=offset/3
      if(!Number.isInteger(index)||index<0||index>=n)throw Error('Invalid smoothing point')
      if(!local.has(index))local.set(index,points.push(index)-1)
      return local.get(index)
    }
    for(const v of rows)vertex(cap?v.i:v.at)
    if(points.length!==rows.length)throw Error('Repeated smoothing point')
    const links=[]
    for(const v of rows){
      const ring=cap?v.ring:v.n
      if(!ring.length||ring.length>n)throw Error('Invalid smoothing ring')
      links.push(ring.length)
      for(const i of ring)links.push(vertex(i))
    }
    scratch=Math.max(scratch,6*points.length)
    d.push(rows.length,points.length)
    for(const v of rows)d.push(cap?v.strength:v.amount)
    if(cap)for(const v of rows)d.push(v.side?.s??0,v.cap)
    for(const i of points)d.push(i)
    for(const i of links)d.push(i)
  }
  smoothing(b.cap,true)
  group(b.muscle,v=>[v.i,v.key,v.lift-v.round,v.width])
  group(b.forearm,v=>[v.i,v.key,v.x,v.z])
  for(const arm of b.arms)group(arm,v=>[v.i,v.relax,v.width,v.cap,v.weight,v.stretch,v.contraction,
    v.f,v.u,v.lateral,v.inward,v.shorten,v.blend])
  group(b.jersey,v=>[v.j,['lumbar','middle','chest'].indexOf(v.node.name),v.x,v.z,v.back])
  smoothing(b.rings,false)
  group(b.elevation,v=>[v.i,v.depth,v.breadth])
  group(b.raised,v=>[v.i,v.key,v.shift,v.taper])
  for(const hand of b.hands)group(hand,v=>[3*v.i,v.x,v.y,v.z,v.straight,v.sweep,v.strength,
    v.u,v.b,v.f,v.sign,v.calf.x,v.calf.y,v.calf.z,v.pad,v.support,v.close])
  const body=Float64Array.from(d)
  return {skin,body,bodySlots:Math.ceil(3*n/2)+scratch}
}

export function footPacket(f){
  const n=f.rise.length
  const d=new Float64Array(8+8*n)
  d.set([3,n])
  d.set(f.flat,8);d.set(f.extended,8+3*n);d.set(f.rise,8+6*n);d.set(f.squeeze,8+7*n)
  return d
}

// A stride rotates each leg independently. The packet always receives
// that side's local joint angles, including the rotation about the shin.
export function updateLeg(d,thigh,knee,ankle,state,first=false){
  const a=thigh.rotation,b=knee.rotation,k=ankle.rotation.z
  // A striding leg also deforms the shared centre of the pelvis.
  if(d[23]){
    const other=state.hips[-d[4]]?.rotation??a
    if(d[24]!==other.x||d[25]!==other.y||d[26]!==other.z)first=true
    d[24]=other.x;d[25]=other.y;d[26]=other.z
  }
  const grab=state.grab??0,cradle=state.cradle??0,sit=state.sit??0,lean=sit>.84?state.lean:0
  if(!first&&d[11]===a.x&&d[12]===a.y&&d[13]===a.z&&d[14]===b.x&&d[15]===b.y&&
      d[16]===b.z&&d[17]===k&&d[18]===grab&&d[19]===cradle&&d[20]===sit&&d[21]===lean)return false
  d[11]=a.x;d[12]=a.y;d[13]=a.z
  d[14]=b.x;d[15]=b.y;d[16]=b.z;d[17]=k
  d[18]=grab;d[19]=cradle;d[20]=sit;d[21]=lean
  return true
}

// Same order as the fitted skin and cloth rows in bodyPackets. This writer
// copies only the changing part of the two buffers, including both wrists.
export function torsoInputs(skin,body,transforms,joints,sides,state){
  const nodes=[joints.lumbar,joints.middle,joints.chest,...sides.flatMap(s=>[s.shoulder,s.elbow,s.wrist,s.knee])]
  const oldSkin=new Float64Array(91),oldBody=new Float64Array(196)
  const skinState=skin.subarray(0,91),bodyState=body.subarray(0,196)
  let valid=false
  // Different pose objects can describe the exact same hold. Compare the
  // transforms used by the mesh, not just the name of the shape. A seat
  // contact always needs a fresh, unplanted mesh before the next draw.
  function changed(){
    if(!valid||body[9])return true
    for(let i=0;i<91;i++)if(skin[i]!==oldSkin[i])return true
    for(let i=3;i<196;i++)if(body[i]!==oldBody[i])return true
    return false
  }
  function prepare(lift,angle,curl){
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
    return changed()
  }
  function save(){
    oldSkin.set(skinState);oldBody.set(bodyState);valid=true
  }
  function plant(grid,matrix,weight){
    valid=false
    body[0]=5;body[18]=weight
    body.set(matrix,196)
    body.set(grid,body.length-140)
  }
  return {prepare,save,plant}
}
