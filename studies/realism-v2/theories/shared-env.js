import * as T from 'three'
import arm from '../../../web/visuals/elbow.webp'
import womensArm from '../../../web/visuals/womens-arm.webp'
import knee from '../../../web/visuals/knee.webp'
import yarn from '../../../web/cast/textile.webp'
import male from '../../../web/cast/male.bin'
import female from '../../../web/cast/female.bin'
import lighting from '../../../web/film/assets/lighting.bin'
import {radiance} from '../../../web/visuals/radiance.js'
import {extendAtlas,splitLighting} from '../../../web/film/irradiance.js'
import {eventLights,gymLights} from '../../../web/film/banks.js'
import {complexionMap} from '../../../web/film/complexion.js'
import {interiors} from '../../../web/film/format.js'
import {gym} from '../../../web/arenas/catalog.js'
import {TRAMPOLINE} from '../../trampoline/dimensions.js'
import {createOpticalLUTs} from '../shaders/luts.js'
import {buildDeflatedMaleBody,buildUnwrinkledGeometry,unpackCastGeometry} from '../anatomy/deflate.js'
import {rebindTwistWeights} from '../anatomy/skeleton-v2.js'

const sharedAssetsKey=Symbol('Realism v2 assets')
let sharedAssets

async function loadBytes(source){
  if(typeof source==='function')return source()
  if(typeof source!=='string')return source
  const response=await fetch(source)
  if(!response.ok)throw new Error(`Failed to load ${source}: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

async function loadLighting(){
  const {probes,field}=splitLighting(await loadBytes(lighting))
  const probe=await radiance(undefined,probes)
  const {data,width,height}=extendAtlas(probe,field)
  const texture=new T.DataTexture(data,width,height,T.RGBAFormat,T.HalfFloatType)
  texture.magFilter=texture.minFilter=T.LinearFilter
  texture.needsUpdate=true
  return {texture,size:probe.size}
}

async function buildSharedAssets(){
  const images=new T.ImageLoader()
  const [lightingAtlas,maleBytes,femaleBytes,elbow,womensElbow,kneeImage,textileImage]=await Promise.all([
    loadLighting(),loadBytes(male),loadBytes(female),images.loadAsync(arm),images.loadAsync(womensArm),
    images.loadAsync(knee),images.loadAsync(yarn)
  ])
  const maleGeometry=unpackCastGeometry(maleBytes,false)
  const femaleGeometry=unpackCastGeometry(femaleBytes,true)
  const deflatedMale=buildDeflatedMaleBody(maleGeometry)
  const unwrinkledMale=buildUnwrinkledGeometry(maleGeometry,false,deflatedMale)
  const unwrinkledFemale=buildUnwrinkledGeometry(femaleGeometry,true)
  rebindTwistWeights(deflatedMale.deflatedGeometry,false)
  rebindTwistWeights(unwrinkledMale,false)
  rebindTwistWeights(unwrinkledFemale,true)
  return {
    lightingAtlas,maleBytes,femaleBytes,maleGeometry,femaleGeometry,
    deflatedMale,unwrinkledMale,unwrinkledFemale,
    complexion:{male:complexionMap(elbow),female:complexionMap(womensElbow),knee:complexionMap(kneeImage)},
    textile:complexionMap(textileImage),
    opticalLUTs:createOpticalLUTs()
  }
}

// One promise per page, even if panes are replaced or several initialize together.
export function loadSharedAssets(cache){
  if(!sharedAssets)sharedAssets=buildSharedAssets().catch(error=>{
    sharedAssets=undefined
    throw error
  })
  if(cache)cache[sharedAssetsKey]=sharedAssets
  return sharedAssets
}

// Wardrobes write positions, normals and cut attributes in place. The
// other bind data and shoulder texture are owned by the page cache.
export function cloneCastGeometry(source,tailored=false){
  const geometry=new T.BufferGeometry()
  for(const [name,attribute] of Object.entries(source.attributes)){
    const adjustable=tailored&&(name==='cut'||name==='position'||name==='normal')
    geometry.setAttribute(name,adjustable?attribute.clone():
      new T.BufferAttribute(attribute.array,attribute.itemSize,attribute.normalized))
  }
  const index=source.index
  geometry.setIndex(new T.BufferAttribute(index.array,1))
  geometry.boundingBox=source.boundingBox?.clone()??null
  geometry.boundingSphere=source.boundingSphere?.clone()??null
  geometry.userData={...source.userData}
  return geometry
}

export const lightingBanks={
  birmingham:eventLights,
  gym:gymLights,
  raking:{
    key:{offset:[.8,2.1,6.5],colour:0xffeee0,intensity:5.1},
    rim:{offset:[-3.8,.9,-4.9],colour:0xc3d9ff,intensity:1.2},
    sky:0xe4eeff,ground:0x76829e,ambient:.18
  }
}

function setHallUniforms(mode,competition,roomOrigin){
  competition.value=Number(mode==='birmingham')
  roomOrigin.value.set(interiors.indexOf(mode==='birmingham'?'bowl':'gym'),TRAMPOLINE.height)
}

export function createOpticsEnvironment(assets,athlete,mode){
  const {lightingAtlas,complexion,textile,opticalLUTs}=assets
  const competition={value:0},roomOrigin={value:new T.Vector2()}
  const env={
    lightAtlas:lightingAtlas.texture,probeSize:lightingAtlas.size,competition,roomOrigin,
    lightingMode:{value:mode},complexion:{value:complexion[athlete]},
    legDetail:{value:athlete==='female'?complexion.knee:null},
    textile:{value:textile},luts:opticalLUTs
  }
  setOpticsLighting(env,mode)
  return env
}

export function setOpticsLighting(env,mode){
  env.lightingMode.value=mode
  setHallUniforms(mode,env.competition,env.roomOrigin)
}

export function setBaselineLighting(body,mode){
  setHallUniforms(mode,body.competition,{value:body.roomOrigin})
}

function createPaneLighting(scene,renderer){
  let [key,rim]=scene.children.filter(node=>node.isDirectionalLight)
  let fill=scene.children.find(node=>node.isHemisphereLight)
  const owned=[]
  function add(light){
    scene.add(light)
    owned.push(light)
    return light
  }
  if(!key){
    key=add(new T.DirectionalLight())
    add(key.target)
    key.castShadow=true
    key.shadow.mapSize.setScalar(1024)
    Object.assign(key.shadow.camera,{left:-2,right:2,top:2,bottom:-2,near:.1,far:18})
    key.shadow.camera.updateProjectionMatrix()
    Object.assign(key.shadow,{normalBias:.0015,bias:-.00010})
    renderer.shadowMap.enabled=true
    renderer.shadowMap.type=T.PCFSoftShadowMap
  }
  rim??=add(new T.DirectionalLight())
  fill??=add(new T.HemisphereLight())
  const offset=new T.Vector3()
  const ownKey=owned.includes(key)
  return {
    set(mode){
      const banks=lightingBanks[mode]??eventLights
      key.color.setHex(banks.key.colour)
      key.intensity=banks.key.intensity
      offset.fromArray(banks.key.offset)
      key.position.copy(key.target.position).add(offset)
      key.shadow.intensity=mode==='raking'?.88:mode==='gym'?.75:.72
      rim.color.setHex(banks.rim.colour)
      rim.intensity=banks.rim.intensity
      rim.position.fromArray(banks.rim.offset)
      fill.color.setHex(banks.sky)
      fill.groundColor.setHex(banks.ground)
      fill.intensity=banks.ambient
    },
    aim(position){
      if(!ownKey)return
      key.target.position.copy(position)
      key.position.copy(position).add(offset)
    },
    dispose(){
      for(const light of owned){
        light.removeFromParent()
        if(light.isDirectionalLight)light.shadow.dispose()
      }
    }
  }
}

// Both endpoints use the same authored pose interpolation and root motion,
// independent of whether a theory has a stateful cloth or tissue solver.
export function poseFrame(a,b,alpha){
  if(a===b||alpha>=1)return b
  if(alpha<=0)return a
  const pose={}
  for(const key of Object.keys({...a.pose,...b.pose}))
    pose[key]=T.MathUtils.lerp(a.pose[key]??0,b.pose[key]??0,alpha)
  const blend=key=>a[key].map((value,index)=>T.MathUtils.lerp(value,b[key][index],alpha))
  return {
    ...(alpha<.5?a:b),pose,
    time:T.MathUtils.lerp(a.time,b.time,alpha),
    rootPos:blend('rootPos'),rootVel:blend('rootVel'),angVel:blend('angVel'),
    rootQuat:new T.Quaternion().fromArray(a.rootQuat).slerp(new T.Quaternion().fromArray(b.rootQuat),alpha).toArray(),
    contactG:T.MathUtils.lerp(a.contactG,b.contactG,alpha),
    bedY:T.MathUtils.lerp(a.bedY,b.bedY,alpha),
    flipRate:T.MathUtils.lerp(a.flipRate,b.flipRate,alpha),
    twistRate:T.MathUtils.lerp(a.twistRate,b.twistRate,alpha),
    launchImpulse:a.launchImpulse||b.launchImpulse,seek:a.seek||b.seek
  }
}

export function placeRoot(root,snapshot){
  root.position.fromArray(snapshot.rootPos)
  root.quaternion.fromArray(snapshot.rootQuat)
  root.updateWorldMatrix(true,false)
}

// Sample the GPU-skinned body through its display palette, since an ordinary
// Three.js bounding box would follow the bind pose instead of the joints.
export function createBounds(visible,pointAt,garment){
  const point=new T.Vector3(),hairBounds=new T.Box3()
  return (out=new T.Box3())=>{
    const geometry=visible.geometry
    const count=geometry.attributes.position.count
    const stride=Math.max(1,Math.floor(count/3000))
    out.makeEmpty()
    visible.updateWorldMatrix(true,false)
    for(let i=0;i<count;i+=stride){
      pointAt(geometry,i,point)
      out.expandByPoint(point.applyMatrix4(visible.matrixWorld))
    }
    const cloth=garment?.()
    if(cloth){
      cloth.updateWorldMatrix(true,false)
      const positions=cloth.geometry.attributes.position
      for(let i=0;i<positions.count;i++)
        out.expandByPoint(point.fromBufferAttribute(positions,i).applyMatrix4(cloth.matrixWorld))
    }
    const groom=visible.parent.getObjectByName('Film groom')
    if(groom){
      groom.updateWorldMatrix(true,true)
      out.union(hairBounds.setFromObject(groom))
    }
    return out
  }
}

export function releaseRig(rig){
  const resources=new Set()
  rig.root.traverse(mesh=>{
    if(!mesh.isMesh)return
    resources.add(mesh.geometry)
    for(const material of [mesh.material].flat()){
      resources.add(material)
      for(const value of Object.values(material))if(value?.isTexture)resources.add(value)
    }
  })
  resources.add(rig.wardrobe?.panelMap.value)
  rig.root.removeFromParent()
  for(const resource of resources)resource?.dispose()
}

export function createWebGLTheory(metadata,makeModel){
  const root=new T.Group()
  root.name=metadata.label
  const cachedBounds=new T.Box3(),center=new T.Vector3()
  let context,lighting,model,athlete,kit=gym,mode='birmingham',tier='parity',heatmap='none'
  let previous,current,selection=0,boundsDirty=true,drawCalls=0
  let resolution,prepared,disposed=false
  const theory={
    ...metadata,
    backend:'webgl2',
    async init(nextContext){
      if(context)theory.dispose()
      context=nextContext
      disposed=false
      kit=context.kit??kit
      mode=context.lightingMode??mode
      context.scene.add(root)
      lighting=createPaneLighting(context.scene,context.renderer)
      lighting.set(mode)
      try{
        await theory.setAthlete(context.athlete??'male')
      }catch(error){
        theory.dispose()
        throw error
      }
    },
    async setAthlete(nextAthlete){
      if(disposed||!context)return
      const request=++selection
      if(nextAthlete===athlete&&model)return
      const assets=await loadSharedAssets(context.sharedCache)
      if(request!==selection)return
      const next=await makeModel({
        assets,athlete:nextAthlete,kit,mode,tier,heatmap,resolution,renderer:context.renderer
      })
      if(request!==selection){
        next.dispose()
        return
      }
      try{
        next.setKit(kit)
        next.setLightingMode(mode)
        next.setOpticalMode(tier)
        next.setHeatmap(heatmap)
        if(resolution)next.setClothResolution?.(resolution)
        if(current)next.reset(current)
      }catch(error){
        next.dispose()
        throw error
      }
      model?.dispose()
      model=next
      athlete=nextAthlete
      root.add(model.root)
      prepared=undefined
      boundsDirty=true
      if(current)theory.prepareFrame(1)
    },
    setKit(entry){
      kit=entry??gym
      model?.setKit(kit)
      if(context?.renderer.shadowMap.enabled)context.renderer.shadowMap.needsUpdate=true
      boundsDirty=true
    },
    setLightingMode(nextMode){
      mode=nextMode
      lighting?.set(mode)
      model?.setLightingMode(mode)
      if(context?.renderer.shadowMap.enabled)context.renderer.shadowMap.needsUpdate=true
    },
    setOpticalMode(nextTier){
      tier=nextTier
      model?.setOpticalMode(tier)
    },
    setHeatmap(nextHeatmap){
      heatmap=nextHeatmap
      model?.setHeatmap(heatmap)
    },
    resetToEquilibrium(snapshot){
      previous=current=snapshot
      model?.reset(snapshot)
      prepared=undefined
      theory.prepareFrame(1)
    },
    step200Hz(snapA,snapB,dt){
      if(snapB.seek||snapA.takeId!==snapB.takeId){
        theory.resetToEquilibrium(snapB)
        return
      }
      if(!current)model?.reset(snapA)
      previous=snapA
      current=snapB
      model?.step(snapA,snapB,dt)
    },
    prepareFrame(alpha,camera){
      if(!model||!current)return
      if(prepared?.a===previous&&prepared.b===current&&prepared.alpha===alpha)return
      const snapshot=poseFrame(previous,current,alpha)
      placeRoot(root,snapshot)
      model.prepare(snapshot,alpha,camera)
      lighting.aim(root.getWorldPosition(center))
      boundsDirty=true
      prepared={a:previous,b:current,alpha}
      if(context.renderer.shadowMap.enabled)context.renderer.shadowMap.needsUpdate=true
    },
    render(renderer,scene,camera){
      const {info}=renderer
      const autoReset=info.autoReset
      if(autoReset)info.reset()
      const before=info.render.calls
      // Include the scene, shadow, and any post-processing draws submitted by
      // this pane. Delta-SSS renders the main scene within its own pass.
      info.autoReset=false
      try{
        if(model?.render)model.render(renderer,scene,camera)
        else renderer.render(scene,camera)
      }finally{
        drawCalls=info.render.calls-before
        info.autoReset=autoReset
      }
    },
    getRoot(){return root},
    getBounds(out=new T.Box3()){
      if(boundsDirty){
        if(model)model.bounds(cachedBounds)
        else cachedBounds.makeEmpty()
        boundsDirty=false
      }
      return out.copy(cachedBounds)
    },
    getTelemetry(){return {cpuUploadMs:0,...model?.telemetry?.(),drawCalls}},
    dispose(){
      disposed=true
      selection++
      model?.dispose()
      model=undefined
      lighting?.dispose()
      lighting=undefined
      root.removeFromParent()
      context=athlete=previous=current=prepared=undefined
      cachedBounds.makeEmpty()
      boundsDirty=true
      drawCalls=0
    }
  }
  if(metadata.id==='B')theory.setClothResolution=nextResolution=>{
    if(nextResolution!=='portable'&&nextResolution!=='high')throw new RangeError(nextResolution)
    resolution=nextResolution
    model?.setClothResolution?.(resolution)
    prepared=undefined
    theory.prepareFrame(1)
  }
  return theory
}
