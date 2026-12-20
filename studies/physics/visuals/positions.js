import {MathUtils,Vector3,Matrix4,Quaternion} from 'three'

const {smoothstep:ease}=MathUtils
const v=(x,y,z)=>new Vector3(x,y,z)

// The simulation keeps the saved scoring poses. Only the visible rig
// finishes the reach to the calf and brings the chin toward the knees.
export function fittedPose(source,wrap=0){
  const p={...source}
  const tuck=ease(p.knee,76,144)*ease(p.hip,65,115)
  const pike=(1-ease(p.knee,20,72))*ease(p.lumbar??0,9,41)*ease(p.hip,46,97)
  const high=ease(p.shoulder,93,179)
  const sit=p.seatTouch??(ease(p.hip,45,90)*(1-ease(p.knee,16,46))*
    (1-ease(p.lumbar??0,1,16))*(1-ease(p.shoulder,-17,1)))
  const add=(key,d)=>{p[key]=(source[key]??0)+d}
  if(tuck||pike){
    add('lean',3*pike)
    add('hip',5.3*tuck+3.8*pike)
    add('lumbar',2*tuck)
    add('chest',-2*pike)
    add('neck',10.3*tuck-10.8*pike)
    add('shoulder',21*pike)
    add('elbow',-.6*tuck+2.4*pike)
    add('elbowSide',-4.3*tuck+4*pike)
    add('wrist',-10.3*tuck-7.9*pike)
    add('wristSide',-14.5*tuck-25*pike)
    add('wristTwist',26.8*pike)
  }
  // With arms overhead the palm normals face the chest's forward (+X)
  // direction. Rotate about each arm's long axis, in mirrored directions.
  if(high){
    add('shoulderTwist',-16*high)
    add('elbowTwist',-62*high)
    add('wristTwist',-12*high)
  }
  if(sit){
    add('lean',-23*sit)
    add('lumbar',16*sit)
    add('middle',6*sit)
    add('chest',2*sit)
    add('neck',-5*sit)
    add('hip',((p.bedSlope??0)-4.7)*sit)
    add('knee',-3.2*sit)
  }
  // Straight twisting uses a smooth elbow pull. Puck carries an explicit
  // entry/exit weight. Neither depends on the athlete's current facing.
  const straight=ease(p.elbow,24,146)*(1-ease(p.hip,4,55))*(1-ease(p.shoulder,20,70))
  p.hold=Math.max(straight,wrap)
  p.reach=high
  p.sit=sit
  p.grab=ease(tuck,.72,1)*(1-p.hold)
  p.cradle=ease(pike,.62,1)*(1-p.hold)*(1-sit)
  return p
}

// Solve two arm triangles once in chest space. +Z is the athlete's
// right. Elbows stay on their own sides. Both fists finish near the
// same shoulder, independent of the camera or which way the feet land.
function wrapTarget(s){
  const right=s===1
  // The far clavicle protracts as the left arm reaches across the body.
  const shoulder=right?v(0,.16,.188):v(.053,.136,-.166)
  const upper=right?v(.083,-.29,-.017):v(.128,-.245,.121)
  const elbow=upper.clone().normalize().multiplyScalar(.30).add(shoulder)
  const target=right?v(.171,.12,.18):v(.191,.12,.078)
  const lower=target.sub(elbow).normalize()
  const f=upper.normalize()
  const b=lower.clone().addScaledVector(f,-f.dot(lower)).normalize()
  const basis=(x,y,z)=>new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z))
  const y=f.negate()
  const arm=basis(b,y,v().crossVectors(b,y))
  const bend=new Quaternion().setFromAxisAngle(v(0,0,1),Math.acos(-y.dot(lower)))
  const fingers=right?v(-.06,.98,-.025):v(-.10,.98,.11)
  const up=fingers.normalize().negate()
  const outward=v(.87*s,0,.5)
  const x=v().crossVectors(up,outward).normalize()
  const hand=basis(x,up,v().crossVectors(x,up))
  const wrist=arm.clone().multiply(bend).invert().multiply(hand)
  return {arm,bend,wrist,origin:shoulder}
}
const targets=[wrapTarget(1),wrapTarget(-1)]
export function fitArms(sides,p){
  const {hold,sit}=p
  if(sit)seatArms(sides,p)
  if(!hold)return
  sides.forEach(({shoulder,elbow,wrist},i)=>{
    const {arm,bend,wrist:hand,origin}=targets[i]
    shoulder.position.lerp(origin,hold)
    shoulder.quaternion.slerp(arm,hold)
    elbow.quaternion.slerp(bend,hold)
    wrist.quaternion.slerp(hand,hold)
  })
}

const radians=Math.PI/180
const forward=[1,-1].map(s=>new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(v(0,0,-s),v(-1,0,0),v(0,s,0))))
const zAxis=v(0,0,1),xAxis=v(1,0,0),yAxis=v(0,1,0)
function seatArms(sides,p){
  const tilt=(p.lean+p.lumbar+p.middle+p.chest)*radians
  const load=ease(p.elbow,12,28)
  const q=new Quaternion()
  sides.forEach(({shoulder,elbow,wrist,s},i)=>{
    // Depress the shoulder and turn the forearm so the heel of each
    // hand supports the seat, fingers in +X and thumb facing the hips.
    const reach=new Quaternion().setFromAxisAngle(zAxis,tilt-(9+8*load)*radians)
      .multiply(q.setFromAxisAngle(xAxis,-s*.052))
    const bend=new Quaternion().setFromAxisAngle(zAxis,(15+14*load)*radians)
      .multiply(q.setFromAxisAngle(yAxis,s*1.41))
    const palm=new Quaternion().setFromAxisAngle(zAxis,-tilt)
      .multiply(reach).multiply(bend).invert().multiply(forward[i])
    shoulder.position.y-=.052*p.sit
    shoulder.quaternion.slerp(reach,p.sit)
    elbow.quaternion.slerp(bend,p.sit)
    wrist.quaternion.slerp(palm,p.sit)
  })
}
