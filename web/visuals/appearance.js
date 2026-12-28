import * as T from 'three'
import arm from './elbow.webp'
import womensArm from './womens-arm.webp'
import leg from './knee.webp'
import {complexionMap} from '../film/complexion.js'
import lighting from '../film/assets/lighting.bin'
import {eventLights,gymLights} from '../film/banks.js'
import {extendAtlas,irradiance,splitLighting} from '../film/irradiance.js'
import {bodyDepth} from '../film/body-depth.js'
import cloth from '../cast/textile.webp'
import male from '../cast/male.bin'
import female from '../cast/female.bin'
import {unpackAthlete} from '../cast/unpack.js'
import {tailor} from '../cast/material.js'
import {fitNeckline} from '../cast/neckline.js'
import {women} from '../arenas/finals.js'
import {createPalette} from '../cast/palette.js'
import {capSurface} from '../cast/scalp.js'
import {fittedPose} from './positions.js'
import {dressHair} from '../film/groom.js'
import {radiance,probeShader} from './radiance.js'
import {response} from '../film/sensor.js'

// A direct draw, including a transparent kit thumbnail, has no final
// full-screen exposure pass. Apply the colour response on the material.
export const shoulder='\n  outgoingLight=recordedColour(max(outgoingLight,vec3(0.)));\n'

// Offline pages keep room binaries packed until a hall is chosen.
// Hosted games fetch the same inputs once for both disciplines.
export async function bytes(source){
  if(typeof source==='function')return source()
  if(typeof source!=='string')return source
  const buffer=await new T.FileLoader().setResponseType('arraybuffer').loadAsync(source)
  return new Uint8Array(buffer)
}

async function lightingAtlas(){
  const {probes,field}=splitLighting(await bytes(lighting))
  const probe=await radiance(undefined,probes)
  const {data,width,height}=extendAtlas(probe,field)
  const texture=new T.DataTexture(data,width,height,T.RGBAFormat,T.HalfFloatType)
  texture.magFilter=texture.minFilter=T.LinearFilter
  texture.needsUpdate=true
  return {texture,size:probe.size}
}

// The games and the turntable share the same fitted surface, colour and
// illumination. The study loads just the light field and limb maps.
export async function appearance(athlete){
  const woman=athlete==='female'
  const [{texture,size},limb,packed,yarn,legStudy]=await Promise.all([
    lightingAtlas(),new T.ImageLoader().loadAsync(woman?womensArm:arm),
    bytes(woman?female:male),new T.ImageLoader().loadAsync(cloth),
    woman?new T.ImageLoader().loadAsync(leg):null
  ])
  const complexion={value:complexionMap(limb)},textile={value:complexionMap(yarn)}
  const legDetail={value:legStudy&&complexionMap(legStudy)}
  const keyPosition=new T.Vector3(),rimPosition=new T.Vector3()
  const competition={value:0}
  const roomOrigin=new T.Vector2()
  const uniforms={lightAtlas:{value:texture},probeSize:{value:size},competition,roomOrigin:{value:roomOrigin}}

  function balance(scene){
    const event=competition.value
    const banks=event?eventLights:gymLights
    keyPosition.fromArray(banks.key.offset)
    rimPosition.fromArray(banks.rim.offset)
    if(!scene)return
    const [key,rim]=scene.children.filter(x=>x.isDirectionalLight)
    const fill=scene.children.find(x=>x.isHemisphereLight)
    key.color.set(banks.key.colour)
    key.intensity=banks.key.intensity
    key.shadow.intensity=event?.72:.75
    rim.position.copy(rimPosition)
    rim.color.set(banks.rim.colour)
    rim.intensity=banks.rim.intensity
    fill.color.set(banks.sky)
    fill.groundColor.set(banks.ground)
    fill.intensity=banks.ambient
  }

  // The socks used by the solver stay hidden. A single dressed surface
  // owns the visible skin, socks and garments.
  function fit(rig,frame,cameraResponse,solar){
    const geometry=unpackAthlete(packed,rig.female)
    if(rig.female){
      rig.changeSuit=fitNeckline(geometry)
      rig.changeSuit(rig.eventSuit??women.gym)
    }
    const palette=createPalette(rig)
    const {material,light}=tailor(rig,palette,geometry)
    const subject=new T.Mesh(geometry,material)
    subject.name=rig.female?'Gymnast in leotard':'Gymnast in singlet'
    subject.castShadow=subject.receiveShadow=true
    subject.userData.cast=palette
    rig.castSurface=subject
    if(rig.castDriver)material.addEventListener('dispose',()=>rig.wardrobe.panelMap.value?.dispose())
    rig.root.traverse(m=>{if(m.isMesh)m.visible=false})
    rig.root.add(subject)
    // Keep slot zero stable in the vertex visibility files, irrespective
    // of which scene first attached the rig.
    rig.root.children.unshift(rig.root.children.pop())
    dressHair(rig,capSurface(geometry,rig.female))
    const seen=new Set()
    rig.root.traverseVisible(({material})=>{
      if(!material?.isMeshStandardMaterial||seen.has(material))return
      seen.add(material)
      const compile=material.onBeforeCompile,key=material.customProgramCacheKey()
      material.customProgramCacheKey=()=>key+'-hall-body'
      material.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer)
        shader.vertexShader='#define TRAMPED_HALL\n'+shader.vertexShader
        Object.assign(shader.uniforms,uniforms,{complexion,legDetail,textile})
        const hdr=cameraResponse?.active
        const mask=hdr&&!material.transparent?'gl_FragColor.a=0.;\n':''
        shader.fragmentShader='#define TRAMPED_HALL\n'+probeShader+irradiance+
          (hdr?'':response)+shader.fragmentShader.replace('#include <opaque_fragment>',
            (hdr?'':shoulder)+'\n#include <opaque_fragment>\n'+mask)
        solar?.athlete(shader)
      }
    })
    rig.root.traverseVisible(bodyDepth)
    return {
      apply(feet){
        const {fitted,state,legs}=frame?.()??{}
        const pose=legs?{...state?.pose,grab:0,cradle:0,hold:legs.grip??0,sit:0}:
          fitted??fittedPose(state?.pose??{},state?.puckWeight)
        palette.update(feet?.right,feet?.left,pose,state)
        light(pose)
      },
      restore(){}
    }
  }
  function dispose(){
    texture.dispose()
    complexion.value.dispose()
    legDetail.value?.dispose()
    textile.value.dispose()
  }
  return {competition,roomOrigin,uniforms,keyPosition,rimPosition,balance,fit,dispose}
}
