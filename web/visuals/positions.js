import {MathUtils,Vector3,Matrix4,Quaternion} from 'three'

const {smoothstep:ease}=MathUtils
const v=(x,y,z)=>new Vector3(x,y,z)

// Spread net extension up the rib cage, strongest just below the
// shoulders. Keep the total pitch, including any opposing flexion as
// the gymnast folds. A forward bend or countercurve stays as authored.
export function archSpine(p){
  const {lumbar=0,middle=0,chest=0}=p
  const angle=lumbar+middle+chest
  if(angle>=0||p.upperChest!==undefined)return p
  const share=angle/(Math.min(0,lumbar)+Math.min(0,middle)+Math.min(0,chest))
  p.lumbar=lumbar-Math.min(0,lumbar)*share
  p.middle=middle-Math.min(0,middle)*share+angle*3/13
  p.chest=chest-Math.min(0,chest)*share+angle*4/13
  p.upperChest=angle*6/13
  return p
}

// Interpolated frames can have fresh objects for the same held shape.
// Compare every channel (including optional controls) before reusing a mesh.
export function samePose(a,b){
  if(a===b)return true
  if(!a||!b)return false
  for(const key in a)if(!(key in b)||a[key]!==b[key])return false
  for(const key in b)if(!(key in a))return false
  return true
}

// The arms and legs can still form a seat after the spring has let go.
// Use the same weight when blending an explicit reach into this pose.
export function seatAmount(p){
  return p.seatTouch??(ease(p.hip,45,90)*(1-ease(p.knee,16,46))*
    (1-ease(p.lumbar??0,1,16))*(1-ease(p.shoulder,-17,1)))
}

// A new key can cut a timed reach short. Return the grip and rib fit
// to the joint-driven values along with the underlying pose.
function foldChannel(value,weight,ordinary){
  return value==null?ordinary:weight==null?value:MathUtils.lerp(ordinary,value,weight)
}

