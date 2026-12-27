import {chestMark} from './team-kit.js'
import {MathUtils} from 'three'

const {smoothstep:s}=MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// Use the same elliptical section on both sides of the waist join.
export function waistSection(h){
  const fullness=1-s(h,-.047,.144)
  // Most of the extra depth below the waist is behind the hip pivot.
  // Keep the shallower front panel close to the tops of the thighs.
  const front=.096+.009*fullness,back=.074+.056*fullness
  return {
    center:(front-back)/2,
    depth:(front+back)/2,
    width:.118+.055*(1-s(h,-.038,.188))
  }
}

// The fit is in metres in the standing bind pose, before the skinning
// packets are built. Keep the skeleton, finger targets and soles intact.
export function fitFemaleUpper(mesh){
  const b=mesh.geometry.attributes.bindPoint
  for(let i=0;i<b.count;i++){
    const x=b.getX(i),h=b.getY(i),z=b.getZ(i),az=Math.abs(z)
    const arm=s(b.getW(i),.06,.84),torso=1-arm
    const waist=bell(h-.212,.107),rib=bell(h-.388,.128)
    const midriff=bell(h-.161,.068),neck=s(h,.505,.607)
    const front=s(x,.008,.096),back=s(-x,.019,.104)
    const bust=bell(h-.388+.087*az,.078)*bell(az-.059,.073)*front
    // Carry the rib cage into the lower back and ease the abdomen out
    // to meet the hip. The two pieces overlap below the natural waist.
    let depth=x*(1-.093*waist-.144*rib-.12*neck-.108*midriff)
      +.008*bust+front*(.009*bell(h-.104,.031)-.01*midriff)
      +back*(.015*bell(h-.386,.136)-.013*midriff)
    let width=az*(1-.13*waist-.148*rib-.118*neck+.087*bell(h-.092,.072))
    if(h<.176&&torso>0){
      const section=waistSection(h)
      const t=Math.atan2(width*.695,depth-.012)
      const inset=1-.14*(1-s(h,.031,.085)),ease=1-s(h,.118,.176)
      depth=MathUtils.lerp(depth,section.center+section.depth*inset*Math.cos(t),ease)
      width=MathUtils.lerp(width,section.width*inset*Math.sin(t),ease)
    }
    // The cap and upper arm follow a common axis. Keep a little width
    // across the shoulders while tapering to the elbow and the wrist.
    const cap=s(h,.252,.507),wrist=1-s(h,-.028,.056)
    const shaft=bell(h-.329,.092)
    const axis=.186-.012*shaft
    const taper=(.244+.164*cap+.073*shaft-.143*wrist+.078*bell(h-.468,.051))*s(h,-.082,-.003)
    const sleeveX=x-(x+.008*(1-wrist))*taper
    const sleeveZ=az-(az-axis)*taper-.024*cap-.005*shaft-.006*bell(h-.153,.146)+.004*bell(h-.389,.04)
    const y=h-.013*arm*cap+.012*arm*s(-h,.16,.232)
    b.setXYZ(i,depth*torso+sleeveX*arm,y,Math.sign(z)*(width*torso+sleeveZ*arm))
  }
  const mat=mesh.material
  mat.userData.surface=competitionKit(mat.userData.surface,'true')
  mat.userData.competition=true
  mat.customProgramCacheKey=()=>'competition-sleeves'
}

export const bodiceFinish=`
  float faceLight=max(0.,dot(normal,normalize(vec3(-.48,.56,.69))));
  float sideLight=max(0.,dot(normal,normalize(vec3(.68,.23,.70))));
  float pearl=pow(faceLight,18.)+.66*pow(sideLight,13.);
  float twinkle=pow(abs(sin(7.*faceLight+4.*sideLight+stonePhase)),12.);
  float footprint=max(fwidth(91.*h),fwidth(84.*z));
  twinkle=mix(twinkle,.226,smoothstep(.48,1.22,footprint));
  outgoingLight+=fabric*(vec3(.049,.069,.108)*pearl
    +vec3(.84,.94,1.)*stones*(.16+1.5*twinkle));
  outgoingLight=waistLight(outgoingLight,normal,geometryViewDir,waistDye,
    (1.-smoothstep(.112,.174,h))*(1.-smoothstep(.06,.34,limb)));
`
export const hipFinish='outgoingLight=waistLight(outgoingLight,normal,geometryViewDir,hipDye,smoothstep(.014,.075,fit.y));'

