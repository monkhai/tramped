import {MeshStandardMaterial,Vector4} from 'three'
import {kitUniforms} from '../arenas/fabric.js'
import {skinPalette} from './palette.js'
import {whites} from './weave.js'
import {skin} from './skin.js'
import {drape} from './drape.js'
import {windowShadow} from '../visuals/window-shadow.js'
import {reliefNormals} from '../visuals/skin.js'
import {athleteLight} from '../film/skin-light.js'
import {weights,openLight} from '../visuals/shading.js'
import profile from '../visuals/shading.json' with {type:'json'}

// The limb charts undo only the bind spread, preserving the contours
// of the tailored forearm and calf through the full joint range.
const charts=`
  varying vec3 vRest,vArm,vLeg;
  varying vec4 vCut;
`
const vertex=skinPalette+charts+`
  attribute vec4 cut,shadeA,shadeB,shadeC;
  uniform vec4 shapeA,shapeB,shapeC;
  varying float vPoseVisibility,vGripShadow;
  vec3 unspread(vec3 p,vec2 origin,float angle){
    vec2 d=p.yz-origin;
    float c=cos(angle),s=sin(angle);
    return vec3(p.x,origin+mat2(c,s,-s,c)*d);
  }
`
const deform=`
  #include <beginnormal_vertex>
  vec3 posed=position;
  poseSurface(posed,objectNormal);
  vRest=position;
  float lateral=position.z<0.?-1.:1.;
  vArm=unspread(position,vec2(.53,.188*lateral),radians(36.)*lateral);
  vLeg=unspread(position,vec2(0.,.078*lateral),radians(7.)*lateral);
  vCut=cut;
  vGripShadow=1.59375*dot(shadeC.zw,max(vec2(0.),shapeA.xy-shapeC.zw));
  vPoseVisibility=1.59375*(dot(shadeA,shapeA)+dot(shadeB,shapeB)+dot(shadeC,shapeC));
`
const parameters=charts+`
  uniform bool hasPrint;
  uniform float sleeveLength,collarStand;
  uniform vec3 edgeInk;
  float crystalArea;
  uniform sampler2D panelMap,complexion;
  vec3 threadAxis;
  float warpHighlight;
`+reliefNormals+skin+whites+drape+`
  // Welt, recessed seam and stitching. Filter each thread independently.
  void jerseyAt(inout vec3 pigment,inout float rough,inout float bump){
    float az=abs(vRest.z),h=vRest.y;
    float a=atan(vRest.z,max(.001,abs(vRest.x)));
    float d=1000.*vCut.x;
    float span=.574-h;
    float arm=smoothstep(.04,.80,vCut.z);
    vec3 p=mix(vRest,vArm,arm)*1000.;
    float rib=castWhiteYarn(5.25*p.z+.53*p.y-.35*p.x);
    float seed=castWhiteNap(p*vec3(.41,.49,.40));
    float binding,stitch,join,line;
    #ifdef FEMALE_CAST
      // Torso charts meet at the true side of the body. Blend near
      // that plane so the front artwork never mirrors onto the back.
      float lateral=.68*vRest.z/.4+.32*a/3.141593;
      lateral=clamp(lateral,-.489,.489);
      float t=clamp((.600-h)/.720,.003,.997);
      float rise=.585-h;
      float raglan=(.105+.29*rise+.32*rise*rise-az)*950.;
      float sleeve=0.;
      float collar=smoothstep(.454,.488,h)*(1.-smoothstep(.111,.132,az));
      pigment=vec3(.014,.026,.084);
      float stones=0.;
      if(hasPrint){
        vec4 front=texture2D(panelMap,vec2((.5-lateral)/3.,t));
        vec4 back=texture2D(panelMap,vec2((1.5+lateral)/3.,t));
        vec4 art=mix(back,front,smoothstep(-.019,.019,vRest.x));
        if(sleeveLength>0.){
          // A separate wrap starts at the inner seam on each sleeve.
          // Supply continuous mip gradients across the atan branch cut.
          vec2 q=vec2(abs(vArm.z)-.188,vArm.x);
          float angle=atan(q.y,q.x+1.e-7);
          vec2 grad=vec2(-q.y,q.x)/(max(dot(q,q),.0001)*(-37.699112));
          float around=clamp(.5-angle/6.283185,.015,.985);
          float along=clamp((.600-vArm.y)/.640,.005,.995);
          vec2 st=vec2((4.+step(vRest.z,0.)+around)/6.,along);
          vec4 wrap=textureGrad(panelMap,st,
            vec2(dot(grad,dFdx(q)),dFdx(along)),vec2(dot(grad,dFdy(q)),dFdy(along)));
          sleeve=mix(arm,1.-smoothstep(-3.,3.,raglan),smoothstep(.378,.426,h));
          art=mix(art,wrap,sleeve);
        }
        float band=collar*(1.-smoothstep(5.,7.2,d));
        pigment=mix(art.rgb,edgeInk,band);
        stones=clamp((1.-art.a)/.68,0.,1.)*(1.-band);
        if(collarStand>0.){
          float facing=collar*(1.-smoothstep(collarStand+1.,collarStand+4.,d));
          float gold=1.-smoothstep(2.2,3.1,d);
          float trim=castWhiteLine(d-collarStand,3.6);
          vec3 silk=mix(vec3(.295,.39,.636),edgeInk,.44+.21*rib+.28*trim);
          pigment=mix(pigment,mix(silk,vec3(.64,.43,.18),gold),facing);
          // Two bound cord loops join at a small bead over the sternum.
          vec2 delta=vec2(1000.*az-13.,1000.*(h-.579)-.11*1000.*az);
          float loop=length(delta*vec2(.30,1.));
          float toggle=length(vec2(az,h-.579))*1000.;
          float braid=max(castWhiteLine(loop-3.55,2.85),1.-smoothstep(4.4,5.55,toggle));
          braid*=smoothstep(.002,.033,vRest.x);
          pigment=mix(pigment,vec3(.018,.066,.25),braid);
          stones=max(stones,braid);
        }
      }
      float hem=mix(mix(13.,9.,arm),max(9.,collarStand+4.),collar);
      binding=1.-smoothstep(hem-1.,hem+1.,d);
      float seam=step(.5,sleeveLength)*smoothstep(.378,.426,h)*(1.-smoothstep(.562,.592,h));
      float inner=p.x+9.+.046*(p.y-230.)+.10*(abs(p.z)-188.);
      join=castWhiteLine(raglan,1.55)*seam+
        castWhiteLine(inner,1.19)*arm*sleeve*(1.-smoothstep(168.,191.,abs(p.z)));
      line=castWhiteLine(raglan-2.3,1.65)*seam;
      stitch=castWhiteLine(d-hem,1.22)+.61*castWhiteLine(d-hem+3.2,.95);
      rough=.478+.026*binding+.041*sleeve-.21*stones;
      crystalArea=stones;
    #else
      vec2 uv=vec2(.5-a/3.141593,span/.44);
      pigment=vec3(.009,.014,.040);
      if(hasPrint)pigment=texture2D(panelMap,clamp(uv,0.,1.)).rgb;
      binding=1.-smoothstep(7.6,10.4,d);
      float side=smoothstep(.096,.136,az)*(1.-smoothstep(.33,.365,h));
      float seam=p.x+6.+.031*(p.y-230.);
      join=castWhiteLine(seam,1.48)*side;
      line=castWhiteLine(seam-1.9,1.5)*side;
      stitch=castWhiteLine(d-13.,1.25)+.48*castWhiteLine(d-9.6,.81);
      rough=.562+.041*binding;
    #endif
    float lip=castWhiteLine(d-5.5,2.13);
    pigment*=1.+.053*seed+.037*rib-.09*binding-.156*stitch-.14*join+.055*line+.062*lip;
    rough+=.047*seed+.035*join;
    bump=.001*smoothstep(0.,1.8,d)*(.027*seed+.014*rib+.262*lip-.137*stitch-.143*join+.194*line);
  }
  float border(float x){
    float hw=max(.00008,.51*fwidth(x));
    return smoothstep(-hw,hw,x);
  }
  // Project the height gradient onto the posed triangle. This also
  // gives a world-space warp direction for the Cycles photographs.
  vec3 warpDirection(vec3 n,vec3 p,float y){
    vec3 x=cross(dFdy(p),n),z=cross(n,dFdx(p));
    vec3 d=x*dFdx(y)+z*dFdy(y);
    float h=dot(d,d);
    return h>1.e-28?d*inversesqrt(h):vec3(0.,1.,0.);
  }
`

