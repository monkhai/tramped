import * as T from 'three'
import {displayRig} from './rig.js'
import {shadeAthlete} from './shading.js'
import shading from './shading.bin'
import femaleShading from './female-shading.bin'
import texture from './weave.png'
import fiber from './fiber.png'
import femaleFiber from './female-fiber.png'
import {lightWidth,near,far,flightShadow,prepareRenderer} from './window-shadow.js'
import {unzlibSync} from 'three/addons/libs/fflate.module.js'

// The reference renderer and the Metal bake use the original byte arrays.
// Published pages carry a deflated stream, inline offline or cached by URL.
async function lightData(source){
  const packed=typeof __PACKED_LIGHT__!=='undefined'&&__PACKED_LIGHT__
  let data
  if(typeof source==='string'){
    const response=await fetch(source)
    if(!response.ok)throw Error('Could not load gymnast lighting')
    if(packed&&response.body&&typeof DecompressionStream!=='undefined'){
      const bytes=response.body.pipeThrough(new DecompressionStream('deflate'))
      data=new Uint8Array(await new Response(bytes).arrayBuffer())
    }else source=new Uint8Array(await response.arrayBuffer())
  }
  if(!packed)return source
  data??=unzlibSync(source)
  for(let i=1;i<data.length;i++)data[i]+=data[i-1]
  return data
}

// Both the game and the turntable render the same meshes. The simulation
// uses the unmodified measuring rig, even while this surface is flexing.
export async function performanceAthlete(athlete){
  const female=athlete==='female'
  const loader=new T.TextureLoader()
  const art=Promise.all([lightData(female?femaleShading:shading),
    loader.loadAsync(texture),loader.loadAsync(female?femaleFiber:fiber)])
  const rig=displayRig(athlete)
  const [data,...maps]=await art
  for(const map of maps){
    // These PNGs contain one 8-bit grayscale channel. All fabric and
    // skin samples read .r, including the mip chain at gameplay distance.
    map.format=T.RedFormat
    map.flipY=false
    map.anisotropy=4
  }
  shadeAthlete(rig,data,...maps)
  return rig
}

export function lighting(scene,renderer,exporting){
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  // A restored context has no cached depth, even if the pose hasn't moved.
  renderer.domElement.addEventListener('webglcontextrestored',()=>{renderer.shadowMap.needsUpdate=true})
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
  if(!exporting)prepareRenderer(scene,renderer,key.shadow)
  const offset=new T.Vector3(3.3,4.4,2.8)
  const flight=flightShadow(key,renderer)
  return (position,camera,apparatus,person,changed)=>{
    key.target.position.copy(position)
    key.position.copy(position).add(offset)
    if(camera&&!exporting)flight(camera,apparatus,person,changed)
  }
}
