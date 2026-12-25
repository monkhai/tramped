import {CanvasTexture,SRGBColorSpace} from 'three'
import {homeKit} from '../../pose/leotard.js'
import {gym} from './catalog.js'
import {leotardArt} from './leotards.js'
import {legSurface} from '../visuals/legs.js'

// The same coordinates continue across the bodice and both hip meshes.
// Keep the chest detail high and stretch the last rows to the leg binding.
const panel=(point,sample)=>`
    float drop=.574-${point}.y;
    vec2 panelUV=vec2(.5-panelAngle(${point})/3.141593,drop*(2.15-1.25*drop));
    vec3 printColor=${sample}.rgb;
`

export const hipPrint=sample=>`
  if(hasPrint){
    ${panel('suitPoint',sample)}
    hipDye=printColor;
  }
`

// Bind-pose angle wraps around the ribs. Fold at both side seams so the
// front and back meet without a discontinuity down the spine. Coordinates
// are independent of pose and camera.
export const printDye=(sample,female)=>`
  if(hasPrint){
    ${female?`
    if(${female}){
      ${panel('rest',sample)}
      float coverage=bodyPanel*(1.-binding);
      textile=mix(textile,printColor*(1.+.09*weave),coverage);
      waistDye=mix(waistDye,printColor,coverage);
      stones*=1.-.65*coverage;
    }else`:''}
    {
      vec2 panelUV=vec2(.5-sign(angle)*min(abs(angle),3.141593-abs(angle))/3.141593,
                        (.574-h)/.462);
      vec3 printColor=${sample}.rgb;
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
  const sample='texture2D(panelMap,panelUV)'
  material.userData.surface={...surface,detail:printDye(sample,rig.female)+surface.detail}
  function bindPanel(target){
    const compile=target.onBeforeCompile,key=target.customProgramCacheKey()
    target.customProgramCacheKey=()=>key+'-wardrobe'
    target.onBeforeCompile=function(shader,renderer){
      compile.call(this,shader,renderer)
      shader.fragmentShader='uniform sampler2D panelMap; uniform bool hasPrint;\n'+shader.fragmentShader
      Object.assign(shader.uniforms,{panelMap,hasPrint})
    }
  }
  bindPanel(material)
  if(rig.female)for(const mesh of rig.root.getObjectsByProperty('isMesh',true)){
    if(!mesh.material.userData.leotard)continue
    mesh.material.userData.threads=legSurface(hipPrint(sample))
    bindPanel(mesh.material)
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
