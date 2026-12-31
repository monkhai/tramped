import * as T from 'three'
import base from './assets/body.json' with {type:'json'}
import {makeKit} from './leotard.js'
import {refreshNormals,refreshBounds} from './normals.js'

const smooth=T.MathUtils.smoothstep
function average(rows){
  const out=rows[0].slice()
  for(let k=0;k<out.length;k++){
    let sum=0
    for(let j=0;j<rows.length;j++)sum+=rows[j][k]
    out[k]=sum/rows.length
  }
  return out
}

// Subdivide the fitted MakeHuman quads once. Interpolating the weights with
// the positions keeps the smooth edge loops at the wrists and the shoulders.
function subdivide({vertices,faces}) {
  const neighbors=vertices.map(()=>[]),corners=vertices.map(()=>[])
  const refined=vertices.slice(),edges=new Map()
  const sides=faces.reduce((sum,face)=>sum+face.length,0)
  const Index=vertices.length+faces.length+sides>65535?Uint32Array:Uint16Array
  const indices=new Index(6*sides),ring=[]
  let at=0
  for(const face of faces) {
    const center=refined.push(average(face.map(i=>vertices[i])))-1
    for(let j=0;j<face.length;j++){
      const i=face[j],k=face[(j+1)%face.length],key=Math.min(i,k)*vertices.length+Math.max(i,k)
      corners[i].push(refined[center])
      const e=edges.get(key)
      const v=vertices[i],w=vertices[k],c=refined[center]
      if(e===undefined){
        // First visit to an edge also fixes both neighbour lists in
        // summation order. Every subsequent face reuses this midpoint.
        neighbors[i].push(k)
        neighbors[k].push(i)
        ring[j]=refined.length
        edges.set(key,ring[j])
        refined.push(average([v,w,c]))
      }else{
        const target=refined[e]
        for(let t=0;t<target.length;t++)target[t]=(target[t]+(v[t]+w[t]+c[t])/3)/2
        ring[j]=e
      }
    }
    for(let j=0;j<face.length;j++){
      indices[at++]=face[j]
      indices[at++]=ring[j]
      indices[at++]=center
      indices[at++]=face[j]
      indices[at++]=center
      indices[at++]=ring[(j+face.length-1)%face.length]
    }
  }
  for(let i=0;i<vertices.length;i++){
    const n=neighbors[i].length
    if(n!==corners[i].length)continue
    const f=average(corners[i]),a=average(neighbors[i].map(j=>vertices[j]))
    refined[i]=vertices[i].map((p,k)=>(f[k]+a[k]+(n-2)*p)/n)
  }
  return {refined,indices}
}

// Rigid transforms in dual-quaternion form preserve arm volume through
// twisting and deep bends. Bind origins are in model space, in metres.
function transform(joint) {
  const q=new T.Quaternion(), move=new T.Vector3(), pivot=joint.getWorldPosition(new T.Vector3())
  const t=new Float64Array(8)
  function update(rotation) {
    if(rotation)q.copy(rotation)
    else q.setFromRotationMatrix(joint.matrixWorld)
    move.copy(pivot).applyQuaternion(q).negate().add(joint.getWorldPosition(move2)).multiplyScalar(.5)
    const {x,y,z}=move
    t[0]=q.x; t[1]=q.y; t[2]=q.z; t[3]=q.w
    t[4]=x*q.w+y*q.z-z*q.y
    t[5]=y*q.w+z*q.x-x*q.z
    t[6]=z*q.w+x*q.y-y*q.x
    t[7]=-x*q.x-y*q.y-z*q.z
  }
  const move2=new T.Vector3()
  return {update,t}
}

