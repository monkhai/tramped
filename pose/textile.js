// Project the original cloth and skin grain onto the fitted mesh. Each vertex
// has a permanent position in the standing study. Lighting, pattern boundaries,
// dyes and geometry stay independent of the reference and viewing direction.
import * as T from 'three'
import {shot,angles} from './turnaround.js'
export const cardTexture={value:null}
export const useDetail={value:0}
export async function loadDetail(url,redraw){
  try{
    const sample=await new T.TextureLoader().loadAsync(url)
    sample.colorSpace=T.SRGBColorSpace
    sample.anisotropy=4
    cardTexture.value=sample
    useDetail.value=1
    redraw()
    return true
  }catch{
    return false
  }
}

const scale=shot.scale.toFixed(5)
const row=(shot.center+shot.targetY*shot.scale*Math.cos(shot.pitch)).toFixed(5)
const height=(shot.scale*Math.cos(shot.pitch)).toFixed(5)
const parallax=(shot.scale*Math.sin(shot.pitch)).toFixed(5)
const cx=i=>angles[i][2].toFixed(2)
export const sampleCard=`
  uniform sampler2D cardTexture;
  uniform float useDetail;
  varying vec3 fit,fitNormal;
  vec3 swatch(float x,float y) {
    return texture2D(cardTexture,vec2(x,887.-y)/vec2(1774.,887.)).rgb;
  }
  vec3 faceOn(float dir) {
    float cx=dir>0.?${cx(0)}:${cx(4)};
    return swatch(cx-dir*fit.z*${scale},${row}-fit.y*${height}+dir*fit.x*${parallax});
  }
  vec3 profile(){
    float side=fit.z>0.?1.:-1.;
    float cx=side>0.?${cx(2)}:${cx(5)};
    return swatch(cx+side*fit.x*${scale},${row}-fit.y*${height}+abs(fit.z)*${parallax});
  }
  float warmthAt(vec3 c){
    float skinMask=smoothstep(.055,.155,c.r-c.g)*(1.-smoothstep(.53,.738,c.g))*
      smoothstep(.162,.295,c.g/max(.01,c.r))*smoothstep(.12,.36,c.b/max(.01,c.g));
    float value=dot(c,vec3(.38,.56,.06));
    return mix(1.,clamp(value/.397,.34,1.72),skinMask*useDetail);
  }
  float silverAt(vec3 c) {
    float mask=(1.-smoothstep(.11,.195,abs(c.r-c.b)))*(1.-smoothstep(.57,.77,c.g));
    return mix(1.,clamp(dot(c,vec3(.23,.66,.11))/.383,.32,1.47),mask*useDetail);
  }
  float dyeAt(vec3 c) {
    float navy=smoothstep(.009,.035,c.b-c.r)*(1.-smoothstep(.09,.15,c.g));
    float orange=smoothstep(.25,.37,c.r-c.g)*(1.-smoothstep(.06,.14,c.b));
    return 1.+useDetail*(navy*(clamp(c.b/.079,.38,1.85)-1.)+orange*(clamp(c.r/.66,.38,1.46)-1.));
  }
`

export const armDetail=`
  float fore=smoothstep(-.56,.56,fitNormal.x);
  float outer=fitNormal.z*sign(z);
  float profileMix=smoothstep(.28,.91,outer)*smoothstep(.115,.181,az);
  vec3 sampleFront=faceOn(1.);
  vec3 sampleBack=faceOn(-1.);
  float skinDetail=mix(mix(warmthAt(sampleBack),warmthAt(sampleFront),fore),warmthAt(profile()),profileMix);
  float facingBack=1.-smoothstep(-.6,.3,fitNormal.x);
  float confidence=max(smoothstep(.24,.79,abs(fitNormal.x)),profileMix);
  float neckRegion=smoothstep(.489,.59,h);
  skinTone*=mix(1.,skinDetail,(.23+.73*confidence)*(1.-.48*neckRegion))*(1.+.11*facingBack);
  float axilla=exp(-pow(abs(h-.425+.17*(az-.188))/.073,2.))*exp(-pow(abs(az-.151)/.024,2.));
  float tendon=sin(175.*az+36.*h+sin(32.*h))*(1.-smoothstep(.016,.112,abs(h-.028)));
  float medial=1.-smoothstep(.123,.19,az);
  float innerArm=medial*smoothstep(.2,.85,limb)*exp(-pow(abs(h-.315)/.114,2.));
  skinTone*=1.-.25*axilla+.023*tendon-.16*innerArm;
  // The drawing contains stitch shadows specific to the diagonal panel.
  // Alternate designs use the procedural knit and their own seams only.
  if(patternIndex<.5){
    float surfaceDye=mix(dyeAt(sampleBack),dyeAt(sampleFront),front);
    textile*=mix(1.,surfaceDye,.66);
  }
  float sideShadow=smoothstep(.127,.169,az)*exp(-pow(abs(h-.37)/.106,2.));
  textile*=1.-.44*sideShadow;
  textile*=mix(vec3(1.06,1.01,.975),vec3(.80,.85,.61),max(ink,binding));
  float armpit=exp(-pow(abs(az-.145)/.018,2.))*exp(-pow(abs(h-.392)/.072,2.));
  float pocket=exp(-pow(abs(h-.363)/.067,2.))*exp(-pow(abs(az-.149)/.016,2.));
  skinTone*=1.-.20*armpit-.39*pocket-.065*(1.-smoothstep(-.081,.088,h));
  float shoulderTop=exp(-pow(abs(h-.545+.61*(az-.153))/.012,2.))*smoothstep(.14,.191,az);
  skinTone*=1.+.22*shoulderTop;
`

export const trouserDetail=`
  float frontD=silverAt(faceOn(1.));
  float backD=silverAt(faceOn(-1.));
  float detail=mix(backD,frontD,smoothstep(-.45,.45,front));
  // The profile view is occluded by the hand above the thigh.
  float sideMix=smoothstep(.33,.96,lateral)*smoothstep(.217,.276,h);
  detail=mix(detail,silverAt(profile()),sideMix);
  float bodyFabric=smoothstep(-.101,-.081,h)*(1.-smoothstep(.821,.85,h));
  float creaseAO=exp(-pow(abs(h-.14)/.161,2.))*max(0.,-lateral);
  diffuseColor.rgb *= mix(1.,detail,.91*bodyFabric)*(1.-.19*creaseAO);
`
