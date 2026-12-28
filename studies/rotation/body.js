import {Vector3, Matrix3, Quaternion} from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {trunkSegments, limbSegments} from '../../web/anatomy.js'

export const mass = 70  // kg, as in High Bounce
export const rad = Math.PI / 180
const zAxis = new Vector3(0,0,1)
const v = () => new Vector3()

// Positive sweep abducts the near arm and adducts the far one. Apply the
// exact same movement to the visible athlete and the measuring skeleton.
export function moveArms(sides, pose) {
  for (const {shoulder} of sides) {
    if (pose.sweep) shoulder.rotateX(-pose.sweep * rad)
  }
}

export function bodySampler() {
  const rig = createAthlete({contactsOnly:true, arms:moveArms})
  const segments = []
  function add(joints, table) {
    for (const [a,b,fraction,f,radius] of table) {
      segments.push({a:joints[a], b:joints[b], m:mass*fraction, f, radius,
        axial:Math.sqrt(1/12 - (f-.5)**2), foot:a==='ankle'})
    }
  }
  add(rig.joints, trunkSegments)
  for (const side of rig.sides) add(side, limbSegments)

  // Four vectors per segment: its centroid and three columns of a
  // square root of its covariance. Their outer products give the exact
  // second moments of the tapered cylinder used in web/anatomy.js.
  const a=v(), axis=v(), x=v(), z=v(), c=v()
  const weights = segments.flatMap(({m})=>[m,m,m,m])
  const joint = node => v().setFromMatrixPosition(node.matrixWorld)
  const points = [
    ['head',rig.joints.head,0], ['hip',rig.joints.hip,.105], ['back',rig.joints.chest,.135],
    ...rig.sides.flatMap(side=>[['hand',side.hand,.02],['knee',side.knee,.065],
      ['foot',side.toe,.018],['arm',side.elbow,.05],['shoulder',side.shoulder,.07]])
  ]
  return pose => {
    rig.applyPose(pose,true)
    const center = v()
    const vectors = new Float64Array(12*segments.length)
    let i=0
    for (const seg of segments) {
      const basis=seg.a.matrixWorld
      a.setFromMatrixPosition(basis)
      axis.setFromMatrixPosition(seg.b.matrixWorld).sub(a)
      c.copy(a).addScaledVector(axis,seg.f)
      center.addScaledVector(c,seg.m/mass)
      // Preserve material directions, including roll around each bone.
      x.setFromMatrixColumn(basis,seg.foot?2:0)
      z.crossVectors(x,axis).normalize().multiplyScalar(seg.radius/2)
      x.crossVectors(axis,z).normalize().multiplyScalar(seg.radius/2)
      c.toArray(vectors,i)
      x.toArray(vectors,i+3)
      axis.multiplyScalar(seg.axial).toArray(vectors,i+6)
      z.toArray(vectors,i+9)
      i+=12
    }
    for (let j=0;j<i;j+=12) c.fromArray(vectors,j).sub(center).toArray(vectors,j)
    const midpoint = key => joint(rig.sides[0][key]).lerp(joint(rig.sides[1][key]),.5).sub(center)
    const ankle=midpoint('ankle'), toe=midpoint('toe')
    const heel = ankle.clone().add(new Vector3(-.043,-.063,0).applyQuaternion(
      rig.sides[0].ankle.getWorldQuaternion(new Quaternion())))
    const support=points.map(([part,node,r])=>({part,offset:joint(node).sub(center),r}))
    support.push({part:'foot',offset:heel,r:0})
    const hip=joint(rig.joints.hip).sub(center),shoulders=midpoint('shoulder')
    return {pose,center,vectors,weights,heel,toe,support,hip,shoulders}
  }
}

// Evaluate I and the momentum A of motion *relative* to the moving
// reference frame at mid-step, including segment rotation about each COM.
// This works for both steady holds (A=0) and simultaneous joint movements.
export function moments(start, end=start, dt=1) {
  const a=start.vectors, b=end.vectors, m=start.weights
  let xx=0,yy=0,zz=0,xy=0,xz=0,yz=0,rx=0,ry=0,rz=0
  for (let i=0,j=0; i<a.length; i+=3,j++) {
    const x=(a[i]+b[i])/2, y=(a[i+1]+b[i+1])/2, z=(a[i+2]+b[i+2])/2
    const mx=m[j]*x, my=m[j]*y, mz=m[j]*z
    xx+=mx*x; yy+=my*y; zz+=mz*z
    xy+=mx*y; xz+=mx*z; yz+=my*z
    const dx=b[i]-a[i], dy=b[i+1]-a[i+1], dz=b[i+2]-a[i+2]
    rx+=my*dz-mz*dy; ry+=mz*dx-mx*dz; rz+=mx*dy-my*dx
  }
  const I=new Matrix3().set(yy+zz,-xy,-xz, -xy,xx+zz,-yz, -xz,-yz,xx+yy)
  return {I, inverse:I.clone().invert(), A:new Vector3(rx/dt,ry/dt,rz/dt)}
}

// H is angular momentum about the COM in fixed world coordinates.
// q takes the body frame to the world. Solve H = q (I w + A).
export function bodyRate(q,H,{inverse,A}) {
  return H.clone().applyQuaternion(q.clone().conjugate()).sub(A).applyMatrix3(inverse)
}

function advance(q,w,dt) {
  const rate=w.length()
  if (!rate) return q.clone()
  const step=new Quaternion().setFromAxisAngle(w.clone().divideScalar(rate),rate*dt)
  return q.clone().multiply(step).normalize()
}

export function orient(q,H,shape,dt) {
  // Exponential midpoint prevents a fast wrap from stretching the axes.
  let w=bodyRate(q,H,shape)
  for(let i=0;i<3;i++){
    const mid=advance(q,w,dt/2)
    const next=bodyRate(mid,H,shape)
    if(next.distanceToSquared(w)<1e-20)break
    w=next
  }
  return advance(q,w,dt)
}

export function sagittal(deg) {
  return new Quaternion().setFromAxisAngle(zAxis,-deg*rad)
}