// Relax just the armpit and deltoid, across the actual surface edges. The
// fixed border keeps the torso and lower arm attached without blurring them.
function shoulderSurface(geometry,weights,bind){
  const {position:positions,bindPoint:rest}=geometry.attributes
  const indices=geometry.index.array
  const region=new Map()
  for(let i=0;i<rest.count;i++){
    const y=rest.getY(i),u=rest.getW(i)
    const strength=smooth(y,.255,.36)*smooth(u,.001,.14)
    if(strength>0)region.set(i,{strength,ring:new Set()})
  }
  for(let i=0;i<indices.length;i+=3){
    for(let k=0;k<3;k++){
      region.get(indices[i+k])?.ring.add(indices[i+(k+1)%3])
      region.get(indices[i+k])?.ring.add(indices[i+(k+2)%3])
    }
  }
  const relax=[...region].map(([i,{strength,ring}])=>({
    i:3*i,strength,ring:[...ring].map(k=>3*k),
    side:weights[i].shoulder,cap:smooth(rest.getW(i),.13,.7)
  }))
  if(bind)bind.cap=relax
  const next=new Float32Array(positions.array.length)
  return function smoothCap(lift,angle){
    // The upper edge of the socket pinches early in the reach, before
    // the clavicle has risen much. Ease that crease out first.
    const amount=.85*(.4*smooth(angle,65*Math.PI/180,75*Math.PI/180)+.6*lift)
    const p=positions.array
    for(let it=0;it<22;it++){
      for(const {i,strength,ring} of relax){
        let x=0,y=0,z=0
        for(const j of ring){x+=p[j];y+=p[j+1];z+=p[j+2]}
        const a=amount*strength
        next[i]=p[i]+a*(x/ring.length-p[i])
        next[i+1]=p[i+1]+a*(y/ring.length-p[i+1])
        next[i+2]=p[i+2]+a*(z/ring.length-p[i+2])
      }
      for(const {i} of relax){p[i]=next[i];p[i+1]=next[i+1];p[i+2]=next[i+2]}
    }
    // Recenter the raised upper arm and restore the lost muscle volume
    // in its own frame. Both offsets taper to zero before the elbow.
    for(const {i,side,cap} of relax){
      if(!side||!cap)continue
      const m=side.joint.matrixWorld.elements
      const x=p[i]-m[12], y=p[i+1]-m[13], z=p[i+2]-m[14]
      const along=-x*m[4]-y*m[5]-z*m[6]
      const lateral=x*m[8]+y*m[9]+z*m[10]
      const falloff=lift*cap*smooth(along,-.10,.02)
      const dx=.030*falloff*(1-smooth(along,.06,.25))
      const dz=(lateral+.049*side.s)*.16*falloff*(1-smooth(along,.035,.24))
      p[i]+=dx*m[0]+dz*m[8]
      p[i+1]+=dx*m[1]+dz*m[9]
      p[i+2]+=dx*m[2]+dz*m[10]
    }
  }
}

