import {MathUtils,Quaternion,Vector3} from 'three'
import {shoulderSample,shoulderShader,sculptPoint} from './shoulder.js'
import {pointAmount} from './instep.js'
import {bindGrip} from './grip.js'

// The new joint sits at 450 mm in the standing bind pose. Split only
// the original rib weight, so even a four-influence armpit keeps every
// seam, grip and shoulder correction. Metal uses the same interval.
const low=.385,high=.515
export const upperWeight=y=>MathUtils.smoothstep(y,low,high)

// Each transform occupies two vec4s, real then dual (xyzw). The signed
// controls already select the arc, including shoulders passing overhead.
export const skinPalette=shoulderShader+`
attribute vec4 castIndex,castWeight;
uniform vec4 castBones[96];
void poseSurface(inout vec3 p,inout vec3 n){
  sculptFit(p,n);
  vec4 r=vec4(0.0),d=vec4(0.0);
  for(int i=0;i<4;i++){
    int j=2*int(castIndex[i]);
    float w=castWeight[i];
    if(j==6){
      float upper=w*smoothstep(${low},${high},position.y);
      r+=upper*castBones[94];
      d+=upper*castBones[95];
      w-=upper;
    }
    r+=w*castBones[j];
    d+=w*castBones[j+1];
  }
  float k=2.0/max(dot(r,r),1e-12);
  vec3 u=cross(r.xyz,p)+d.xyz;
  p+=k*(r.w*u+cross(r.xyz,u)-d.w*r.xyz);
  vec3 v=cross(r.xyz,n);
  n=normalize(n+k*(r.w*v+cross(r.xyz,v)));
}
`