// Both materials contribute at a boundary, including their bump height.
const dress=`
  float garment=border(vCut.x),stocking=border(vCut.y);
  float trousers=0.;
  #ifndef FEMALE_CAST
    trousers=border(.141-vRest.y-.105*vRest.x+.010*vRest.z)*(1.-smoothstep(.25,.6,vCut.z));
  #endif
  // Derivatives need all four lanes of a fragment quad. Evaluate the
  // yarn filters before mixing so the value in the neighbouring lane
  // stays defined even when it lands across a cuff or waistband.
  float castSkin=(1.-garment)*(1.-stocking);
  float fabricType=mix(stocking,.5*trousers,garment);
  vec3 pigment=vec3(0.),ink=vec3(0.),cotton=vec3(0.);
  float rough=0.,bump=0.,fuzz=0.,pile=0.,yarn=0.,weft=0.;
  complexionAt(pigment,rough,bump);
  socksAt(cotton,fuzz,pile);
  jerseyAt(ink,yarn,weft);
  #ifndef FEMALE_CAST
    vec3 satin=vec3(0.);
    float depth=0.,gloss=0.;
    trousersAt(satin,gloss,depth);
    ink=mix(ink,satin,trousers);
    yarn=mix(yarn,gloss,trousers);
    weft=mix(weft,depth,trousers);
  #endif
  registerFold(ink,yarn,weft,trousers);
  // The knitted cuff ends underneath the trouser hem.
  pigment=mix(mix(pigment,cotton,stocking),ink,garment);
  rough=mix(mix(rough,fuzz,stocking),yarn,garment);
  bump=mix(mix(bump,pile,stocking),weft,garment);
  diffuseColor.rgb=pigment*vPoseVisibility;
  roughnessFactor=clamp(rough,.285,.88);
  #ifdef FEMALE_CAST
    crystalArea*=garment;
    bump+=.00037*crystalArea;
  #endif
  float course=mix(mix(vRest.y,vArm.y,vCut.z),vLeg.y,vCut.w);
  threadAxis=warpDirection(normal,-vViewPosition,course);
  warpHighlight=garment*(1.-stocking)*mix(.19,.34,trousers);
  normal=emboss(-vViewPosition,normal,bump);
`

