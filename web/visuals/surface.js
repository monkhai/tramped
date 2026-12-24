import {Float32BufferAttribute,Vector2,Vector3,MathUtils} from 'three'
import {chart} from './charts.js'
import {raiseSkin,reliefNormals} from './skin.js'
import {pleats,raiseCloth,cutVertex,cutValue} from './folds.js'
import {details} from './fiber.js'

const atlas=`
  uniform sampler2D fabricDetails;
  uniform vec3 studyA,studyB,studyC;
  uniform vec2 jointFold;
  uniform float overheadReach;
  uniform float elbowBend;
  float swatchLight(vec2 px){
    vec2 st=px/vec2(3072.,2304.);
    float tone=texture2D(fabricDetails,st+studyA.xy).r*studyA.z
      +texture2D(fabricDetails,st+studyB.xy).r*studyB.z
      +texture2D(fabricDetails,st+studyC.xy).r*studyC.z;
    return (tone-.50196*(studyA.z+studyB.z+studyC.z))*.69863;
  }
`
const armStudies=`
  float triceps=clamp(1.-abs(h-.37)/.107,0.,1.);
  float armTurn=.5+atan(x+.006+.010*triceps,az-.186+.015*triceps)/6.2831853;
  vec2 armUV=vec2(z>0.?444.:608.,4.)+
    vec2(armTurn,clamp((.575-h)/.636,0.,1.))*vec2(156.,408.);
  vec2 coreUV=vec2(444.,420.)+
    vec2(.5+atan(z,x)/6.2831853,clamp((.702-h)/.65,0.,1.))*vec2(320.,344.);
  float armMask=smoothstep(.32,.62,limb)*smoothstep(-.062,.012,h)*(1.-smoothstep(.521,.575,h));
  float bodyMask=1.-smoothstep(.12,.31,limb);
  float paintDetail=swatchLight(armUV+.5)*armMask+swatchLight(coreUV+.5)*bodyMask*.42;
`
const arm=`
  // A broad, warm return from the floor softens blue-grey shadow edges.
  vec3 bounce=vec3(.070,.052,.046)*diffuseColor.rgb;
  vec3 surface=mix(outgoingLight,outgoingLight*vec3(.94,.945,.97)+bounce,1.-fabric);
  surface*=exp(clamp(paintDetail,-.17,.15)*mix(1.34,1.035,fabric));
  // A soft highlight roll-off retains skin colour on the top of a
  // raised shoulder. No global tone mapper is applied to the gym.
  float shoulderLight=max(0.,surface.r-.77);
  float excess=shoulderLight*.52/(1.+.71*shoulderLight);
  outgoingLight=surface*(1.-excess*(1.-fabric));
`
const leg=`
  float distanceFromKnee=abs(clothUV.y-.445);
  float activeKnee=jointFold.y*(1.-smoothstep(.127,.296,distanceFromKnee));
  float activeHip=jointFold.x*(1.-smoothstep(.07,.226,clothUV.y));
  float sharpness=1.-max(activeKnee,activeHip);
  float band=1.-smoothstep(-.102,-.089,clothUV.y);
  float field=creaseHeight*mix(1.,.83,activeHip);
  float pressed=clamp(79.*min(0.,field)+37.*max(0.,field),-.5,.18);
  float filamentDetail=sourceGrain*(.39+.96*band)*sharpness;
  float grain=yarnRelief*(.74+.275*thigh+.46*(1.-sharpness))+filamentDetail;
  vec3 warp=dFdx(vViewPosition)*dFdy(clothUV.x)-dFdy(vViewPosition)*dFdx(clothUV.x);
  warp-=normal*dot(normal,warp);
  warp*=inversesqrt(max(dot(warp,warp),1.e-25));
  float nl=satin(normal,warp,normalize(vec3(-.712,.479,.62)+geometryViewDir));
  float nr=satin(normal,warp,normalize(vec3(.89,.37,.283)+geometryViewDir));
  float lobe=.115*nl+.068*nr;
  float edgeSheen=1.-clamp(dot(geometryViewDir,normal),0.,1.);
  float visibility=clamp(vColor.r/.55,0.,1.);
  outgoingLight*=.901-.156*edgeSheen;
  outgoingLight+=vec3(.998,.987,1.)*lobe*visibility;
  outgoingLight*=exp(clamp(grain+pressed,-.66,.48));
  outgoingLight+=diffuseColor.rgb*.16*edgeSheen*edgeSheen;
`

