import * as T from 'three'
import {castRig,displayRig} from './rig.js'
import {shadeAthlete} from './shading.js'
import shading from './shading.bin'
import femaleShading from './female-shading.bin'
import texture from './weave.png'
import fiber from './fiber.png'
import femaleFiber from './female-fiber.png'
import {lightWidth,near,far} from './window-shadow.js'

// Original study tools can supply bytes or a path to the light field.
async function lightData(source){
  if(typeof source==='function')return source()
  if(typeof source!=='string')return source
  const response=await fetch(source)
  if(!response.ok)throw Error('Could not load gymnast lighting')
  return new Uint8Array(await response.arrayBuffer())
}

// The game and turntable use the same surface over the measuring rig.
// Select the loader at build time so the offline games don't embed the
// original study's light fields and texture sheets behind an early return.
export const performanceAthlete=typeof __FILM_CAST__!=='undefined'&&__FILM_CAST__?
  async athlete=>castRig(athlete):studyAthlete

async function studyAthlete(athlete){
  const female=athlete==='female'
  const loader=new T.TextureLoader()
  const art=Promise.all([lightData(female?femaleShading:shading),
    loader.loadAsync(texture),loader.loadAsync(female?femaleFiber:fiber)])
  const rig=displayRig(athlete)
  const [data,...maps]=await art
  for(const map of maps){
    map.flipY=false
    map.anisotropy=4
  }
  shadeAthlete(rig,data,...maps)
  return rig
}

export function lighting(scene,renderer,exporting,offset=new T.Vector3(3.3,4.4,2.8)){
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const key=new T.DirectionalLight(0xfff5ed,1.85)
  key.castShadow=true
  key.shadow.mapSize.setScalar(exporting?2048:1024)
  const half=lightWidth/2
  Object.assign(key.shadow.camera,{left:-half,right:half,top:half,bottom:-half,near,far})
  key.shadow.camera.updateProjectionMatrix()
  Object.assign(key.shadow,{normalBias:.0015,bias:-.00010,intensity:.64})
  const rim=new T.DirectionalLight(0xfff3eb,1.10)
  rim.position.set(-3,4,-3)
  const fill=new T.HemisphereLight(0xfffaf6,0xffebe4,2.1)
  scene.add(key,key.target,rim,fill)
  return position=>{
    key.target.position.copy(position)
    key.position.copy(position).add(offset)
  }
}
