import {addBody} from './body.js'
import {addLeg} from './trousers.js'
import {stance} from './stance.js'
import * as THREE from 'three'
import {refreshNormals,refreshBounds} from './normals.js'

const rad = Math.PI / 180
const tau = Math.PI * 2
const shade = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .83 })
const smooth = THREE.MathUtils.smoothstep
const bump = (n,center,width)=>Math.exp(-(((n-center)/width)**2))

// A tiny repeating knit relief, separate from the large colour pattern.
function cloth(material, u, v) {
  const size=64, data=new Uint8Array(size*size)
  for(let i=0;i<data.length;i++){
    const x=(i%size)*Math.PI/3.2, y=Math.floor(i/size)*Math.PI/4
    data[i]=128+29*Math.cos(x+.55*Math.cos(y))+39*Math.sin(y)*Math.sin(x)+13*Math.sin(i*23)
  }
  const weave = new THREE.DataTexture(data,size,size,THREE.RedFormat)
  weave.minFilter=THREE.LinearMipmapLinearFilter
  weave.magFilter=THREE.LinearFilter
  weave.generateMipmaps=true
  weave.wrapS=weave.wrapT=THREE.RepeatWrapping
  weave.repeat.set(u,v)
  weave.needsUpdate=true
  material.vertexColors=true
  material.bumpMap=weave
  material.bumpScale=.00072
  material.roughness=.65
  return material
}
function fan(at,depth,width,offset,count=16) {
  return Array.from({length:count},(_,i)=>[at,depth,width,offset,0,(i+.5)/count])
}

// Monotone slopes keep the sculpted sections smooth without overshooting at
// knuckles, cuffs or the duplicate rings used to wrap a tightly folded knee.
function refine(rows,spacing) {
  const result=[]
  const derivative=(a,b,c,k)=>{
    if(!a || !c || b[0]===a[0] || b[0]===c[0]) return 0
    const p=((b[k]||0)-(a[k]||0))/(b[0]-a[0])
    const q=((c[k]||0)-(b[k]||0))/(c[0]-b[0])
    return p*q<=0?0:2*p*q/(p+q)
  }
  rows.forEach((a,i)=>{
    result.push(a)
    const b=rows[i+1]
    if(!b)return
    const d=b[0]-a[0], count=Math.ceil(d/spacing)
    for(let j=1;j<count;j++){
      const t=j/count, r=[a[0]+t*d]
      for(let k=1;k<=4;k++){
        r.push((a[k]||0)*(1-t)**2*(1+2*t)+(b[k]||0)*t*t*(3-2*t)+
          d*t*(1-t)*((1-t)*derivative(rows[i-1],a,b,k)-t*derivative(a,b,rows[i+2],k)))
      }
      result.push(r)
    }
  })
  return result
}

function node(parent, x=0, y=0, z=0) {
  const o = new THREE.Group()
  o.position.set(x,y,z)
  parent.add(o)
  return o
}

function surface(parent, geometry, material = shade) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

