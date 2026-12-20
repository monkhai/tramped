import * as T from 'three'
import {displayRig} from './rig.js'
import {shadeAthlete} from './shading.js'
import shading from './shading.bin'
import {loadDetail} from '../../../pose/textile.js'
import card from '../../../design/concepts/character-card.png'

// Both the game and the turntable render the same meshes. The simulation
// uses the unmodified measuring rig, even while this surface is flexing.
export async function performanceAthlete(){
  const rig=displayRig()
  shadeAthlete(rig,shading)
  if(!await loadDetail(card,()=>{}))throw Error('Could not load athlete fabric')
  return rig
}

export function lighting(scene,renderer,exporting){
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const key=new T.DirectionalLight(0xfff5ed,1.85)
  key.castShadow=true
  key.shadow.mapSize.setScalar(exporting?2048:1024)
  Object.assign(key.shadow.camera,{left:-1.45,right:1.45,top:1.45,bottom:-1.45,near:.25,far:11})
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
