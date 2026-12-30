import * as T from 'three'
import {castRig,displayRig} from './rig.js'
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
  if(typeof source==='function')return source()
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
  return data??unzlibSync(source)
}

// The game and turntable use the same surface over the measuring rig.
// Select the loader at build time so the offline games don't embed the
// original study's light fields and texture sheets behind an early return.
export const performanceAthlete=typeof __FILM_CAST__!=='undefined'&&__FILM_CAST__?
  async athlete=>castRig(athlete):studyAthlete

async function studyAthlete(athlete,view){
  const female=athlete==='female'
  const sources=[texture,female?femaleFiber:fiber]
  const maps=sources.map(()=>{
    const map=new T.Texture()
    map.format=T.RedFormat
    map.flipY=false
    map.anisotropy=4
    return map
  })
  // Compile the study materials while the images decode.
  const images=sources.map(async (url,i)=>{
    const map=maps[i]
    map.image=await new T.ImageLoader().loadAsync(url)
    map.needsUpdate=true
    view?.renderer.initTexture(map)
  })
  const light=lightData(female?femaleShading:shading)
  const ready=Promise.all([light,displayRig(athlete,{deferStudy:true})]).then(([data,rig])=>{
    shadeAthlete(rig,data,...maps)
    if(view){
      const {renderer,camera,scene}=view
      renderer.compile(rig.root,camera,scene)
    }
    return rig
  })
  const [rig]=await Promise.all([ready,...images])
  return rig
}

export function lighting(scene,renderer,exporting,offset){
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
  const flight=!offset&&!exporting&&flightShadow(key,renderer)
  if(flight)prepareRenderer(scene,renderer,key.shadow)
  offset??=new T.Vector3(3.3,4.4,2.8)
  return (position,camera,apparatus,person,changed)=>{
    key.target.position.copy(position)
    key.position.copy(position).add(offset)
    if(camera&&flight)flight(camera,apparatus,person,changed)
  }
}