// A row is [distance along bone, depth radius, width radius, front offset, side offset].
// Cross-sections at a hinge fan out over the outside of the bend. They keep the
// same radius as the limb folds, so a bent knee doesn't pinch into a thin line.
function loft(parent, rows, tint, {down=false, steps=24, hinges=[], material=shade, sectionZ, shift, centerZ, sculpt, rise, spacing, finish, extension=0} = {}) {
  if(spacing) rows=refine(rows,spacing)
  const axis = down ? -1 : 1
  const bends = hinges.map(([pivot,joint,transition])=>{
    const fans=rows.filter(r=>r[0]===pivot && r[5]!=null)
    return [pivot,joint,rows.map(([d,,,,,fan])=>{
      if(d===pivot && fan!=null)return fan
      if(!fans.length)return smooth(d,pivot-transition,pivot+transition)
      return d<pivot ? fans[0][5]*smooth(d,pivot-transition,pivot)
        : 1-(1-fans.at(-1)[5])*smooth(-d,-pivot-transition,-pivot)
    })]
  })
  const g = new THREE.BufferGeometry()
  const stride = steps+1, count = rows.length*stride
  // The fitted pelvis shares the thigh ring. Its remaining vertices use
  // the same buffers, outside the regular rows and their UV wrap seam.
  g.userData.rings={stride,count}
  const coords = new THREE.BufferAttribute(new Float32Array(3*(count+extension)),3)
  const colors = new THREE.BufferAttribute(new Float32Array(3*(count+extension)),3)
  const uv = new THREE.BufferAttribute(new Float32Array(2*(count+extension)),2)
  const profileX = new Float32Array(count), profileZ = new Float32Array(count)
  const indices = []
  const sin = Array.from({length:stride},(_,i)=>Math.sin(tau*i/steps))
  const cos = Array.from({length:stride},(_,i)=>Math.cos(tau*i/steps))
  const c = new THREE.Color()
  rows.forEach(([d,depth,width,x=0,z=0],i) => {
    for (let j=0;j<=steps;j++) {
      const k=i*stride+j
      c.set(typeof tint==='function' ? tint(d,cos[j],sin[j]) : tint)
      const [offset,light=1]=sculpt ? sculpt(d,cos[j],sin[j]) : [0]
      c.multiplyScalar(light)
      profileX[k]=x+(depth+offset)*cos[j]
      profileZ[k]=sectionZ ? sectionZ(d,width+offset,sin[j]) : z+sin[j]*(width+offset)
      colors.setXYZ(k,c.r,c.g,c.b)
      uv.setXY(k,j/steps,d)
      if (i && j) {
        const a=k-stride-1,b=k-1,h=k-stride
        if(down) indices.push(a,h,b,h,k,b)
        else indices.push(a,b,h,h,b,k)
      }
    }
  })
  g.setAttribute('position',coords)
  g.setAttribute('color',colors)
  g.setAttribute('uv',uv)
  g.setIndex(indices)
  surface(parent,g,material)
  const lateral=t=>centerZ ? centerZ(t) : 0
  const shape=finish?.(g,rows,stride,material,profileX,profileZ,{rows,stride,bends,rise,cos,lateral})
  // The ring center follows the full bone transform. Its cross-section
  // interpolates across the joint. Keeping these separate preserves limb
  // lengths even at sharp bends, and permits twist at the same time.
  const center=new THREE.Vector3(), pivotPoint=new THREE.Vector3()
  const orientation=new THREE.Quaternion(), relative=new THREE.Quaternion(), pivotRotation=new THREE.Quaternion()
  const euler=new THREE.Euler(), basis=new THREE.Matrix4()
  const bendRows=()=>{
    rows.forEach(([t,,,,,fan],i) => {
      const z=lateral(t)
      center.set(0,axis*t,z)
      let spread=0
      orientation.identity()
      for(let h=bends.length-1; h>=0; h--) {
        const [pivot,joint,weights]=bends[h]
        // Open the extra pleat rings during deep bends. In a straight leg
        // distribute the rotation over the cloth instead of a sharp ridge.
        const crease=1-smooth(Math.abs(joint.quaternion.w),.935,.995)
        const relaxed=smooth(t,pivot-.071,pivot+.071)
        const w=THREE.MathUtils.lerp(relaxed,weights[i],crease)
        if(fan!=null && t===pivot)spread=crease
        if(!w)continue
        const r=joint.rotation
        relative.setFromEuler(euler.set(r.x*w,r.y*w,r.z*w,r.order))
        const follow=THREE.MathUtils.lerp(relaxed,Number(t>pivot),crease)
        if(follow){
          pivotPoint.set(0,axis*pivot,lateral(pivot))
          const q=follow===1?joint.quaternion:follow===w?relative:
            pivotRotation.setFromEuler(euler.set(r.x*follow,r.y*follow,r.z*follow,r.order))
          center.sub(pivotPoint).applyQuaternion(q).add(pivotPoint)
        }
        orientation.premultiply(relative)
      }
      const m=basis.makeRotationFromQuaternion(orientation).elements
      if(fan!=null)center.addScaledVector(pivotPoint.set(m[4],m[5],m[6]),axis*(fan-.5)*(.00004+.00496*spread))
      const side=(shift ? shift(t) : 0)-z
      for(let j=0;j<=steps;j++) {
        const k=i*stride+j, x=profileX[k], lateral=profileZ[k]+side
        const dy=rise?rise(t,cos[j]):0
        coords.setXYZ(k,center.x+m[0]*x+m[4]*dy+m[8]*lateral,
          center.y+m[1]*x+m[5]*dy+m[9]*lateral,center.z+m[2]*x+m[6]*dy+m[10]*lateral)
      }
    })
    shape?.()
  }
  const bend = () => {
    if(shape?.beforeBend?.()===false)return
    if(shape?.bend)shape.bend()
    else bendRows()
    coords.needsUpdate = true
    refreshNormals(g)
    const n=g.getAttribute('normal')
    // The two ends of the UV strip occupy the same line.
    for(let i=0;i<count;i+=stride){
      const k=i+steps
      const x=n.getX(i)+n.getX(k), y=n.getY(i)+n.getY(k), z=n.getZ(i)+n.getZ(k)
      const l=Math.hypot(x,y,z) || 1
      n.setXYZ(i,x/l,y/l,z/l)
      n.setXYZ(k,x/l,y/l,z/l)
    }
    shape?.finishNormals?.(n)
    refreshBounds(g)
  }
  bend()
  return bend
}

