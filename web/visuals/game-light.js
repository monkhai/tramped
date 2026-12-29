import * as T from 'three'
import gym from '../film/assets/gym.webp'
import bowl from '../film/assets/bowl.webp'
import drape from '../film/assets/drape.webp'
import timber from '../film/assets/timber.webp'
import floor from '../film/assets/floor.webp'
import gallery from '../film/assets/gallery.webp'
import officials from '../film/assets/officials.webp'
import petersburg from '../film/assets/petersburg.webp'
import {eventFloor} from '../film/competition.js'
import gear from '../film/assets/storage.bin'
import bowlSeats from '../film/assets/bowl-seats.bin'
import drapeSeats from '../film/assets/drape-seats.bin'
import timberSeats from '../film/assets/timber-seats.bin'
import {interiors,training,championship,roomType} from '../film/format.js'
import {roomLibrary} from '../film/rooms.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {venue} from '../film/hall.js'
import {firstDrop,track} from '../film/camera.js'
import {reach} from '../film/reach.js'
import {dressHardware} from '../film/hardware.js'
import {dressPads} from '../film/padding.js'
import {weaveBed} from '../film/webbing.js'
import {bedShadow} from '../film/bed-shadow.js'
import {castOnLane,footContact} from '../film/runner-shadow.js'
import {castOnCourt} from '../film/transmission.js'
import {createReflection,storageReflection} from '../film/reflection.js'
import {response,sensor} from '../film/sensor.js'
import {sunlight} from '../film/sunlight.js'
import {roomDepth} from '../film/focus.js'
import {createFootRoll} from '../film/foot-roll.js'
import {dressDouble} from '../film/double.js'
import {createTension} from '../film/tension.js'
import {appearance,bytes,shoulder} from './appearance.js'
import {probeShader} from './radiance.js'
import {lens} from './lens.js'

// Three normalizes the two screen-space tangents in perturbNormalArb.
// Divide the height difference by the distance covered in each direction
// to keep the same crease at different resolutions and camera distances.
const vinyl=`
  vec2 coverSlope(vec3 point,float height){
    vec2 spacing=vec2(length(dFdx(point)),length(dFdy(point)));
    vec2 slope=vec2(dFdx(height),dFdy(height))/max(spacing,vec2(.00001));
    // Limit the normal change where neighbouring panels meet.
    return slope*inversesqrt(1.+25.*dot(slope,slope));
  }
`
const coating=`
  {
    vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
    vec3 coat=mix(hallLight(ray,0.),hallLight(ray,1.),smoothstep(.28,.58,material.roughness));
    vec3 fresnel=EnvironmentBRDF(normal,geometryViewDir,material.specularColor,material.specularF90,material.roughness);
    outgoingLight=mix(outgoingLight,coat,fresnel);
  }
`

// Evaluate the same directional albedo as Three's environment lighting.
// The narrow lobe carries the strip lights. Multiple bounces between
// microfacets pick up diffuse light from the surrounding hall.
const steel=`
  vec3 hallSteel(vec3 ray,vec3 N,vec3 V,PhysicalMaterial metal){
    vec3 single=vec3(0.),multi=vec3(0.);
    computeMultiscattering(N,V,metal.specularColor,metal.specularF90,metal.roughness,single,multi);
    vec3 narrow=hallLight(ray,0.);
    vec3 broad=hallLight(ray,1.);
    vec3 ambient=hallLight(inverseTransformDirection(N,viewMatrix),2.);
    return mix(narrow,broad,smoothstep(.30,.50,metal.roughness))*single+ambient*multi;
  }
`

