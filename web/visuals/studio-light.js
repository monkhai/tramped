import {windowShadow} from './window-shadow.js'
import {bodiceFinish,hipFinish} from './female.js'
import {teamFabric} from './team-kit.js'

// Broad window, bounce card and two narrow strips, expressed in camera
// space. Keep the real directional shadow from the gym but distribute
// part of the uniform ambient light across the soft panels. A grazing
// reflection on cloth has a wider lobe than the one on skin and hair.
const studio=`
  {
    vec3 N=normal,V=geometryViewDir;
    vec3 R=reflect(-V,N);
    vec3 windowDir=normalize(vec3(-.583,.752,.58));
    vec3 bounceDir=normalize(vec3(.89,.38,.23));
    vec3 backDir=normalize(vec3(-.82,.52,-.49));
    float A=dot(N,windowDir),B=dot(N,bounceDir),C=dot(N,backDir);
    float lamp=pow(max(0.,.21+.79*A),1.65);
    float bounce=pow(max(0.,.19+.81*B),1.4);
    float edge=max(0.,C);
    float facing=clamp(dot(N,V),0.,1.);
    float gloss=1.-clamp(material.roughness,.27,.87);
    float shiny=gloss*gloss;
    float occlusion=clamp(vColor.r/STUDIO_BASE,0.,1.);
    float wrapped=.72+.28*occlusion;
    vec3 scattered=(.128+.514*lamp)*vec3(1.,1.,1.018)+.224*bounce*vec3(.94,.977,1.)
      +.30*edge*edge*vec3(1.,.93,.796);
    #ifdef TRAMPED_HALL
    vec3 reflectedRoom=hallLight(inverseTransformDirection(R,viewMatrix),1.);
    vec3 worldNormal=inverseTransformDirection(N,viewMatrix);
    // The floor fills the underside less at the apex. Reconstruct the
    // height in world metres so a camera cut cannot move the lighting.
    float height=cameraPosition.y-dot(vViewPosition,viewMatrix[1].xyz);
    float lift=smoothstep(1.,7.,height);
    vec3 indirect=hallLight(worldNormal,2.)*(1.+.18*lift*worldNormal.y);
    scattered=.78*scattered+.49*indirect;
    vec3 reflection=reflectedRoom*(.34+.38*pow(1.-facing,3.));
    #else
    float overhead=pow(max(0.,dot(R,windowDir)),3.4+22.*shiny);
    float rim=pow(max(0.,dot(R,backDir)),5.+17.*shiny);
    float strip=pow(max(0.,dot(R,bounceDir)),5.+16.*shiny);
    vec3 reflection=vec3(1.,.966,.935)*(overhead*.346+rim*.72+strip*.24);
    #endif
    reflection*=shiny*occlusion*STUDIO_GLOSS;
    vec3 bounceLight=diffuseColor.rgb*scattered*wrapped;
    vec3 live=reflectedLight.directDiffuse*.66+reflectedLight.indirectDiffuse*.46;
    vec3 highlight=totalSpecular*.9+reflection;
    // Preserve subtle concavities between the fingers and in the folds.
    // Limit the estimate near grazing angles and at game-camera scales.
    vec3 dpdx=dFdx(-vViewPosition),dpdy=dFdy(-vViewPosition);
    float scale=max(dot(dpdx,dpdx)+dot(dpdy,dpdy),1.e-9);
    float curve=(dot(dFdx(N),dpdx)+dot(dFdy(N),dpdy))/scale;
    float local=mix(1.,clamp(1.+.0018*curve,.68,1.055),smoothstep(.0,.50,facing));
    outgoingLight=(live+bounceLight)*local+highlight;
    STUDIO_SKIN
  }
`

// A broad transmissive lobe fills creases with some of the surrounding
// colour. Keep the shallow specular lobe separate so it follows the
// orbiting camera without flattening the pores or tinting the jersey.
const skinLight=`
  float skinWeight=SKIN_MASK;
  #ifdef TRAMPED_HALL
  // Red diffuses farther around a convex surface than green or blue.
  // Fade curvature when a pixel spans several millimetres of skin.
  float roundness=saturate(curve*.024)*(1.-smoothstep(.002,.008,sqrt(scale)));
  vec3 width=vec3(.38,.23,.18)+roundness*vec3(.17,.08,.055);
  vec3 wrappedKey=max(vec3(0.),(A+width)/((1.+width)*(1.+width)));
  vec3 fillLight=.135*wrappedKey+.18*indirect;
  #else
  float a=dot(N,normalize(vec3(-.66,.31,.73)));
  float b=dot(N,normalize(vec3(.74,.18,.61)));
  float warm=pow(max(.0,.45+.55*a),2.);
  float wall=pow(max(.0,.28+.72*b),3.);
  float upLight=pow(max(.0,dot(N,normalize(vec3(.07,-.71,.7)))),2.);
  vec3 fillLight=.27*warm*vec3(1.,.935,.855)+.124*wall*vec3(1.,.964,.902)
    +.077*upLight*vec3(1.,.712,.52);
  #endif
  vec3 scatteredSkin=reflectedLight.directDiffuse*.295+reflectedLight.indirectDiffuse*.277+
    diffuseColor.rgb*(scattered*.825+fillLight*.87)*wrapped;
  // The long vertical highlights have different horizontal and vertical
  // widths. The tiny highlights ride on the geometry of individual tendons.
  vec3 d1=N-normalize(vec3(-.732,.247,.68));
  vec3 d2=N-normalize(vec3(.576,.333,.758));
  float glint=exp(-dot(d1*d1,vec3(54.,6.,30.)));
  float bar=exp(-dot(d2*d2,vec3(59.,7.,33.)));
  float softbox=pow(max(.0,dot(N,normalize(vec3(-.28,.41,.858)))),21.);
  // Hot, broken-up strip reflections track the moving deltoid and
  // collarbone. Derivatives integrate them out at gameplay distance.
  float dewy=smoothstep(.03,.43,occlusion)*(1.-smoothstep(.0005,.0047,sqrt(scale)));
  float streak=pow(max(.0,dot(N,normalize(vec3(-.612,.57,.55)))),84.);
  float crownLight=pow(max(.0,dot(N,normalize(vec3(.121,.66,.748)))),68.);
  float trace=pow(max(.0,dot(N,normalize(vec3(.77,.389,.524)))),53.);
  vec3 card=vec3(1.,.931,.887)*(.144*glint+.142*bar+.044*softbox)*occlusion;
  card+=vec3(.99,.972,.91)*(.409*streak+.282*crownLight+.191*trace)*dewy*occlusion*SKIN_LUSTRE;
  float returnLight=smoothstep(.0,.84,facing);
  vec3 skin=scatteredSkin*local+(.65+.16*returnLight)*highlight+card*SKIN_CARD;
  float highlightBand=pow(max(.0,dot(N,normalize(vec3(-.81,.53,.49)))),38.);
  skin+=vec3(.143,.109,.088)*highlightBand*occlusion;
  outgoingLight=mix(outgoingLight,skin,skinWeight);
`