// Share the same pose coefficients and independent release channels
// for every light direction and both presentation paths.
export function tailor(rig,palette,geometry){
  const material=new MeshStandardMaterial({roughness:.5,metalness:0})
  material.name=rig.female?'Competition leotard':'Singlet and whites'
  material.customProgramCacheKey=()=>rig.female?'cast-leotard':'cast-singlet'
  const kit=kitUniforms(rig)
  const mixes=new Float32Array(profile.order.length)
  const shapeA={value:new Vector4()},shapeB={value:new Vector4()},shapeC={value:new Vector4()}
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,kit,{shapeA,shapeB,shapeC,castBones:palette.uniform,
      capWeights:palette.capWeights,toePoint:palette.toePoint,castSculpt:{value:geometry.userData.shoulders}})
    shader.vertexShader=vertex+shader.vertexShader
      .replace('#include <beginnormal_vertex>',deform)
      .replace('#include <begin_vertex>','vec3 transformed=posed;')
    shader.fragmentShader=(rig.female?'#define FEMALE_CAST\n':'')+shader.fragmentShader
      .replace('#include <shadowmap_pars_fragment>',windowShadow)
      .replace('#include <common>','#include <common>\n'+parameters)
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+dress)
    athleteLight(shader)
  }
  function light(p){
    weights(p,mixes)
    shapeA.value.fromArray(mixes)
    shapeB.value.fromArray(mixes,4)
    shapeC.value.set(mixes[8],0,openLight(mixes[0],p.grab??0),openLight(mixes[1],p.cradle??0))
  }
  return {material,light}
}

// The phone translates the same garment cuts and surface math to Metal.
export {parameters as castParameters,dress as castDress}