export function createPalette({joints:{hip,lumbar,middle,chest,upperChest,neck},sides,female}){
  const chain=[],xAxis=new Vector3(1,0,0),zAxis=new Vector3(0,0,1)
  // Bind in pelvis space without posing the live rig. Only the clavicle
  // and neck offsets vary with the display pose.
  function bind(joint,parent,angle=0,offset=joint.position){
    const p=offset.clone(),q=new Quaternion().setFromAxisAngle(xAxis,angle*Math.PI/180)
    if(parent){
      p.applyQuaternion(parent.q).add(parent.p)
      q.premultiply(parent.q)
    }
    const inverse=q.clone().conjugate()
    const bone={joint,parent,p,q,inverse,origin:p.clone().negate().applyQuaternion(inverse)}
    chain.push(bone)
    return bone
  }
  const base=bind(lumbar.parent,null,0,new Vector3())
  const torso=bind(chest,bind(middle,bind(lumbar,base)))
  // The optional upper spine carries both clavicles and the neck.
  // Their fitting coordinates still start at the base of the ribs.
  const upper=upperChest&&bind(upperChest,torso)
  const collar=upper?bind(neck.parent,upper):torso
  bind(neck,collar,0,new Vector3(0,.22,0))
  const legs=sides.map(({s,shoulder,elbow,wrist,thigh,knee,ankle})=>{
    const arm=bind(shoulder,collar,-36*s,new Vector3(0,.16,.188*s))
    const forearm=bind(elbow,arm),hand=bind(wrist,forearm)
    forearm.matchParent=hand.matchParent=true
    const upper=bind(thigh,base,-7*s),lower=bind(knee,upper)
    return {hand,s,upper,lower,foot:bind(ankle,lower)}
  })
  const grips=legs.map(({hand,s})=>bindGrip(bind,hand,s,female))
  // Preserve the baked indices of all 47 surface bones. The extra
  // transform is blended by bind height, independent of pose or camera.
  const bones=upper?chain.filter(b=>b!==upper&&b!==collar):chain.slice()
  const size=8*bones.length
  bones.push(upper||torso)
  const toePoint={value:0}
  const capWeights={value:new Float32Array(8)}
  const data=new Float32Array(8*bones.length)
  const pelvis=new Quaternion(),pivot=new Vector3(),t=new Vector3()
  const real=new Quaternion(),dual=new Quaternion()

  // The two solveLeg corrections are independent in pelvis space. The
  // sock follows the ankle's displacement but keeps its own orientation.
  function roll({upper,lower,foot},[a,b]){
    upper.p.applyMatrix4(a)
    upper.q.premultiply(real.setFromRotationMatrix(a))
    lower.p.applyMatrix4(b)
    lower.q.premultiply(real.setFromRotationMatrix(b))
    foot.p.applyMatrix4(b)
  }
  function update(right,left,pose,state){
    toePoint.value=Math.max(state?.forefootPoint??0,pointAmount(pose,state))
    shoulderSample(sides[0],capWeights.value,0)
    shoulderSample(sides[1],capWeights.value,4)
    grips[0](pose)
    grips[1](pose)
    pelvis.multiplyQuaternions(hip.quaternion,base.joint.quaternion)
    pivot.copy(base.joint.position).applyQuaternion(hip.quaternion).add(hip.position)
    for(let i=1;i<chain.length;i++){
      const {parent,joint,p,q,matchParent}=chain[i]
      p.copy(joint.position).applyQuaternion(parent.q).add(parent.p)
      q.multiplyQuaternions(parent.q,joint.quaternion)
      if(chain[i].cup)q.multiply(chain[i].cup)
      // The reach fit can recover a forearm or hand from a matrix.
      if(matchParent&&joint.quaternion.w<0)q.set(-q.x,-q.y,-q.z,-q.w)
    }
    // The airborne instep fit moves the toe pad about 11 mm forward.
    // During a loaded roll, turn it back onto the measuring sock's
    // contact arc (3 degrees at 217 mm) without moving the shin.
    if(state?.forefootPoint){
      real.setFromAxisAngle(zAxis,-3*Math.PI/180*state.forefootPoint)
      for(const {foot} of legs)foot.q.multiply(real)
    }
    if(right)roll(legs[0],right)
    if(left)roll(legs[1],left)
    for(let i=0;i<bones.length;i++){
      const {p,q,inverse,origin}=bones[i]
      real.multiplyQuaternions(pelvis,q).multiply(inverse).toArray(data,8*i)
      t.copy(origin).applyQuaternion(q).add(p).applyQuaternion(pelvis).add(pivot)
      dual.set(.5*t.x,.5*t.y,.5*t.z,0).multiply(real).toArray(data,8*i+4)
    }
  }

  // Sparse CPU samples use the same floats and normalized attributes as
  // the draw, without deforming or reading back a second vertex buffer.
  function point(geometry,index,out){
    const {position,castIndex,castWeight}=geometry.attributes
    let a=0,b=0,c=0,s=0,e=0,f=0,h=0,g=0
    function mix(j,w){
      a+=w*data[j];b+=w*data[j+1];c+=w*data[j+2];s+=w*data[j+3]
      e+=w*data[j+4];f+=w*data[j+5];h+=w*data[j+6];g+=w*data[j+7]
    }
    for(let i=0;i<4;i++){
      const j=8*castIndex.getComponent(index,i)
      let w=castWeight.getComponent(index,i)
      if(upper&&j===3*8){
        const weight=w*upperWeight(position.getY(index))
        mix(size,weight)
        w-=weight
      }
      mix(j,w)
    }
    out.fromBufferAttribute(position,index)
    sculptPoint(geometry,index,capWeights.value,out,toePoint.value)
    const {x,y,z}=out
    const k=2/Math.max(a*a+b*b+c*c+s*s,1e-12)
    const u=b*z-c*y+e,v=c*x-a*z+f,w=a*y-b*x+h
    return out.set(x+k*(s*u+b*w-c*v-g*a),y+k*(s*v+c*u-a*w-g*b),z+k*(s*w+a*v-b*u-g*c))
  }
  update()
  return {uniform:{value:data},capWeights,toePoint,update,point}
}
