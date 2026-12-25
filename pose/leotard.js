import {cardTexture,useDetail,sampleCard,armDetail} from './textile.js'
import * as T from 'three'

// All wardrobe settings belong to the material. Geometry, pose files and the
// underlying skin are shared by every design. Colors here are sRGB.
export const homeKit = Object.freeze({pattern:'sweep', body:'#202d50', accent:'#ec6913', binding:'#e46719'})
export const patterns = {sweep:'Sweep', sides:'Side panels', classic:'Solid'}
export function validKit(k) {
  return !!k && Object.hasOwn(patterns,k.pattern) &&
    ['body','accent','binding'].every(c=>/^#[0-9a-f]{6}$/i.test(k[c]))
}

const parameters = `
  varying vec3 rest;
  varying float limb;
  uniform vec3 clothColor, panelColor, bindingColor;
  uniform float patternIndex;
  float edge(float x, float w){
    return 1.-smoothstep(-w,w,x);
  }
  float noiseAt(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float thread(float phase){
    return cos(phase)*(1.-smoothstep(1.1,3.1,fwidth(phase)));
  }
`
// Coordinates in the bind pose, in metres. +X is forward. +Z is the
// athlete’s right, which appears on the left side of the front view.
const standardOpening=`
  float opening=.149-.028*smoothstep(.358,.482,h)+.009*smoothstep(.48,.57,h)-az;
  opening+=front*(.005*exp(-pow(abs(h-.455)/.044,2.))+.010*exp(-pow(abs(h-.405)/.038,2.)));
  opening-=.008*exp(-pow(abs(h-.394)/.034,2.));
  opening=min(opening,.352-h+abs(x)*2.4+.4*smoothstep(.37,.49,h));
  opening=min(opening,(.36-limb)*.18);
`
const gathers=`
  float waistFold=sin(183.*h+1.25*cos(40.*z)+.86*sin(x*71.))*.5+sin(h*271.+z*32.)*.27;
  textile*=1.+.092*waistFold*exp(-pow(abs(h-.189)/.051,2.));
`
const paint=({opening=standardOpening,panels='',detail=armDetail,waist=gathers,trim='.0051',armFinish='smoothstep(.335,.388,h)'}={})=>`
  float x=rest.x, h=rest.y, z=rest.z, az=abs(z);
  float front=smoothstep(-.026,.023,x);
  float neckline=mix(.542,.492,front)+mix(.041,.068,front)*pow(abs(z+.006*front)/.088,2.28);
  float scoop=neckline-h;
  ${opening}
  float cut=min(scoop,opening);
  float aa=max(.00028,.55*fwidth(cut));
  float fabric=smoothstep(-aa,aa,cut);
  
  float sideLimit=.095+.048*smoothstep(.192,.397,h)+.012*(1.-smoothstep(.12,.20,h));
  float panel=max(sideLimit-az,h-.37-.38*(az-.137));
  float shoulder=mix(.556,.537,front)-1.08*(az-.077)-h+.005*smoothstep(.01,.072,z);
  float sideStrap=.062+.41*(.531-h)-az;
  shoulder=min(shoulder,max(max(max(sideStrap,.323-h+.8*(.157-az)),.018-x),-z));
  // Cut the sweep around the torso, measured in radians from centre front.
  // This keeps both borders continuous as they pass around the rib cage.
  float angle=atan(z,x-.01);
  float leftEdge=1.289-2.237*smoothstep(.145,.485,h)+.05*exp(-pow(abs(h-.289)/.049,2.));
  float rightEdge=.66-2.08*smoothstep(.134,.419,h)-.22*smoothstep(.327,.391,h);
  float wrap=.13*max(angle-leftEdge,rightEdge-angle);
  float flank=max(panel,x+.005+.052*smoothstep(.188,.346,h));
  ${panels}
  float printDist=patternIndex<.5 ? min(min(wrap,flank),shoulder) :
                  patternIndex<1.5 ? min(panel,shoulder) : .1;
  
  float ink=edge(printDist,max(.00025,.57*fwidth(printDist)));
  vec3 textile=mix(clothColor,panelColor,ink);
  float armFinish=${armFinish};
  float trimWidth=${trim};
  float binding=edge(cut-trimWidth,aa)*armFinish;
  textile=mix(textile,bindingColor,binding);
  float cord=edge(abs(cut-.002)-.0014,aa)*armFinish;
  float join=edge(abs(cut-trimWidth+.0002)-.00058,aa);
  float hem=edge(abs(cut)-.00072,aa);
  float seam=edge(abs(printDist)-.00055,.57*fwidth(printDist)+.0001);
  float pitch=3150.;
  float u=(z+.49*x)*pitch, v=h*pitch;
  float weave=thread(v)*thread(u+.73*sin(v))+thread(1.9*u-v);
  textile*=1.+.13*weave+.15*cord-.37*join-.34*hem-.14*seam;
  textile*=1.-.16*edge(h-.137,.011);
  ${waist}
  float chestLight=exp(-pow(abs(h-.42)/.112,2.))*smoothstep(.068,.126,x);
  textile*=1.+.063*chestLight;
  float grainCloth=noiseAt(floor(vec2(z+.31*x,h)*458.))-.5;
  textile*=1.+.127*grainCloth;
  float collarRidge=exp(-pow(abs(h-.547-.18*az)/.007,2.))*smoothstep(.01,.066,x);
  float hollow=exp(-pow(abs(h-.562-.17*az)/.014,2.))*smoothstep(.01,.066,x);
  float clavicle=1.+.19*collarRidge-.15*hollow;
  textile*=1.+.065*(noiseAt(floor(vec2(z+x*.3,h)*690.))-.5);
  textile*=1.-.16*exp(-pow(abs(az-.138)/.021,2.))*smoothstep(.26,.362,h);
  vec3 skinTone=vec3(.631,.304,.15);
  float grain=noiseAt(floor(vec2(rest.x+.69*z,h+.16*rest.x)*821.))-.5;
  float vein=sin(81.*h+37.*z+3.*sin(19.*h+34.*x));
  skinTone*=clavicle*(1.+.12*grain+.013*vein);
  float palm=1.-smoothstep(-.13,-.045,h);
  skinTone=mix(skinTone,vec3(.754,.35,.209),palm*.36);
  // Warmer knuckles, elbows, and a gentler transition into the neck.
  skinTone.gb*=1.-limb*.108*exp(-pow(abs(h-.234)*26.,2.));
  float warmth=smoothstep(.556,.635,h);
  skinTone*=1.-.08*warmth;
  ${detail}
  diffuseColor.rgb*=mix(skinTone,textile,fabric);
`
export function makeKit(){
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.72})
  const u={homeDesign:{value:true},clothColor:{value:new T.Color()},panelColor:{value:new T.Color()},
           bindingColor:{value:new T.Color()},patternIndex:{value:0}}
  mat.name='Gymnast • skin and interchangeable leotard'
  mat.onBeforeCompile=shader=>{
    const finish=mat.userData.surface
    Object.assign(shader.uniforms,u,{cardTexture,useDetail})
    shader.vertexShader='attribute vec3 study,studyNormal; varying vec3 fit,fitNormal; attribute vec4 bindPoint; varying vec3 rest; varying float limb;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrest=bindPoint.xyz;limb=bindPoint.w;fit=study;fitNormal=studyNormal;')
    shader.fragmentShader=(finish?.parameters??sampleCard)+parameters+shader.fragmentShader
      .replace('#include <map_fragment>',paint(finish))
      .replace('#include <opaque_fragment>',finish?.sheen??`
        float grazing=pow(1.-clamp(normal.z,0.,1.),3.);
        float sheen=.66-.34*normal.x;
        float outerRim=mix(.08,1.,smoothstep(.174,.216,az));
        outgoingLight+=vec3(1.,.85,.69)*grazing*sheen*mix(.36*outerRim,.026,fabric);
        #include <opaque_fragment>
      `)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor*=mix(1.,.21,fabric*max(ink,binding));')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n'+(finish?.roughness??'roughnessFactor=mix(.56,.74,fabric)-.1*cord;'))
  }
  function dress(kit){
    if(!validKit(kit))throw new TypeError('Invalid leotard design')
    // A custom sweep from the pose editor can use the same pattern index.
    u.homeDesign.value=kit===homeKit
    u.clothColor.value.set(kit.body)
    u.panelColor.value.set(kit.accent)
    u.bindingColor.value.set(kit.binding)
    u.patternIndex.value=Object.keys(patterns).indexOf(kit.pattern)
  }
  dress(homeKit)
  return {mat,dress}
}