export function addBody(root,baseNode,joints,sides,finish){
  if(finish?.contactsOnly)return {deform:()=>{},dress:null}
  const {refined,indices}=subdivide(base)
  const {mat,dress}=makeKit()
  mat.userData.studySurface=true
  const bones=[baseNode,joints.lumbar,joints.middle,joints.chest,joints.neck,
    ...sides.flatMap(side=>[side.shoulder,side.elbow,side.wrist])]
  root.updateMatrixWorld(true)
  const transforms=bones.map(transform)
  const chest=transforms[3].t
  // Compose directly from the local shoulder quaternion. A shortest-path
  // blend between the chest and arm would reverse at 180°.
  const shoulders=sides.map(({s,shoulder},i)=>({
    s,joint:shoulder,arm:transforms[5+3*i],elbow:transforms[6+3*i].t
  }))
  const armRotation=new T.Quaternion()
  const g=new T.BufferGeometry()
  const positions=new T.BufferAttribute(new Float32Array(refined.length*3),3)
  const rest=new T.BufferAttribute(new Float32Array(refined.length*4),4)
  const color=new T.BufferAttribute(new Float32Array(refined.length*3),3)
  const weights=refined.map(([x,y,z,u,l,w,finger],i)=>{
    const spine=[smooth(y,finish?.waistStart??.052,.209),smooth(y,.192,.322),smooth(y,.308,.429),smooth(y,.535,.646)]
    const arm=z>0?5:8
    const links=[]
    function add(bone,value){if(value>.00001)links.push([transforms[bone].t,value])}
    add(0,(1-u)*(1-spine[0]))
    for(let k=0;k<4;k++)add(k+1,(1-u)*(spine[k]-(spine[k+1]||0)))
    add(arm,u-l);add(arm+1,l-w);add(arm+2,w)
    links.sort((a,b)=>b[1]-a[1])
    // Subtle compression in the fitted fabric just above the waistband.
    const az=Math.abs(z)
    const ripples=finish?.tailored?0:.0015*Math.sin(246*y+Math.cos(x*44)+z*35)*Math.cos(z*24)*
      Math.exp(-(((y-.176)/.042)**2))*(1-u)
    const shade=1-.24*(1-smooth(az,.137,.198))*u-.16*Math.max(0,1-Math.abs(y-.13)*48)*(1-u)
      -.16*smooth(y,.56,.638)+ripples*30
    color.setXYZ(i,shade,shade,shade)
    rest.setXYZW(i,x+ripples*x*8,y,z+ripples*z*7,u)
    const shoulder=u>.00001&&y>.255?shoulders[z>0?0:1]:null
    return {links,finger,shoulder}
  })
  g.setIndex(new T.BufferAttribute(indices,1))
  g.setAttribute('position',positions)
  g.setAttribute('bindPoint',rest)
  g.setAttribute('color',color)
  const bind=finish?.binding
  if(bind)Object.assign(bind,{rest,weights,transforms})
  const smoothCap=shoulderSurface(g,weights,bind)
  const mesh=new T.Mesh(g,mat)
  mesh.castShadow=mesh.receiveShadow=true
  mesh.name='HM08 • fitted torso, leotard, arms and hands'
  root.add(mesh)
  const shape=finish?.body?.(mesh,joints,sides)
  const curl=[0,0]
  sides.forEach((side,i)=>{side.wrist.userData.curl=amount=>{curl[i]=amount}})
  function deformVertices(lift){
    for(let i=0;i<weights.length;i++){
      const {links,finger,shoulder}=weights[i]
      const active=lift>0&&shoulder
      const first=active?chest:links[0][0]
      // Keep the eight dual-quaternion components in registers as
      // the blend advances. The accumulation order is unchanged.
      let a=0,b=0,c=0,s=0,e=0,f=0,h=0,g=0
      for(let l=0;l<links.length;l++){
        const q=links[l][0],w=links[l][1]
        // Keep the upper arm's continuous sign, and match the elbow to
        // the arm. All spine links follow the chest.
        const ref=active&&q===shoulder.elbow?shoulder.arm.t:first
        const dot=ref[0]*q[0]+ref[1]*q[1]+ref[2]*q[2]+ref[3]*q[3]
        const factor=dot<0&&!(active&&q===shoulder.arm.t)?-w:w
        a+=q[0]*factor;b+=q[1]*factor;c+=q[2]*factor;s+=q[3]*factor
        e+=q[4]*factor;f+=q[5]*factor;h+=q[6]*factor;g+=q[7]*factor
      }
      const k=2/(a*a+b*b+c*c+s*s)
      const x=rest.getX(i), y=rest.getY(i), z=rest.getZ(i)
      const grip=finger*curl[z>0?0:1]
      const py=y+grip*Math.max(0,-y-.108)*.46
      const pz=z-Math.sign(z)*grip*Math.max(0,-y-.088)*.48
      const r=b*pz-c*py, t=c*x-a*pz, v=a*py-b*x
      positions.setXYZ(i,x+k*(s*(r+e)+b*(v+h)-c*(t+f)-g*a),
        py+k*(s*(t+f)+c*(r+e)-a*(v+h)-g*b),
        pz+k*(s*(v+h)+a*(t+f)-b*(r+e)-g*c))
    }
    if(lift)smoothCap(lift,joints.shoulder.rotation.z)
    shape?.()
  }
  function deform(){
    for(const frame of transforms)frame.update()
    const angle=joints.shoulder.rotation.z
    const lift=smooth(angle,65*Math.PI/180,175*Math.PI/180)
    if(lift)for(const side of shoulders){
      armRotation.fromArray(chest)
      if(joints.upperChest)armRotation.multiply(joints.upperChest.quaternion)
      side.arm.update(armRotation.multiply(side.joint.quaternion))
    }
    if(bind?.draw){
      if(!bind.draw(positions.array,lift,angle,curl))return
    }else deformVertices(lift)
    positions.needsUpdate=true
    refreshNormals(g)
    refreshBounds(g)
  }
  return {deform,dress}
}