export function selectDetails(weights,studies){
  // As two candidate poses trade third place, taper that contribution
  // continuously through zero, instead of swapping whole wrinkle maps.
  let i=-1,j=-1,k=-1,fourth=0
  for(let t=0;t<weights.length;t++){
    if(k>=0&&weights[t]<=weights[k]){fourth=Math.max(fourth,weights[t]);continue}
    if(k>=0)fourth=weights[k]
    if(i<0||weights[t]>weights[i]){k=j;j=i;i=t}
    else if(j<0||weights[t]>weights[j]){k=j;j=t}
    else k=t
  }
  const q=Math.max(.24,weights[i]+weights[j]+weights[k]-3*fourth)
  studies[0].set(i%4/4,Math.floor(i/4)/3,(weights[i]-fourth)/q)
  studies[1].set(j%4/4,Math.floor(j/4)/3,(weights[j]-fourth)/q)
  studies[2].set(k%4/4,Math.floor(k/4)/3,(weights[k]-fourth)/q)
}

// All detail remains attached to the same triangle in the original bind
// pose, even under a freely moving camera. The three most relevant maps
// change as the arm, hip and knee angles change.
export function surfaceMaterial(texture,fiber,female){
  const studies=[0,1,2].map(()=>new Vector3())
  const fold=new Vector2()
  const uniforms={fabricDetails:{value:texture},fiber:{value:fiber},jointFold:{value:fold},
    overheadReach:{value:0},elbowBend:{value:0},
    studyA:{value:studies[0]},studyB:{value:studies[1]},studyC:{value:studies[2]}}
  const update=(weights,pose)=>{
    uniforms.overheadReach.value=pose.reach??0
    uniforms.elbowBend.value=MathUtils.smoothstep(pose.elbow,23,99)
    const radians=Math.PI/180
    fold.set(MathUtils.smoothstep((pose.hip+(pose.lean??0))*radians,.12,1.78),
      MathUtils.smoothstep(pose.knee*radians,.18,2.38))
    selectDetails(weights,studies)
  }
  const prepare=m=>{
    const {geometry:g}=m
    const skin=Boolean(g.attributes.bindPoint)
    if(m.name==='Featureless study head'||m.name==='Competition bun')return shader=>{
      shader.uniforms.fiber=uniforms.fiber
      shader.fragmentShader=details('face',female)+shader.fragmentShader
    }
    if(!skin&&!m.material.name.startsWith('Silver'))return
    if(!skin){
      const {u,v,patch}=chart(m)
      const coordinates=new Float32Array(u.length*2)
      for(let i=0;i<u.length;i++){
        coordinates[i*2]=4+patch[i]*218+210*u[i]+.5
        coordinates[i*2+1]=4+760*v[i]+.5
      }
      g.setAttribute('sewnUV',new Float32BufferAttribute(coordinates,2))
    }
    if(m.material.userData.leotard)return shader=>{
      shader.uniforms.jointFold=uniforms.jointFold
      shader.uniforms.fiber=uniforms.fiber
      shader.fragmentShader='uniform sampler2D fiber;uniform vec2 jointFold;float legSkin,legRelief;vec3 hipDye;\n'+reliefNormals+shader.fragmentShader
        .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\nnormal=emboss(-vViewPosition,normal,legRelief);')
        .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(.68,.52,legSkin);')
    }
    return shader=>{
      Object.assign(shader.uniforms,uniforms)
      if(skin){
        shader.uniforms.jersey={value:m.material.userData.jersey}
        shader.uniforms.shirtTension={value:m.material.userData.shirtTension}
        shader.vertexShader='attribute vec4 raisedPoint; attribute float bindingDistance; varying vec4 raised; varying float hemDistance;\n'+shader.vertexShader
          .replace('#include <begin_vertex>','#include <begin_vertex>\nraised=raisedPoint;hemDistance=bindingDistance;')
        shader.fragmentShader='varying vec4 raised;varying float hemDistance;\n'+shader.fragmentShader
          .replace('#include <normal_fragment_maps>',raiseSkin)
      }
      if(!skin){
        shader.uniforms.drape={value:m.material.userData.drape}
        shader.uniforms.hipMix={value:m.material.userData.hipMix}
        shader.uniforms.kneeMix={value:m.material.userData.kneeMix}
        shader.vertexShader=cutVertex+'attribute vec2 sewnUV;varying vec2 trouserUV;\n'+shader.vertexShader
          .replace('#include <begin_vertex>','#include <begin_vertex>\ntrouserUV=sewnUV;'+cutValue)
        shader.fragmentShader='varying vec2 trouserUV;\n'+reliefNormals+pleats+shader.fragmentShader
          .replace('#include <normal_fragment_maps>',raiseCloth)
      }
      const study=female?'float paintDetail=0.;':armStudies
      const finish=skin?study+arm:leg
      shader.fragmentShader=atlas+details(skin?'body':'garment',female)+shader.fragmentShader
        .replace('#include <opaque_fragment>',finish+'\n#include <opaque_fragment>')
    }
  }
  return {prepare,update}
}
