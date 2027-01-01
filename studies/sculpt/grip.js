import {MathUtils,Matrix4,Quaternion,Vector3} from 'three'
import {stillPose} from '../../web/visuals/stills.js'

const {smoothstep:s}=MathUtils

// Recover an orthogonal frame for the palm from the surface itself. The
// knuckles span X, the palm points down -Y. Using the wrist orientation for
// both poses would compress the hand as it turns onto the front of the shin.
function palm(indices,b,p){
  const root=new Vector3(),knuckle=new Vector3(),inside=new Vector3(),outside=new Vector3()
  const counts=[0,0,0,0]
  const v=new Vector3()
  for(const i of indices){
    const y=b.getY(i),x=b.getX(i)
    v.fromBufferAttribute(p,i)
    if(Math.abs(y+.017)<.010){root.add(v);counts[0]++}
    if(y>-.14&&y<-.108&&x<.032){
      knuckle.add(v)
      counts[1]++
      if(x<-.018){inside.add(v);counts[2]++}
      if(x>.015){outside.add(v);counts[3]++}
    }
  }
  if(counts.some(n=>!n))throw Error('Missing palm landmarks')
  root.divideScalar(counts[0])
  const y=root.clone().sub(knuckle.divideScalar(counts[1])).normalize()
  const x=outside.divideScalar(counts[3]).sub(inside.divideScalar(counts[2]))
  const z=new Vector3().crossVectors(x,y).normalize()
  x.crossVectors(y,z)
  return new Matrix4().makeBasis(x,y,z).setPosition(root)
}

// Keep the radius aligned with the elbow and carry the wrist twist
// separately from the closing fingers. A forearm parented to the
// rotating palm develops an S bend on the last part of the approach.
function forearm(side,root){
  const along=new Vector3(0,-1,0).transformDirection(side.elbow.matrixWorld)
  const aim=new Vector3().setFromMatrixPosition(side.elbow.matrixWorld)
    .sub(root).negate().normalize()
  const turn=new Quaternion().setFromUnitVectors(along,aim)
  return new Matrix4().makeRotationFromQuaternion(turn)
    .multiply(side.elbow.matrixWorld).setPosition(root)
}

function capture(side,indices,b,p,target){
  const frame=palm(indices,b,p)
  const link=target?side.knee:side.wrist
  const mount=link.matrixWorld.clone().invert().multiply(frame)
  const root=new Vector3().setFromMatrixPosition(frame)
  const radius=root.distanceTo(new Vector3().setFromMatrixPosition(side.elbow.matrixWorld))
  const coords=new Float32Array(3*indices.length)
  const shaft=coords.slice()
  const inverse=frame.invert(),local=forearm(side,root).invert(),point=new Vector3()
  indices.forEach((i,k)=>{
    point.fromBufferAttribute(p,i).applyMatrix4(inverse).toArray(coords,3*k)
    point.fromBufferAttribute(p,i).applyMatrix4(local).toArray(shaft,3*k)
  })
  return {mount,radius,coords,shaft}
}

export function handPath(rig){
  const g=rig.root.children.find(m=>m.geometry?.getAttribute('bindPoint')).geometry
  const {position:p,bindPoint:b}=g.attributes
  const hands=rig.sides.map(side=>{
    const indices=[]
    for(let i=0;i<b.count;i++){
      if(b.getW(i)>.75&&b.getY(i)<.25&&Math.sign(b.getZ(i))===side.s)indices.push(i)
    }
    return {side,indices}
  })
  for(const key of ['straight','tuck']){
    rig.applyPose(stillPose(key))
    for(const h of hands)h[key]=capture(h.side,h.indices,b,p,key==='tuck')
  }

  const a=new Matrix4(),c=new Matrix4(),frame=new Matrix4()
  const q=new Quaternion(),to=new Quaternion(),point=new Vector3(),end=new Vector3(),start=new Vector3()
  const axis=new Vector3(),center=new Vector3(),arm=new Vector3()
  return (pose,fit)=>{
    const fold=s(pose.knee,74,109)*s(pose.hip,57,95)*(1-s(pose.shoulder,75,110))
    if(!fold||fit.cradle||fit.sit)return
    const sweep=s(pose.shoulder,42,55)
    const close=s(pose.knee,97-12*sweep,144)*s(pose.hip,50,93)*s(pose.elbow,4,63-17*sweep)
    for(const {side,indices,straight,tuck} of hands){
      a.multiplyMatrices(side.wrist.matrixWorld,straight.mount)
      c.multiplyMatrices(side.knee.matrixWorld,tuck.mount)
      start.setFromMatrixPosition(a)
      end.setFromMatrixPosition(c)
      center.setFromMatrixPosition(side.elbow.matrixWorld)
      axis.setFromMatrixColumn(side.knee.matrixWorld,0)
      // When the arm starts beside the body, the knee passes the hand
      // on the inside. Do not curl across it until the wrist catches up.
      const behind=arm.subVectors(end,start).dot(axis)
      const excess=Math.max(center.distanceTo(end)-tuck.radius,behind,0)
      const reach=MathUtils.clamp((1-sweep)*excess/.155,0,1)
      const grip=close*(1-reach)**2
      const bow=4*grip*(1-grip)
      q.setFromRotationMatrix(a).slerp(to.setFromRotationMatrix(c),grip)
      const radius=MathUtils.lerp(straight.radius,tuck.radius,grip)
      // Limit the distance pulled toward a still-distant calf. A hard
      // falloff here made the hand accelerate twice during takeoff.
      // Within the grip itself the full correction is available.
      const drift=Math.max(0,start.distanceTo(end)-.052)
      start.lerp(end,grip/Math.hypot(1,drift/.078))
      // Route around the outside of the advancing shin. Release traverses
      // a different path because the wrist and knee angles differ there.
      start.addScaledVector(axis,.024*bow)
      start.z+=(.030-.021*sweep)*bow*side.s
      // Transport the palm around the elbow. A linear path to the shin
      // stretches the forearm on release, especially in the low sweep.
      start.sub(center).setLength(radius).add(center)
      frame.makeRotationFromQuaternion(q).setPosition(start)
      const shaft=forearm(side,start)
      const roll=.0054*s(excess,.001,.012)*(1-s(excess,.02,.055))
      for(let j=0;j<indices.length;j++){
        const i=indices[j],h=b.getY(i)
        const w=fold*(1-s(h,.154,.25))
        point.fromArray(straight.coords,j*3).lerp(end.fromArray(tuck.coords,j*3),grip).applyMatrix4(frame)
          .addScaledVector(axis,roll*s(-h,.143,.211))
        if(h>-.063){
          arm.fromArray(straight.shaft,j*3).lerp(end.fromArray(tuck.shaft,j*3),grip).applyMatrix4(shaft)
          point.lerp(arm,s(h,-.063,.029))
        }
        start.fromBufferAttribute(p,i).lerp(point,w).toArray(p.array,3*i)
      }
    }
  }
}
