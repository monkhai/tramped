import {shoulderShader} from '../../../web/cast/shoulder.js'

export const v2Varyings = `
varying vec4 vSkinDrive;
varying vec2 vSkinGeom;
varying vec3 vCapAO;
varying vec3 vBentNormal;
`

export function v2VertexDeformPars({
  useContactFolding=false, useSkinSliding=false, useMuscles=true, usePsd=true,
}={}) {
  return shoulderShader + `
#define V2_CONTACT ${useContactFolding ? 1 : 0}
#define V2_SLIDE ${useSkinSliding ? 1 : 0}
#define V2_MUSCLE ${useMuscles ? 1 : 0}
#define V2_PSD ${usePsd ? 1 : 0}
attribute vec4 castIndex, castWeight;
attribute vec2 aSkinGeom;
attribute vec4 aCapNeighbors, aAnatMask;
uniform vec4 uBonesV2[126];
uniform vec4 uAnatCapsules[48];
uniform vec4 uMuscleAct[7];
uniform vec4 uTissueShift[24];
uniform float uMuscleGain, uAnatFemale;

float v2Act(int i) { return uMuscleAct[i / 4][i % 4]; }
float v2Sq(float x) { return x*x; }
float v2InverseStep(float hi, float lo, float x) { return 1.0-smoothstep(lo,hi,x); }
float v2Band(float x, float a, float b, float c, float d) {
  return smoothstep(a,b,x)*v2InverseStep(d,c,x);
}
vec3 v2Unit(vec3 v) { return v*inversesqrt(max(dot(v,v),1e-14)); }
vec3 v2Rotate(vec4 q, vec3 v) {
  vec3 u=cross(q.xyz,v);
  return v+2.0*(q.w*u+cross(q.xyz,u));
}
vec3 v2Point(vec4 q, vec4 d, vec3 p) {
  vec3 u=cross(q.xyz,p)+d.xyz;
  return p+2.0*(q.w*u+cross(q.xyz,u)-d.w*q.xyz);
}
vec3 v2BonePoint(int bone, vec3 p) { return v2Point(uBonesV2[2*bone],uBonesV2[2*bone+1],p); }
vec3 v2BoneVector(int bone, vec3 v) { return v2Rotate(uBonesV2[2*bone],v); }

void v2Blend(out vec4 r, out vec4 d) {
  int strongest=0;
  for (int i=1;i<4;i++) if (castWeight[i]>castWeight[strongest]) strongest=i;
  int ref=2*int(castIndex[strongest]);
  vec4 reference=uBonesV2[ref];
  r=vec4(0.0);
  d=vec4(0.0);
  for (int i=0;i<4;i++) {
    int j=2*int(castIndex[i]);
    vec4 q=uBonesV2[j];
    float weight=castWeight[i]*(dot(q,reference)<0.0 ? -1.0 : 1.0);
    r+=weight*q;
    d+=weight*uBonesV2[j+1];
  }
  float norm2=dot(r,r);
  if (norm2<1e-10) {
    r=reference;
    d=uBonesV2[ref+1];
  } else {
    float scale=inversesqrt(norm2);
    r*=scale;
    d*=scale;
  }
}

int v2TissueBone(int region) {
  if (region==0 || region==19 || region==20) return 0;
  if (region==1) return 1;
  if (region==2 || region==23) return 3;
  if (region==3 || region==4) return 4;
  if (region==5 || region==7) return 5;
  if (region==6 || region==8) return 11;
  if (region==9) return 6;
  if (region==10) return 12;
  if (region==11 || region==13 || region==21) return 8;
  if (region==12 || region==14 || region==22) return 14;
  if (region==15) return 9;
  if (region==16) return 15;
  return region==17 ? 10 : 16;
}

struct V2Joint {
  vec3 pivot;
  vec3 along;
  vec3 distal;
  vec3 normal;
  float flex;
};

V2Joint v2Hinge(int a, int b, vec3 pivot, vec3 shaftA, vec3 shaftB, vec3 forward, float signFlex) {
  V2Joint j;
  j.pivot=v2BonePoint(b,pivot);
  j.along=v2BoneVector(a,shaftA);
  j.distal=v2BoneVector(b,shaftB);
  j.normal=v2BoneVector(a,forward)*signFlex;
  j.flex=acos(clamp(dot(j.along,j.distal),-1.0,1.0));
  return j;
}

#if V2_PSD
void v2CorrectHinge(inout vec3 p,inout vec3 n,V2Joint joint,vec3 restOffset,
    float axial,float sideWeight,float width,float capacity,inout vec4 drive,inout float kappa) {
  float flex=smoothstep(.27,2.48,joint.flex);
  float envelope=exp(-v2Sq(axial/width))*sideWeight;
  vec3 rel=p-joint.pivot;
  vec3 axis=axial>0.0 ? joint.distal : joint.along;
  vec3 radial=rel-axis*dot(rel,axis);
  vec3 dir=v2Unit(radial);
  float end=dot(dir,joint.normal);
  float exterior=smoothstep(-.08,.75,end);
  // Bind-radius correction and a narrow inner crease use disjoint pads.
  float excess=max(0.0,length(radial)-length(restOffset)-.0015);
  float reduce=min(capacity,.66*excess)*flex*envelope*exterior;
  float creaseWeight=smoothstep(.92,2.50,joint.flex)*envelope*v2InverseStep(.16,-.60,end);
  float fold=capacity*.49*creaseWeight*exp(-v2Sq(axial/(.48*width)));
  p-=dir*reduce+n*fold;
  vec3 tangent=axis-n*dot(axis,n);
  n=v2Unit(n-tangent*((reduce+2.0*fold)*2.0*axial/(width*width)));
  drive.y=max(drive.y,flex*envelope*exterior);
  drive.z=max(drive.z,creaseWeight);
  kappa+=fold/(width*width)*4.0-reduce/(width*width);
}

void v2Cor(inout vec3 p,vec3 center, vec4 rotation, vec4 dual,float weight,float cap) {
  vec3 linearCenter=vec3(0.0);
  for (int i=0;i<4;i++) linearCenter+=castWeight[i]*v2BonePoint(int(castIndex[i]),center);
  vec3 correction=linearCenter-v2Point(rotation,dual,center);
  float magnitude=length(correction);
  p+=correction*(weight*min(1.0,cap/max(magnitude,1e-6)));
}
#endif

#if V2_MUSCLE
struct V2Field {
  float height;
  float axialSlope;
  float acrossSlope;
  float curvature;
  float slide;
  float activation;
  float ridge;
};

void v2Fibers(inout V2Field f, vec2 local, vec2 origin, vec2 width, float amplitude,
    float activation,float glide,float inclination,float shorten,float bridge) {
  vec2 uv=local-origin;
  uv.y-=inclination*uv.x;
  uv.x-=glide*activation;
  vec2 q=uv/width;
  float gaussian=exp(-dot(q,q));
  // Constant-volume anisotropic dilation plus a compensating broad
  // isometric envelope. Both are deltas to the neutral cast.
  float axialStretch=max(.74,1.0-shorten*activation);
  float outward=pow(axialStretch,-.67)-1.0;
  float macro=amplitude*(outward*3.1+.54*activation);
  vec2 neck=q*vec2(.68,.62);
  float halo=exp(-dot(neck,neck));
  float sulcus=.19*macro*(1.0-bridge);
  float h=macro*gaussian-sulcus*halo;
  vec2 gradient=(-2.0*macro*gaussian*q+2.0*sulcus*halo*neck*vec2(.68,.62))/width;
  f.height+=h;
  f.axialSlope+=gradient.x-inclination*gradient.y;
  f.acrossSlope+=gradient.y;
  f.curvature+=macro*gaussian*((1.0-2.0*q.x*q.x)/v2Sq(width.x)+(1.0-2.0*q.y*q.y)/v2Sq(width.y));
  f.slide+=.24*glide*activation*gaussian;
  f.activation=max(f.activation,activation*gaussian);
  f.ridge+=h*125.0;
}

void v2MuscleField(vec3 rest, vec3 normal,vec2 armLocal,vec2 legLocal,vec3 armAxis,vec3 legAxis,
    int side,float elbowFlex,float kneeFlex,float hipFlex,inout vec3 p,inout vec3 n,
    inout vec4 drive,inout float kappa) {
  V2Field f=V2Field(0.0,0.0,0.0,0.0,0.0,0.0,0.0);
  float garment=aAnatMask.w, arm=cut.z, leg=cut.w;
  vec3 axis=vec3(0.0,1.0,0.0);
  vec3 across=vec3(0.0,0.0,side==0 ? 1.0 : -1.0);
  float envelope=aAnatMask.y;
  float sex=mix(1.0,.73,uAnatFemale);
  float x=rest.x, y=rest.y, z=abs(rest.z);
  float front=smoothstep(-.015,.052,x), back=smoothstep(-.011,.052,-x);
  if (arm>.39 && armLocal.x>-.051) {
    float outer=armLocal.y-.188;
    axis=armAxis;
    across=v2Unit(cross(axis,normal))*(side==0 ? 1.0 : -1.0);
    vec2 uv=vec2(armLocal.x,outer);
    float shoulderFade=mix(1.0,.56,float(castRow>0.0))*smoothstep(.37,.84,arm);
    v2Fibers(f,vec2(uv.x,x),vec2(.459,.044),vec2(.052,.031),.0079*shoulderFade,
      v2Act(side),.007,-.17,.19,garment);
    v2Fibers(f,uv,vec2(.447,.043),vec2(.059,.023),.0075*shoulderFade,
      v2Act(2+side),.008,.11,.16,garment);
    v2Fibers(f,vec2(uv.x,x),vec2(.457,-.047),vec2(.051,.034),.0077*shoulderFade,
      v2Act(4+side),.007,.23,.20,garment);
    v2Fibers(f,uv,vec2(.324,-.010),vec2(.058,.026),.0105*front,
      v2Act(6+side),.014,.11,.23*smoothstep(.20,2.40,elbowFlex),garment);
    v2Fibers(f,uv,vec2(.295,.029),vec2(.045,.018),.0054*front,
      v2Act(8+side),.008,-.22,.20,garment);
    v2Fibers(f,uv,vec2(.344,.021),vec2(.071,.020),.0078*back,
      v2Act(10+side),.006,.25,.17,garment);
    v2Fibers(f,uv,vec2(.355,-.023),vec2(.063,.025),.0067*back,
      v2Act(10+side),.005,-.19,.17,garment);
    v2Fibers(f,uv,vec2(.152,.028),vec2(.068,.021),.0062*(.48+.52*back),
      v2Act(12+side),.005,.28,.18,garment);
    v2Fibers(f,uv,vec2(.130,-.020),vec2(.065,.020),.0060*(.36+.64*front),
      v2Act(14+side),.006,-.30,.19,garment);
    f.ridge+=.8*v2Act(6+side)*front*exp(-v2Sq((uv.x-.262)/.027)-v2Sq((outer+.014)/.008));
    envelope*=v2Band(uv.x,-.050,.014,.517,.551)*smoothstep(.39,.74,arm);
  } else if (leg>.38 && legLocal.x<-.064) {
    axis=legAxis;
    across=v2Unit(cross(axis,normal))*(side==0 ? 1.0 : -1.0);
    vec2 uv=legLocal;
    float deep=smoothstep(.40,2.5,kneeFlex);
    float lock=1.0-.46*deep;
    float anteriorMask=front*lock;
    v2Fibers(f,uv,vec2(-.238,.068),vec2(.101,.026),.0106*anteriorMask,
      v2Act(23),.010,.03,.16,garment);
    v2Fibers(f,uv,vec2(-.226,.127),vec2(.108,.027),.0098*anteriorMask,
      v2Act(23),.008,.14,.15,garment);
    v2Fibers(f,uv,vec2(-.358,.017),vec2(.053,.023),.0092*anteriorMask,
      v2Act(23),.007,.33,.17,garment);
    v2Fibers(f,uv,vec2(-.265,.101),vec2(.100,.032),.0096*back*(1.0-.35*smoothstep(1.4,2.4,hipFlex)),
      v2Act(24),.012,-.10,.25*deep,garment);
    v2Fibers(f,uv,vec2(-.567,.025),vec2(.065,.024),.0102*back,
      v2Act(25),.011,-.17,.23,garment);
    v2Fibers(f,uv,vec2(-.542,.091),vec2(.067,.022),.0096*back,
      v2Act(25),.010,.15,.23,garment);
    v2Fibers(f,uv,vec2(-.672,.060),vec2(.064,.035),.0068*back,
      v2Act(26),.009,-.03,.19,garment);
    v2Fibers(f,uv,vec2(-.757,.044),vec2(.069,.011),.0035*back,
      v2Act(26),.004,.024,.055,garment);
    f.ridge+=.89*back*v2Act(26)*exp(-v2Sq((uv.x+.746)/.063)-v2Sq((uv.y-.043)/.010));
    envelope*=v2Band(uv.x,-.857,-.797,-.093,-.064)*smoothstep(.38,.72,leg);
  } else if (y<.685 && arm<.72) {
    vec2 uv=vec2(y,z);
    float neckFront=smoothstep(-.029,.033,x);
    v2Fibers(f,uv,vec2(.610,.047),vec2(.048,.010),.0040*neckFront, v2Act(21+side),.004,.50,.16,garment);
    v2Fibers(f,uv,vec2(.613,.068),vec2(.034,.015),.0046*back,v2Act(20),.005,-.48,.16,garment);
    v2Fibers(f,uv,vec2(.454,.105),vec2(.067,.068),.0066*front,v2Act(16),.010,-.22,.14,garment);
    v2Fibers(f,uv,vec2(.377,.151),vec2(.088,.040),.0090*(.48+.52*back),v2Act(17),.010,-.29,.17,garment);
    v2Fibers(f,uv,vec2(.243,.044),vec2(.114,.041),.0054*front,v2Act(18),.007,-.06,.19,garment);
    v2Fibers(f,uv,vec2(.243,.112),vec2(.095,.044),.0055*front,v2Act(19),.006,.28,.16,garment);
    v2Fibers(f,uv,vec2(.259,.066),vec2(.146,.043),.0056*back,v2Act(19),.007,.04,.13,garment);
    v2Fibers(f,uv,vec2(-.038,.100),vec2(.091,.060),.0083*back,v2Act(27),.007,.15,.18,garment);
    f.ridge+=v2Act(21+side)*neckFront*exp(-v2Sq((y-.609)/.046)-v2Sq((z-.047-.50*(y-.610))/.012));
    envelope*=v2Band(y,-.164,-.094,.660,.686)*(1.0-smoothstep(.56,.73,arm));
  } else {
    envelope=0.0;
  }
  float gain=clamp(uMuscleGain,0.0,2.0);
  float amplitude=sex*gain*envelope;
  vec3 ts=v2Unit(axis-normal*dot(axis,normal));
  vec3 tt=v2Unit(across-normal*dot(across,normal));
  float height=clamp(f.height*amplitude,-.0035,mix(.009,.0065,uAnatFemale));
  p+=n*height;
  n=v2Unit(n-amplitude*(f.axialSlope*ts+f.acrossSlope*tt));
  #if V2_SLIDE
  p+=ts*clamp(f.slide*amplitude,-.005,.005);
  #endif
  drive.x=clamp(f.activation*envelope*gain,0.0,1.0);
  drive.w=clamp(f.ridge*envelope*gain,-1.0,1.0);
  kappa+=clamp(f.curvature*amplitude,-24.0,36.0);
}
#endif

#if V2_CONTACT
void v2TaperQuery(vec3 p,vec4 a,vec4 b,out float sdf,out vec3 gradient) {
  vec3 ab=b.xyz-a.xyz, d=p-a.xyz;
  float l2=max(1e-7,dot(ab,ab)), h=dot(d,ab)/l2;
  float radial=length(d-h*ab), dr=b.w-a.w;
  float t=clamp(h+radial*dr*inversesqrt(l2*max(1e-8,l2-dr*dr)),0.0,1.0);
  vec3 offset=d-t*ab;
  gradient=v2Unit(offset);
  sdf=length(offset)-mix(a.w,b.w,t);
}

void v2Contact(inout vec3 p,inout vec3 n,int idA,int idB,bool sheetA,
    float ua,float ub,float mask,float bend,out float crease) {
  crease=0.0;
  if (mask<=1e-4 || bend<=0.0) return;
  vec4 a0=uAnatCapsules[2*idA], a1=uAnatCapsules[2*idA+1];
  vec4 b0=uAnatCapsules[2*idB], b1=uAnatCapsules[2*idB+1];
  vec4 a=mix(a0,a1,ua), b=mix(b0,b1,ub);
  vec3 separation=b.xyz-a.xyz;
  float distance=length(separation);
  if (distance<.002) return;
  vec3 plane=separation/distance;
  vec3 origin=.5*(a.xyz+b.xyz+(a.w-b.w)*plane);
  vec3 toward=sheetA ? plane : -plane;
  float overlap=a.w+b.w-distance;
  float facing=smoothstep(-.18,.69,dot(n,toward));
  float contactWeight=mask*bend*facing*smoothstep(-.014,.021,overlap);
  if (contactWeight<=1e-4) return;
  vec4 c0=sheetA ? a0 : b0, c1=sheetA ? a1 : b1;
  float detail, sdf;
  vec3 grad;
  v2TaperQuery(p,c0,c1,detail,grad);
  for (int pass=0;pass<2;pass++) {
    v2TaperQuery(p,c0,c1,sdf,grad);
    p-=grad*clamp((sdf-detail)*.13,-.0025,.0025)*contactWeight;
    float penetration=max(0.0,dot(p-origin,toward)+.00065);
    float correction=min(.032,penetration)*contactWeight;
    p-=correction*toward;
    crease=max(crease,smoothstep(0.0,.020,correction));
  }
  n=v2Unit(mix(n,toward,.72*crease));
}
#endif

void poseSurfaceV2(inout vec3 p,inout vec3 n,out vec4 skinDrive,out float dKappa) {
  vec3 rest=p;
  skinDrive=vec4(0.0);
  dKappa=0.0;
  sculptFit(p,n);
  n=v2Unit(n);
  int side=rest.z>=0.0 ? 0 : 1;
  float mirror=side==0 ? 1.0 : -1.0;
  float z=abs(rest.z);
  vec2 armLocal=vec2(.53+.809017*(rest.y-.53)-.587785*(z-.188),
    .188+.587785*(rest.y-.53)+.809017*(z-.188));
  vec2 legLocal=vec2(.992546*rest.y-.121869*(z-.078),
    .078+.121869*rest.y+.992546*(z-.078));
  vec3 armAxis=vec3(0.0,.809017,-mirror*.587785);
  vec3 legAxis=vec3(0.0,.992546,-mirror*.121869);
  vec3 thighDir=-legAxis;
  vec3 calfDir=v2Unit(vec3(0.0,-.42878,mirror*.03652));
  vec3 thighRoot=vec3(0.0,0.0,.078*mirror);
  vec3 kneeRoot=thighRoot+vec3(0.0,-.444254,.033388*mirror);
  vec3 elbowRoot=vec3(0.0,.287295,.364336*mirror);
  vec3 front=vec3(1.0,0.0,0.0);
  int upperArm=5+6*side, thigh=8+6*side;
  V2Joint elbow=v2Hinge(upperArm,upperArm+1,elbowRoot,-armAxis,-armAxis,front,-1.0);
  V2Joint knee=v2Hinge(thigh,thigh+1,kneeRoot,thighDir,calfDir,front,1.0);
  V2Joint hip=v2Hinge(0,thigh,thighRoot,thighDir,thighDir,front,-1.0);
  float arm=smoothstep(.35,.76,cut.z), leg=smoothstep(.30,.78,cut.w)*(1.0-arm);
  float soft=1.0-aAnatMask.x;
  float elbowS=.230-armLocal.x, kneeS=-.445-legLocal.x, hipS=-legLocal.x;

  vec4 qr,qd;
  v2Blend(qr,qd);
  p=v2Point(qr,qd,p);
  n=v2Unit(v2Rotate(qr,n));

  #if V2_PSD
  if (arm>.01 && abs(elbowS)<.112) {
    vec3 radial=rest-elbowRoot;
    radial-=armAxis*dot(radial,armAxis);
    float outside=smoothstep(.005,.045,-rest.x);
    v2Cor(p,elbowRoot+.28*radial,qr,qd,soft*arm*outside*
      exp(-v2Sq(elbowS/.059))*smoothstep(.30,2.4,elbow.flex),.009);
    v2CorrectHinge(p,n,elbow,radial,elbowS,arm*soft,.060,.014,skinDrive,dKappa);
  }
  if (leg>.01 && abs(kneeS)<.144) {
    vec3 radial=rest-kneeRoot;
    radial-=legAxis*dot(radial,legAxis);
    float outside=smoothstep(.005,.048,rest.x);
    v2Cor(p,kneeRoot+.31*radial,qr,qd,soft*leg*outside*
      exp(-v2Sq(kneeS/.070))*smoothstep(.35,2.4,knee.flex),.011);
    v2CorrectHinge(p,n,knee,radial,kneeS,leg*soft,.071,.019,skinDrive,dKappa);
  }
  if (arm<.40 && abs(hipS)<.173) {
    vec3 radial=rest-thighRoot;
    radial-=legAxis*dot(radial,legAxis);
    float fold=soft*(1.0-arm)*smoothstep(.04,.086,z);
    v2CorrectHinge(p,n,hip,radial,hipS,fold,.102,.023,skinDrive,dKappa);
  }
  #endif

  #if V2_MUSCLE
  vec3 bindN=v2Rotate(vec4(-qr.xyz,qr.w),n);
  vec3 before=p, afterNormal=bindN;
  // Evaluate relief in material coordinates, then carry its normal and
  // tangent displacement with the same rotation as the skin patch.
  vec3 relief=vec3(0.0);
  v2MuscleField(rest,bindN,armLocal,legLocal,armAxis,legAxis,
    side,elbow.flex,knee.flex,hip.flex,relief,afterNormal,skinDrive,dKappa);
  p=before+v2Rotate(qr,relief);
  n=v2Unit(v2Rotate(qr,afterNormal));
  int region=clamp(int(aAnatMask.z+.5),0,23);
  int bone=v2TissueBone(region);
  vec3 shift=uTissueShift[region].xyz;
  // The ODE channels use shaft coordinates with the spread removed.
  if (bone==5 || bone==6 || bone==11 || bone==12) {
    shift.yz=mat2(.809017,-mirror*.587785,mirror*.587785,.809017)*shift.yz;
  } else if (bone==8 || bone==9 || bone==14 || bone==15) {
    shift.yz=mat2(.992546,-mirror*.121869,mirror*.121869,.992546)*shift.yz;
  }
  vec3 tissue=v2BoneVector(bone,shift);
  p+=tissue*(aAnatMask.y*clamp(uMuscleGain,0.0,2.0));
  #endif

  #if V2_SLIDE
  float capSlide=arm*v2Band(armLocal.x,.36,.412,.48,.545)*smoothstep(-.16,.86,dot(n,elbow.normal));
  float plateSlide=leg*v2Band(legLocal.x,-.545,-.477,-.413,-.369)*smoothstep(.003,.049,rest.x);
  float tipSlide=arm*v2Band(armLocal.x,.159,.198,.254,.294)*smoothstep(.004,.039,-rest.x);
  float ribSlide=(1.0-arm)*(1.0-leg)*v2Band(rest.y,.231,.299,.462,.543)*smoothstep(.077,.157,z);
  vec3 slide=elbow.along*(.0041*capSlide+.0046*tipSlide*smoothstep(.3,2.5,elbow.flex))
    +knee.distal*.0058*plateSlide*smoothstep(.22,2.53,knee.flex)
    +v2BoneVector(3,vec3(.18,.85,mirror*.31))*.0038*ribSlide;
  p+=(slide-n*dot(n,slide))*soft;
  #endif

  #if V2_CONTACT
  float crease=0.0;
  float elbowPad=v2Band(elbowS,-.169,-.111,.126,.192)*arm*soft;
  v2Contact(p,n,7+side,9+side,elbowS<0.0,.74,.30,elbowPad,
    smoothstep(1.36,2.36,elbow.flex),crease);
  skinDrive.z=max(skinDrive.z,crease);
  dKappa+=13.0*crease;
  float kneePad=v2Band(kneeS,-.203,-.148,.237,.313)*leg*soft;
  v2Contact(p,n,13+side,15+side,kneeS<0.0,.38,.32,kneePad,
    smoothstep(1.56,2.50,knee.flex),crease);
  skinDrive.z=max(skinDrive.z,crease);
  dKappa+=17.0*crease;
  float hipPad=v2Band(rest.y,-.276,-.207,.263,.37)*(1.0-arm)*soft
    *smoothstep(.007,.058,z)*smoothstep(-.013,.044,rest.x);
  bool torso=rest.y>-.02 && cut.w<.48;
  v2Contact(p,n,1,11+side,torso,.57,.57,hipPad,
    smoothstep(1.22,2.28,hip.flex),crease);
  skinDrive.z=max(skinDrive.z,crease);
  dKappa+=16.0*crease;
  #endif
}
`
}