// Optional render-only finishers act on the mesh before normals are
// calculated. A measuring rig can use exactly the original surfaces.
export function createAthlete(finish) {
  const root = new THREE.Group()
  root.name = 'Gymnast'
  const hip=node(root), base=node(hip)
  const lumbar=node(base,0,.155)
  const middle=node(lumbar,0,.105)
  const chest=node(middle,0,.11)
  const neck=node(chest,0,.22)
  const head=node(neck, .013, .28)
  const joints={hip,lumbar,middle,chest,neck,head}
  const bend=[]
  const sides = [1,-1].map(s=>{
    const thigh=node(base,0,0,s*.078)
    const knee=node(thigh,0,-.445,-s*.021)
    const ankle=node(knee,0,-.43,-s*.016)
    const toe=node(ankle,.18,-.055,0)
    const shoulder=node(chest,0,.16,.188*s)
    const elbow=node(shoulder,0,-.30)
    const wrist=node(elbow,0,-.255)
    const hand=node(wrist,0,-.179)
    if(s===1) Object.assign(joints,{shoulder,elbow,wrist,hand,knee,ankle,toe})
    bend.push(addLeg(base,thigh,knee,ankle,s,{loft,fan,bump,smooth,node,cloth,finish}))
    return {s,thigh,knee,ankle,shoulder,elbow,wrist,hand,toe}
  })
  for(const [name,joint] of Object.entries(joints))joint.name=name

  const {deform,dress}=addBody(root,base,joints,sides,finish)
  bend.push(deform)

  function applyPose(p={}, transformsOnly=false, minimumCurl=0, stride=null) {
    const a=k=>(p[k]??0)*rad
    // Keep pelvis tilt distinct from hip flexion. Positive back angles
    // round the torso forward and negative angles arch it backward.
    hip.rotation.set(a('leanSide'),a('leanTwist'),0,'YXZ')
    base.rotation.z=-a('lean')
    for(const key of ['lumbar','middle','chest','neck']){
      joints[key].rotation.set(a(key+'Side'),a(key+'Twist'),-a(key),'ZXY')
    }
    // Let each clavicle rise on an arc during the overhead reach. The
    // chest-to-shoulder distance stays fixed, including during scrubbing.
    const lift=.064*smooth(a('shoulder'),65*rad,175*rad)
    const high=.16*Math.cos(lift)+.188*Math.sin(lift)
    const wide=.188*Math.cos(lift)-.16*Math.sin(lift)
    for(const {s,thigh,knee,ankle,shoulder,elbow,wrist} of sides){
      // X points forward, Y up, Z to the side. Mirroring only the two
      // off-plane axes keeps the arms and legs paired around the midline.
      thigh.rotation.set(-s*a('hipSide'),-s*a('hipTwist'),a('hip')+a('lean'),'ZXY')
      knee.rotation.set(-s*a('kneeSide'),-s*a('kneeTwist'),-a('knee'),'ZXY')
      ankle.rotation.set(-s*a('ankleSide'),-s*a('ankleTwist'),-a('ankle'),'ZXY')
      shoulder.position.set(0,high,s*wide)
      shoulder.rotation.set(-s*a('spread'),-s*a('shoulderTwist'),a('shoulder'),'ZXY')
      elbow.rotation.set(-s*a('elbowSide'),-s*a('elbowTwist'),a('elbow'),'ZXY')
      if(stride){
        // Independent sagittal joint angles during a running stride.
        const limb=s>0?stride.near:stride.far
        for(const [joint,angle] of [[thigh,limb.hip+(p.lean??0)],[knee,-limb.knee],[ankle,-limb.ankle],
            [shoulder,limb.shoulder],[elbow,limb.elbow]]){
          joint.rotation.z+=(angle*rad-joint.rotation.z)*stride.weight
        }
      }
      wrist.rotation.set(-s*a('wristSide'),-s*a('wristTwist'),a('wrist'),'ZXY')
    }
    finish?.arms?.(sides,p)
    root.updateMatrixWorld(true)
    if(!transformsOnly&&!finish?.contactsOnly){
      for(const {knee,ankle,wrist,hand} of sides){
        const point=new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld)
        const shin=new THREE.Line3(new THREE.Vector3().setFromMatrixPosition(knee.matrixWorld),
          new THREE.Vector3().setFromMatrixPosition(ankle.matrixWorld))
        const dist=shin.closestPointToPoint(point,true,new THREE.Vector3()).distanceTo(point)
        wrist.userData.curl(Math.max(minimumCurl,(1-smooth(dist,.095,.235))*smooth(a('knee'),.25,1.4)))
      }
      for(const update of bend)update()
    }
  }
  // Record the garment and skin coordinates once with the arms at rest.
  // They follow the same vertices through bends and twists in the editor.
  if(!finish?.contactsOnly){
    applyPose(stance)
    root.traverse(mesh=>{
      if(!mesh.isMesh || !mesh.material.userData.studySurface)return
      const g=mesh.geometry
      g.setAttribute('study',g.attributes.position.clone().applyMatrix4(mesh.matrixWorld))
      g.setAttribute('studyNormal',g.attributes.normal.clone().transformDirection(mesh.matrixWorld))
    })
  }
  applyPose()
  return {root,joints,applyPose,sides,dress}
}
