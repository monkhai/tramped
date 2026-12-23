import {CanvasTexture,SRGBColorSpace} from 'three'
import {homeKit} from '../../pose/leotard.js'
import {gym} from './catalog.js'
import {leotardArt} from './leotards.js'

// Bind-pose angle wraps around the ribs. Fold at both side seams so the
// front and back meet without a discontinuity down the spine. Coordinates
// run from shoulder to waistband, independent of pose and camera.
export const printDye=(sample,female)=>`
  if(hasPrint){
    vec2 panelUV=vec2(.5-sign(angle)*min(abs(angle),3.141593-abs(angle))/3.141593,
                      (.574-h)/.462);
    vec3 printColor=${sample}.rgb;
    ${female?`
    if(${female}){
      // Cut the championship panel between the raglan seams. Leave
      // the sleeves, neck binding and lower half on the underlying suit.
      float raglan=.139-.81*max(0.,h-.451)-az;
      float panel=smoothstep(-.002,.002,raglan)*(1.-smoothstep(.18,.68,limb));
      float coverage=panel*(1.-binding)*smoothstep(.12,.176,h);
      textile=mix(textile,printColor*(1.+.09*weave),coverage);
      waistDye=mix(waistDye,printColor,coverage);
      stones*=1.-.65*coverage;
    }else`:''}
    {
      textile*=printColor*(1.-.22*binding);
      binding=0.;
    }
  }
`

const undyed={pattern:'classic',body:'#ffffff',accent:'#ffffff',binding:'#ffffff'}

export function fitLeotard(rig){
  const {material}=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {surface}=material.userData
  const hasPrint={value:false},panelMap={value:null}
  material.userData.surface={
    ...surface,
    parameters:surface.parameters+'\nuniform sampler2D panelMap; uniform bool hasPrint;\n',
    detail:printDye('texture2D(panelMap,panelUV)',rig.female)+surface.detail
  }
  const compile=material.onBeforeCompile
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    Object.assign(shader.uniforms,{panelMap,hasPrint})
  }
  // Keep one small surface for every change, even while a run is paused.
  // The original home design stays completely procedural.
  material.addEventListener('dispose',()=>panelMap.value?.dispose())
  return entry=>{
    hasPrint.value=entry!==gym
    rig.dress(hasPrint.value?undyed:homeKit)
    if(!hasPrint.value)return
    if(!panelMap.value){
      const canvas=document.createElement('canvas')
      canvas.width=256;canvas.height=320
      const map=panelMap.value=new CanvasTexture(canvas)
      map.flipY=false
      map.colorSpace=SRGBColorSpace
    }
    leotardArt(panelMap.value.image,entry)
    panelMap.value.needsUpdate=true
  }
}
