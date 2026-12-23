import * as T from 'three'
import {lightWidth,near,far} from './window-shadow.js'

export function lighting(scene,renderer,exporting,shadows=true){
  renderer.shadowMap.enabled=shadows
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const key=new T.DirectionalLight(0xfff5ed,1.85)
  key.castShadow=shadows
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
