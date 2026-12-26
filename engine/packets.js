// Shared immutable mesh inputs. Metal bakes these on the build host.
// Browser rigs build the identical arrays once, after fitting the athlete.
export function legPacket(data,h){
  const {rows,stride,bends,rise,cos,lateral}=h
  const {side,heights,fixedX,fixedZ,tucked,piked,pressure,seat,bend,cut,skin}=data
  // Header, hinge/axis data per ring, static vertex coefficients. Scratch
  // positions, UVs and the Jacobi output follow the immutable part at runtime.
  const count=stride*rows.length
  // The optional pelvis follows the regular rings, with seven bind
  // coefficients per vertex. Slots 24–26 carry the other hip's rotation.
  const extra=skin?skin.length/7:0
  const d=new Float64Array(32+rows.length*8+stride*2+12*count+7*extra)
  d.set([2,count+extra,rows.length,stride,side,...[-.068,.076,.399,.518].map(y=>rows.findIndex(([t])=>t>y)),lateral(0),lateral(.445)])
  d[23]=extra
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
  for(let i=0;i<count;i++)d[k++]=rise(rows[Math.floor(i/stride)][0],cos[i%stride])
  if(skin)d.set(skin,k)
  return d
}

export function bodyPackets(b,sections){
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
  const group=(a,f)=>{
    d.push(a.length)
    const start=d.length
    for(const v of a)d.push(...f(v))
    // The mobile packer uses these boundaries to share matching columns.
    sections?.push({start,end:d.length,count:a.length})
  }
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
    body.set(grid,body[2]+3*body[1])
  }
  return {prepare,save,plant}
}