// Materials and the active arena have different lifetimes. Own the probe
// here so switching arena can dispose every old mesh and printed texture.
export async function gameLighting(athlete,{cutout=false,entry}={}){
  const loader=new T.ImageLoader()
  const art={gym,bowl,drape,timber},models={gym:gear,bowl:bowlSeats,drape:drapeSeats,timber:timberSeats}
  const {images,load,prepareRoom}=roomLibrary(
    type=>loader.loadAsync(art[type]),type=>bytes(models[type]),async()=>{
      const [people,staff]=await Promise.all([gallery,officials].map(url=>loader.loadAsync(url)))
      return {people,staff}
    },()=>loader.loadAsync(petersburg))
  // The optional still exporter mounts every venue synchronously. Games
  // request only the initial venue, then fetch other halls on selection.
  const rooms=cutout?[]:entry?[prepareRoom(entry)]:interiors.map(load)
  const [body,ground]=await Promise.all([
    appearance(athlete),cutout?null:loader.loadAsync(floor),...rooms
  ])
  images.floor=ground
  const {competition,roomOrigin,uniforms,keyPosition,rimPosition}=body
  // The floor can be constructed while the gymnast is loading. All
  // shaders are compiled after the live reflection meshes are available.
  let stored,runnerRig,court,frameView
  const reflection={
    mount(equipment,base,runway){
      stored?.dispose()
      stored=equipment&&storageReflection(equipment,base,runway)
    },
    install(shader){
      stored?.install(shader)
      mirror?.install(shader)
      solar?.court(shader)
    }
  }
  const optics=lens(null,()=>{
    body.dispose()
    stored?.dispose()
    mirror?.dispose()
    cameraResponse?.dispose()
    solar?.dispose()
  },redraw)
  const registered=new WeakSet()
  const runner=Array.from({length:13},()=>new T.Vector3())
  let joints
  function finish(root){
    root.traverse(mesh=>{
      const mat=mesh.material
      if(!mat||registered.has(mat))return
      if(!mat.isMeshBasicMaterial&&!mat.isMeshStandardMaterial)return
      registered.add(mat)
      // Keep the runway and rigid hardware at their own depths as the
      // camera moves. Transparent nylon and skin have separate masks.
      if(!cutout&&!mat.transparent)roomDepth(mat)
      if(!mat.isMeshStandardMaterial)return
      const coat=mat.metalness<.1&&mat.roughness<.86&&!mat.transparent
      const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey()
      const soles=mat.userData.footContact
      if(soles)mesh.onBeforeRender=()=>{
        for(let i=0;i<runner.length;i++)runner[i].setFromMatrixPosition(joints[i].matrixWorld)
      }
      mat.customProgramCacheKey=()=>key+'-hall-'+coat+'-'+!!soles
      mat.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer)
        if(soles)footContact(shader,runner,competition)
        Object.assign(shader.uniforms,uniforms)
        const hdr=cameraResponse.active
        const output=(coat?coating:'')+(hdr?'':shoulder)+'\n#include <opaque_fragment>\n'
        shader.fragmentShader='#define TRAMPED_HALL\n'+probeShader+
          (hdr?'':response)+vinyl+shader.fragmentShader
          .replace('#include <lights_physical_pars_fragment>','#include <lights_physical_pars_fragment>\n'+steel)
          .replace('#include <opaque_fragment>',output)
      }
    })
  }
  let solar,stage,build,feet,tension,transmission,mirror,last,cameraResponse
  function redraw(renderer,scene,camera){
    if(optics.lost||!last)return
    const {shadows,state,fitted,sample}=last
    // Keep the corrections out of all measurements. Context restoration
    // needs the same temporary geometry as the original colour pass.
    try{
      feet?.apply(state,fitted)
      build.apply(feet)
      tension?.apply(state)
      shadows?.()
      // Transparent layers for the desktop posters are composed in the
      // page. Keep coverage in alpha instead of the live shutter mask.
      if(cutout){renderer.render(scene,camera);return}
      cameraResponse.prepare(renderer)
      solar.render(renderer,scene)
      if(!competition.value){
        stored?.render(renderer,camera,runnerRig)
        mirror?.render(renderer,camera)
      }
      frameView?.(camera)
      optics.draw(renderer,scene,camera,cameraResponse,sample)
    }finally{
      tension?.restore()
      feet?.restore()
      build.restore()
    }
  }
  function balance(){
    body.balance(stage)
    if(!stage)return
    stage.fog=null
    if(cutout)stage.background=null
    else stage.background.set(competition.value?0x0e1421:0xbab8b2)
  }
  return {
    ...optics,keyPosition,track,firstDrop,reach,prepareRoom,eventFloor,
    wide:(camera,event)=>optics.wide(camera,event,court),
    get bounds(){return competition.value?championship:training},
    trampoline(trampoline){
      dressHardware(trampoline)
      dressPads(trampoline)
      weaveBed(trampoline)
      trampoline.bed.castShadow=false
      transmission=castOnCourt(trampoline.bed,keyPosition,rimPosition)
    },
    double:dressDouble,
    contact:(trampoline,rig)=>bedShadow(trampoline,rig,competition,transmission),
    room:(entry,sport)=>venue(images,optics.background,entry,sport,
      sport==='dmt'?castOnLane(()=>joints,competition,keyPosition,rimPosition):transmission,
      reflection),
    venue(group,entry){
      competition.value=entry?1:0
      court=group.userData.court
      frameView=group.userData.frameView
      roomOrigin.x=interiors.indexOf(roomType(entry))
      cameraResponse?.reset()
      finish(group)
      balance()
    },
    light(scene,rig,trampoline){
      cameraResponse=sensor(rig)
      if(!cutout)solar=sunlight(rig,roomOrigin)
      roomOrigin.y=trampoline?TRAMPOLINE.height:0
      if(!trampoline)runnerRig=rig
      joints=rig.sides.flatMap(({ankle,toe})=>[ankle,toe])
      joints.push(...rig.sides.map(side=>side.knee),rig.joints.hip,rig.joints.chest,rig.joints.head,
        ...rig.sides.flatMap(({elbow,wrist})=>[elbow,wrist]))
      build=body.fit(rig,()=>last,cameraResponse,solar)
      if(trampoline){
        finish(trampoline.root)
        tension=createTension(trampoline,rig)
        feet=createFootRoll(rig,trampoline)
        mirror=createReflection(trampoline,rig)
      }
      stage=scene
      balance()
    },
    draw(renderer,scene,camera,frame={}){
      last=frame
      redraw(renderer,scene,camera)
    }
  }
}