export function competitionKit(surface,female){
  return {...surface,
    opening:surface.opening+`
      if(${female}){
        opening=mix(.21,h+.017,smoothstep(.32,.74,limb));
        scoop=.558-.012*front+.025*pow(az/.074,2.)-h;
      }
    `,
    trim:`(${female} ? mix(.011,.009,smoothstep(.1,.8,limb)) : ${surface.trim})`,
    panels:surface.panels+`
      if(${female}){wrap=.1;shoulder=.1;flank=.1;}
    `,
    roughness:surface.roughness+'roughnessFactor-=fabric*(.089+.23*stones);',
    detail:surface.detail+`
      height+=fabric*(.00087*stones+.00094*photo+kitRelief);
      textile*=exp(clamp(.52*photo,-.12,.136));
    `,
    waist:`
      vec3 waistDye=vec3(0.);
      float stones=0.,stonePhase=0.,kitRelief=0.,bodyPanel=0.;
      if(${female}){
        vec3 midnight=vec3(.006,.012,.036),ice=vec3(.66,.79,.975);
        vec4 bodyPrint=competitionPrint(rest);
        float sleeve=smoothstep(.18,.68,limb);
        // A satin seam leads from the crew neck to the underarm.
        float raglan=.139-.81*max(0.,h-.451)-az;
        bodyPanel=mix(1.,smoothstep(-.002,.002,raglan),smoothstep(.30,.435,h))*(1.-sleeve);
        float band=smoothstep(-.002,.002,raglan+.019)-smoothstep(-.002,.002,raglan);
        band*=smoothstep(.36,.453,h)*(1.-smoothstep(.38,.91,limb));
        float seamLine=pinline(raglan,.0012)*smoothstep(.364,.454,h);
        // The crystals run down the outside of each forearm. Offset
        // alternating rows and leave the inside elbow free to crease.
        float shaft=exp(-pow(abs(h-.329)/.092,2.));
        float armX=x+.006+.011*shaft,armZ=az-.181+.023*shaft;
        float roll=atan(armX,armZ);
        float field=smoothstep(-.003,.047,h)*(1.-smoothstep(.175,.291,h));
        float outside=1.-smoothstep(1.22,1.84,abs(roll));
        float sleeveBeads=crystalRows(vec2(roll*3.51+.5,h*95.),field*outside);
        float compress=h-.231-.17*armX;
        float pinch=exp(-pow(abs(compress)/.037,2.))*smoothstep(-.023,.031,armX);
        float wrinkle=elbowBend*pinch*sin(395.*compress+1.7*sin(63.*armZ));
        vec3 arms=mix(vec3(.027,.047,.111),vec3(.067,.096,.17),smoothstep(.018,.513,h));
        arms*=1.-.16*wrinkle+.053*weave;
        textile=mix(arms,bodyPrint.rgb,bodyPanel);
        textile=mix(textile,midnight,band);
        stones=mix(sleeveBeads*sleeve,bodyPrint.a,bodyPanel)*(1.-binding)*(1.-band);
        stonePhase=27.*dyeNoise(floor(vec2(91.*h,84.*z)));
        textile=mix(textile,ice,.72*stones);
        // One woven Tramped crest high on the chest.
        vec2 crest=vec2((-.061-z)/.043,(.478-h)/.04)+.5;
        ${chestMark('1536.,2048.','1.-sleeve')}
        waistDye=textile;
        textile=mix(textile,midnight,binding);
        textile*=1.+.076*weave-.29*hem+.17*cord-.22*join-.26*seamLine;
        kitRelief=.00067*seamLine-.0008*wrinkle*sleeve+.00065*emblem;
      }
    `}
}