// Fitted to the shadow, midpoint and highlight distributions of the
// nine painted studies. These curves run in linear light. Zero stays black
// and highlights ease toward white. Only the athlete receives this grade.
const warmth=`
  vec3 warmSkin(vec3 c){
    #ifdef TRAMPED_HALL
    return c*vec3(.99,1.,1.09)+.065*c*max(vec3(0.),1.-c);
    #else
    vec3 light=vec3(.374,.174,mix(-.018,.108,smoothstep(.061,.165,c.b)));
    float shadows=1.-smoothstep(.10,.73,c.g);
    return c+c*max(vec3(0.),1.-c)*(light+vec3(.251,.247,.238)*shadows);
    #endif
  }
`
function finishLight(mesh){
  if(mesh.material.userData.leotard)return 'outgoingLight=mix(outgoingLight,warmSkin(outgoingLight),legSkin);'
  if(mesh.geometry.attributes.bindPoint)return `
    vec3 kit=outgoingLight;
    float darkDye=1.-smoothstep(.07,.18,dot(clothColor,vec3(.25,.65,.10)));
    float lit=smoothstep(.013,.043,dot(kit,vec3(.25,.65,.10)));
    vec3 reflected=kit*vec3(1.11,.96,.858)+lit*(.009+kit*vec3(.127,.183,.286));
    kit=mix(kit,reflected,(1.-max(ink,binding))*darkDye);
    kit+=kit*max(ink,binding)*max(vec3(0.),1.-kit)*vec3(.065,.09,.052);
    outgoingLight=mix(warmSkin(outgoingLight),kit,fabric);
  `
  if(mesh.name==='Featureless study head'||mesh.name==='Ear')return 'outgoingLight=warmSkin(outgoingLight);'
  if(mesh.material.name.startsWith('Rib'))return `
    vec3 sock=min(outgoingLight,vec3(1.08));
    float knit=1.-smoothstep(.36,.84,dot(sock,vec3(.2,.7,.1)));
    outgoingLight=sock+sock*max(vec3(0.),1.-sock)*(vec3(.498,.45,.535)+.225*knit);
  `
  if(mesh.material.name.startsWith('Silver'))return `
    vec3 tint=vec3(1.06,1.019,.993);
    float satin=smoothstep(.228,.55,outgoingLight.g);
    outgoingLight*=tint*mix(1.130,1.123,satin);
  `
  return ''
}
export function studioLight(mesh,shader){
  const material=mesh.material.name
  const custom=mesh.geometry.attributes.bindPoint
  const legs=mesh.material.userData.leotard,leotard=mesh.material.userData.competition
  const fabric=material.startsWith('Silver')
  const bun=mesh.name==='Competition bun',curls=mesh.name==='Curls'||bun
  const base=custom||legs?'1.0':fabric?'.54':bun?'.214':curls?'.052':'.69'
  const gloss=custom?'(1.-.76*fabric)':legs?'(.37+.66*legSkin)':curls?'.58':fabric?'1.24':'.84'
  const head=mesh.name==='Featureless study head'||mesh.name==='Ear'
  const skin=(custom||head||legs)?skinLight.replace('SKIN_MASK',custom?'1.-fabric':legs?'legSkin':'1.')
    .replace('SKIN_LUSTRE',custom?'(.21+1.29*deltoid+.55*bicep+1.04*clavicleLine+.65*neck+.46*knuckles+.5*extensor)':legs?'.87':'0.28')
    .replace('SKIN_CARD',custom?'(.52+.48*limb)':legs?'.91':'.27'):''
  const light=studio.replace('STUDIO_BASE',base).replace('STUDIO_GLOSS',gloss).replace('STUDIO_SKIN',skin)
  // Insert just after direct and indirect illumination. The individual
  // materials can then apply their dye relief, fibre sheen and hair grain.
  const hook='vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;'
  if(!shader.fragmentShader.includes(hook))throw Error('Athlete lighting requires the standard Three.js material')
  const kit=legs?hipFinish:leotard?bodiceFinish:''
  shader.fragmentShader=(legs?teamFabric:'')+(custom||head||legs?warmth:'')+shader.fragmentShader.replace(hook,'vec3 outgoingLight;'+light)
    .replace('#include <shadowmap_pars_fragment>',windowShadow)
    .replace('#include <opaque_fragment>',finishLight(mesh)+kit+'\n#include <opaque_fragment>')
}