// The simulation keeps the saved scoring poses. Only the visible rig
// finishes the reach to the calf and brings the chin toward the knees.
export function fittedPose(source){
  // The rig also accepts partial poses, including a neutral bind pose
  // for material work. Keep every interpolation weight finite there.
  const p={hip:0,knee:0,ankle:0,lean:0,shoulder:0,elbow:0,...source}
  const fit=1-(p.ragdoll??0)
  // A timed fold already coordinates flexion and the arm sweep.
  // Other poses still infer both from the joint angles.
  const tuck=foldChannel(p.tuckFit,p.foldWeight,ease(p.knee,76,144)*ease(p.hip,65,115))
  const pike=foldChannel(p.pikeFit,p.foldWeight,(1-ease(p.knee,20,72))*ease(p.lumbar??0,9,41)*ease(p.hip,46,97))
  const high=ease(p.shoulder,93,179)
  const sit=seatAmount(p)
  // When the arms start beside the body, the fingers have to go
  // around the outside of each shin. An overhead reach is already
  // in front of the shin and needs no extra swing.
  const low=1-ease(p.shoulder,40,60)
  const sweep=foldChannel(p.tuckFit==null?undefined:0,p.foldWeight,ease(p.knee,83,114)*(1-ease(p.knee,121,144))*low)
  const add=(key,d)=>{p[key]=(source[key]??0)+d*fit}
  if(tuck||pike){
    const closed=foldChannel(p.tuckFit,p.foldWeight,ease(tuck,.73,1))
    // Fitted across the eight paintings. As the knees close, roll the
    // pelvis under, round the lower back and bring the chin toward the
    // knees. Keep the upper arm relaxed so the wrists follow the shins.
    add('lean',-12.3*tuck-5.7*closed+3*pike)
    add('hip',16.6*tuck+2.45*closed+3.8*pike)
    add('knee',3.8*tuck+7.5*closed)
    add('lumbar',1.1*tuck+7.7*closed)
    add('middle',-2.9*tuck+3.2*closed)
    add('chest',-1.7*tuck-13.6*closed-2*pike)
    add('neck',11.2*tuck+10.2*closed-11.6*pike)
    add('shoulder',-9.5*tuck-9.5*closed+21*pike)
    add('spread',.4*tuck-.38*closed+4.8*sweep)
    add('shoulderTwist',-2.3*tuck+1.18*closed)
    add('elbow',-6.8*tuck+.7*closed+2.4*pike)
    add('elbowSide',-.36*tuck+4*pike)
    add('wrist',-10.3*tuck-7.9*pike)
    add('wristSide',-14.5*tuck-25*pike)
    add('wristTwist',26.8*pike)
  }
  // With arms overhead the palm normals face the chest's forward (+X)
  // direction. Rotate about each arm's long axis, in mirrored directions.
  if(high){
    add('spread',-.36*high)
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
  // Fit the elbow pull independently of the athlete's current facing.
  const straight=ease(p.elbow,24,146)*(1-ease(p.hip,4,55))*(1-ease(p.shoulder,20,70))
  const hold=p.twistPull===undefined?straight:ease(p.twistPull,0,.32)
  p.hold=hold*fit
  p.reach=high*fit
  p.sit=sit*fit
  p.grab=foldChannel(p.shinGrip,p.foldWeight,ease(tuck,.72-.21*low,1))*(1-hold)*fit
  p.gripArc=low*fit
  // Release the calf before the knee bends away from the straight-leg fit.
  const calf=foldChannel(p.calfGrip,p.foldWeight,ease(p.lumbar??0,24,42)*ease(source.hip??0,63,96)*ease(source.elbow??0,51,90))
  p.cradle=calf*(1-hold)*(1-sit)*(1-ease(p.knee,1,54))*fit
  return archSpine(p)
}

// Solve two arm triangles once in chest space. +Z is the athlete's
// right. Elbows stay on their own sides. Both fists finish near the
// same shoulder, independent of the camera or which way the feet land.
function wrapTarget(s){
  const right=s===1
  // The far clavicle protracts as the left arm reaches across the body.
  const shoulder=right?v(-.007,.142,.190):v(.041,.111,-.17)
  const upper=right?v(.096,-.288,-.023):v(.132,-.248,.12)
  const elbow=upper.clone().normalize().multiplyScalar(.30).add(shoulder)
  const target=right?v(.164,.10,.1564):v(.175,.103,.053)
  const lower=target.sub(elbow).normalize()
  const f=upper.normalize()
  const b=lower.clone().addScaledVector(f,-f.dot(lower)).normalize()
  const basis=(x,y,z)=>new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z))
  const y=f.negate()
  const arm=basis(b,y,v().crossVectors(b,y))
  const bend=new Quaternion().setFromAxisAngle(v(0,0,1),Math.acos(-y.dot(lower)))
  const fingers=right?v(.168,.986,-.002):v(.18,.984,.002)
  const up=fingers.normalize().negate()
  const outward=v(.98*s,0,.145)
  const x=v().crossVectors(up,outward).normalize()
  const hand=basis(x,up,v().crossVectors(x,up))
  const wrist=arm.clone().multiply(bend).invert().multiply(hand)
  return {arm,bend,wrist,origin:shoulder}
}
const targets=[wrapTarget(1),wrapTarget(-1)]
export function fitArms(sides,p){
  const {sit}=p
  // Curl the fingers at the waist before bringing the fists up to the
  // shoulder. Otherwise a half-closed hand also drives the elbow forward.
  const hold=p.twistPull===undefined?p.hold:p.twistPull**2
  if(p.reach){
    // Elevate the shoulder girdle as the arms approach the ears.
    // Each clavicle swings on its own arc, preserving its length.
    const angle=.063*p.reach,c=Math.cos(angle),a=Math.sin(angle)
    for(const {s,shoulder:{position:q}} of sides){
      const y=q.y*c+q.z*s*a
      q.z=q.z*c-q.y*s*a
      q.y=y
    }
  }
  if(p.grab){
    // In a closed tuck the shoulder blade travels around the rib cage.
    // Let the upper arm settle beside the thigh while the forearm stays
    // aimed at the same grip on the shin.
    for(const {shoulder,elbow,s} of sides){
      shoulder.position.x+=.020*p.grab
      shoulder.position.y-=.011*p.grab
      shoulder.rotation.z-=.043*p.grab
      shoulder.rotation.y-=.032*s*p.grab
      elbow.rotation.z+=.105*p.grab
    }
  }
  if(p.cradle)for(const side of sides)calfReach(side,p.cradle)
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

// The visible wrist travels with a fixed spot on the calf while the hand
// closes. Solve the arm in chest space so twisting and tumbling rotate
// this entire construction together. The bones retain their lengths.
function calfReach({shoulder,elbow,wrist,knee,s},grip){
  const chest=shoulder.parent
  chest.updateWorldMatrix(true,false)
  knee.updateWorldMatrix(true,false)
  const shin=new Matrix4().copy(chest.matrixWorld).invert().multiply(knee.matrixWorld)
  shoulder.updateMatrix()
  elbow.updateMatrix()
  wrist.updateMatrix()
  const upper=shoulder.matrix.clone().multiply(elbow.matrix)
  const palm=upper.clone().multiply(wrist.matrix)
  if(!wrist.userData.calf){
    wrist.userData.calf=shin.invert().multiply(palm)
    return
  }
  const target=wrist.userData.calf.clone()
  // Sweep outside the shin first, then lift into the underside of the
  // calf. The wrist interpolation below supplies the remaining factor
  // of grip in the arc, so its offset is zero at both ends.
  const arc=4*(1-grip)
  target.elements[12]-=.052*arc*grip
  target.elements[14]+=s*.056*arc*(1-.82*ease(grip,.54,.98))
  target.premultiply(shin)
  const point=m=>new Vector3().setFromMatrixPosition(m)
  const turn=m=>new Quaternion().setFromRotationMatrix(m)
  const axis=(a,b)=>new Quaternion().setFromUnitVectors(a,b)
  const start=shoulder.position,mid=point(upper),end=point(palm)
  const wristAim=end.clone().lerp(point(target),grip)
  const direction=wristAim.sub(start)
  if(direction.lengthSq()<1e-12)return
  const a=elbow.position.length(),b=wrist.position.length()
  const distance=MathUtils.clamp(direction.length(),Math.abs(a-b)+.001,a+b-.001)
  direction.normalize()
  const rise=(a*a-b*b+distance*distance)/(2*distance)
  const away=Math.sqrt(Math.max(0,a*a-rise*rise))
  const initial=mid.clone().sub(start).normalize()
  // Project the authored elbow onto the circle of possible elbow
  // positions, preserving the original bend plane and twist.
  const normal=initial.clone().addScaledVector(direction,-initial.dot(direction))
  if(normal.lengthSq()<1e-12)return
  normal.normalize()
  const position=direction.clone().multiplyScalar(rise).addScaledVector(normal,away)
  const low=direction.clone().multiplyScalar(distance).sub(position).normalize()
  const newArm=axis(initial,position.normalize()).multiply(shoulder.quaternion)
  const newForearm=axis(end.sub(mid).normalize(),low).multiply(turn(upper))
  const newHand=turn(palm).slerp(turn(target),grip)
  shoulder.quaternion.copy(newArm)
  elbow.quaternion.copy(newArm.invert().multiply(newForearm))
  wrist.quaternion.copy(newForearm.invert().multiply(newHand))
}

const radians=Math.PI/180
const forward=[1,-1].map(s=>new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(v(0,0,-s),v(-1,0,0),v(0,s,0))))
const zAxis=v(0,0,1),xAxis=v(1,0,0),yAxis=v(0,1,0)
function seatArms(sides,p){
  const tilt=(p.lean+p.lumbar+p.middle+p.chest+(p.upperChest??0))*radians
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

// Fit identical movement to a fresh mesh or a rig restored from the bake.
export function fitMotion(rig,state,feet){
  const neckHeight=rig.joints.neck.position.y
  const pose=rig.applyPose
  rig.applyPose=(p,transformsOnly=false,stride=null)=>{
    // The run and the landing solve each leg independently. A deeply
    // bent supporting knee must never trigger the airborne tuck fit.
    const next=stride?{...p,hold:0,grab:0,cradle:0,reach:0,sit:0}:fittedPose(p)
    Object.assign(state,next)
    state.planted=stride?.hipY!==undefined
    // Flexion brings the base of the skull closer to the shoulders as
    // the neck curves. A single rigid pivot leaves a gap under the jaw.
    rig.joints.neck.position.y=neckHeight-.025*next.grab
    // A loose running fist uses the fitted fingers, leaving both arms free.
    if(stride?.grip)state.hold=stride.grip
    pose(next,transformsOnly,0,stride)
    if(!transformsOnly&&feet)for(const update of feet)update()
    return next
  }
  if(!feet)rig.plantHands=(heightAt,weight)=>state.plantHands(heightAt,weight)
}
