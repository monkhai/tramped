import * as T from 'three'
import {displayRig} from './rig.js'
import {shadeAthlete} from './shading.js'
import shading from './shading.bin'
import femaleShading from './female-shading.bin'
import texture from './weave.png'
import fiber from './fiber.png'
import femaleFiber from './female-fiber.png'
import {lightWidth,near,far} from './window-shadow.js'

// Both the game and the turntable render the same meshes. The simulation
// uses the unmodified measuring rig, even while this surface is flexing.
export async function performanceAthlete(athlete){
  const rig=displayRig(athlete)
  const loader=new T.TextureLoader()
  const maps=await Promise.all([texture,rig.female?femaleFiber:fiber].map(url=>loader.loadAsync(url)))
  for(const map of maps){
    map.flipY=false
    map.anisotropy=4
  }
  shadeAthlete(rig,rig.female?femaleShading:shading,...maps)
  return rig
}

export function lighting(scene,renderer,exporting){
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
  const offset=new T.Vector3(3.3,4.4,2.8)
  return position=>{
    key.target.position.copy(position)
    key.position.copy(position).add(offset)
  }
}
