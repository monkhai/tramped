import {Matrix4,Vector4} from 'three'

// Travel is measured in display seconds, so slow replay shortens the
// streak. Only the velocity estimate has history, never the picture.
export const shutterTime=1/360
const interval=1/60
const travelLimit=6/1080

export function shutter(rig){
  const {hip,chest,neck,head}=rig.joints
  const joints=[hip,chest,neck,head]
  for(const side of rig.sides){
    joints.push(side.shoulder,side.elbow,side.wrist,side.hand,
      side.thigh,side.knee,side.ankle,side.toe)
  }
  const landmarks=joints.map(()=>new Vector4())
  const earlier=new Float64Array(joints.length*2)
  const bounds=new Vector4(),clip=new Vector4(),cameraStep=new Vector4()
  const olderEye=new Matrix4(),priorEye=new Matrix4(),shift=new Matrix4()
  const older=new Matrix4(),prior=new Matrix4(),projection=new Matrix4()
  let last,w,h,previousDt
  function reset(){
    last=null
    previousDt=0
    bounds.set(1,1,0,0)
    for(const p of landmarks)p.z=p.w=0
    cameraStep.set(0,0,0,0)
  }
  function sample(frame,camera,width,height){
    const dt=last&&frame?(frame.time-last.time)/frame.speed:NaN
    const sameShot=dt>=0&&dt<=.05&&frame.speed>0&&frame.speed===last.speed&&
      frame.source===last.source&&frame.view===last.view&&frame.zoom===last.zoom&&
      width===w&&height===h
    if(sameShot&&dt===0)return
    const continuous=sameShot&&dt>=.0001
    // Look back one 60 Hz interval or two 120 Hz intervals. Interpolate
    // projected positions for uneven spacing. A slow frame uses just its
    // own secant and cannot extend the next exposure into a stale pose.
    const blend=continuous&&dt<interval&&previousDt>0&&previousDt<=.02?
      Math.min(1,(interval-dt)/previousDt):0
    const factor=continuous?shutterTime/(dt+blend*previousDt):0
    w=width;h=height
    const halfW=w*.5,halfH=h*.5
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    // Each eye takes a point in the current camera's frame into an
    // earlier clip space. The sensor already stores reciprocal depth,
    // so it can separate a moving runway from the seats behind it.
    // Interpolate the projections only after the perspective divide.
    const moving=continuous&&(!projection.equals(prior)||(blend&&!projection.equals(older)))
    if(moving){
      priorEye.multiplyMatrices(prior,camera.matrixWorld)
      if(blend)olderEye.multiplyMatrices(older,camera.matrixWorld)
      // The resolve starts with a centred ray (x / fx, y / fy, -1).
      // Undo any lens shift before projecting it into previous frames.
      const p=camera.projectionMatrix.elements
      if(p[8]||p[9]){
        shift.makeShear(0,0,0,0,-p[8]/p[0],-p[9]/p[5])
        priorEye.multiply(shift)
        if(blend)olderEye.multiply(shift)
      }
      cameraStep.set(factor,blend,1/p[0],1/p[5])
    }else cameraStep.set(0,0,0,0)
    let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity,near=Infinity
    // Protect a stationary silhouette when the camera matches the runner.
    let motion=moving?1:0
    for(let i=0;i<joints.length;i++){
      const p=landmarks[i],m=joints[i].matrixWorld.elements
      clip.set(m[12],m[13],m[14],1).applyMatrix4(projection)
      const x=(1+clip.x/clip.w)*halfW,y=(1+clip.y/clip.w)*halfH
      const dx=x-p.x+blend*(p.x-earlier[2*i])
      const dy=y-p.y+blend*(p.y-earlier[2*i+1])
      earlier[2*i]=p.x
      earlier[2*i+1]=p.y
      p.set(x,y,dx*factor,dy*factor)
      left=Math.min(left,x);right=Math.max(right,x)
      bottom=Math.min(bottom,y);top=Math.max(top,y)
      near=Math.min(near,clip.w)
      motion=Math.max(motion,p.z*p.z+p.w*p.w)
    }
    // Include the head, fingers and toes beyond the joint centres, plus
    // half the maximum travel and a bilinear footprint. This box only
    // limits shader work. Actual silhouette coverage comes from MSAA.
    if(motion>.15*.15&&near>0){
      const pad=.25*halfH*camera.projectionMatrix.elements[5]/near+halfH*travelLimit+1
      bounds.set(left-pad,bottom-pad,right+pad,top+pad)
    }else bounds.set(1,1,0,0)
    previousDt=continuous?dt:0
    older.copy(prior)
    prior.copy(projection)
    last=frame
  }
  reset()
  const uniforms={
    landmarks:{value:landmarks},athleteBounds:{value:bounds},
    priorEye:{value:priorEye},olderEye:{value:olderEye},cameraStep:{value:cameraStep}
  }
  return {uniforms,reset,sample}
}

const motion=/* glsl */`
  uniform mat4 priorEye,olderEye;
  uniform vec4 cameraStep;
  varying vec2 at;
  varying vec3 priorRay,olderRay;
`

// Each vertex represents a ray through one corner of the resolve
// triangle. Translation is added per fragment using its depth.
export const project=/* glsl */`
  ${motion}
  void main(){
    at=uv;
    vec4 ray=vec4(position.xy*cameraStep.zw,-1.,0.);
    priorRay=(priorEye*ray).xyw;
    olderRay=(olderEye*ray).xyw;
    gl_Position=vec4(position.xy,0.,1.);
  }
`

// Each chain has four points in pixel coordinates, with shutter travel
// in zw. Interpolate along the nearest segment. A camera tracking the
// hip can still see a fast-moving foot or the hands opening from tuck.
export const travel=/* glsl */`
  const float travelLimit=${travelLimit};
  ${motion}
  uniform vec4 landmarks[20],athleteBounds;
  vec2 athleteVelocity(vec2 p){
    float best=1.e9;
    vec2 movement=vec2(0.);
    for(int chain=0;chain<5;chain++){
      for(int j=0;j<3;j++){
        int i=4*chain+j;
        vec4 a=landmarks[i],segment=landmarks[i+1]-a;
        float u=clamp(dot(p-a.xy,segment.xy)/max(dot(segment.xy,segment.xy),.01),0.,1.);
        vec4 nearest=a+u*segment;
        vec2 delta=p-nearest.xy;
        float d=dot(delta,delta);
        movement=mix(movement,nearest.zw,bvec2(d<best));
        best=min(best,d);
      }
    }
    return movement;
  }
  vec2 panVelocity(vec2 uv,float invZ,vec2 halfSize){
    if(cameraStep.x==0.)return vec2(0.);
    vec3 a=priorRay+priorEye[3].xyw*invZ;
    vec2 previous=a.xy/a.z;
    if(cameraStep.y>0.){
      vec3 b=olderRay+olderEye[3].xyw*invZ;
      previous=mix(previous,b.xy/b.z,cameraStep.y);
    }
    return (uv*2.-1.-previous)*halfSize*cameraStep.x;
  }
`
