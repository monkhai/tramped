import * as T from 'three'
import {displayRig} from './rig.js'
import {shadeAthlete} from './shading.js'
import shading from './shading.bin'
import texture from './weave.png'
import fiber from './fiber.png'
export {lighting} from './lighting.js'

// Both the game and the turntable render the same meshes. The simulation
// uses the unmodified measuring rig, even while this surface is flexing.
export async function performanceAthlete(){
  const rig=displayRig()
  const loader=new T.TextureLoader()
  const maps=await Promise.all([texture,fiber].map(url=>loader.loadAsync(url)))
  for(const map of maps){
    map.flipY=false
    map.anisotropy=4
  }
  shadeAthlete(rig,shading,...maps)
  return rig
}
