import * as T from 'three'
import {castRig} from '../../../web/visuals/rig.js'
import {fitLeotard} from '../../../web/arenas/fabric.js'
import {fitNeckline} from '../../../web/cast/neckline.js'
import {capSurface} from '../../../web/cast/scalp.js'
import {dressHair} from '../../../web/film/groom.js'
import {bodyDepth} from '../../../web/film/body-depth.js'
import {createDisplayRigV2} from '../anatomy/skeleton-v2.js'
import {createMuscleSystem} from '../anatomy/muscles.js'
import {createBodyMaterialV2,createClothMaterialV2,upgradeHairV2} from '../shaders/optics.js'
import {cloneCastGeometry,createBounds,createOpticsEnvironment,createWebGLTheory,releaseRig,setOpticsLighting} from './shared-env.js'

function copyCapsules(source,target){
  for(let i=0;i<source.length;i++){
    const {id,a,b,r0,r1}=source[i]
    const copy=target[i]??={id,a:new T.Vector3(),b:new T.Vector3(),r0:0,r1:0}
    copy.a.copy(a)
    copy.b.copy(b)
    copy.r0=r0
    copy.r1=r1
  }
  target.length=source.length
}

function createCapsuleLayer(root){
  const sides=8
  const ringCount=6
  const lines=ringCount*sides+(ringCount-1)*sides
  const stride=6*lines
  const geometry=new T.BufferGeometry()
  const material=new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.88,depthTest:false,depthWrite:false})
  const buffer=new Float32Array((24+32)*stride)
  const position=new T.BufferAttribute(buffer,3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',position)
  const colors=new Float32Array(buffer.length)
  const bodyColor=new T.Color(0x48edff),handColor=new T.Color(0xffb45b)
  for(let i=0;i<colors.length;i+=3)(i<24*stride?bodyColor:handColor).toArray(colors,i)
  geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  const mesh=new T.LineSegments(geometry,material)
  mesh.name='Body and digit capsule wireframes'
  mesh.visible=false
  mesh.frustumCulled=false
  mesh.renderOrder=20
  root.add(mesh)
  const axis=new T.Vector3(),helper=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3()
  const center=new T.Vector3()
  const rings=Array.from({length:ringCount},()=>Array.from({length:sides},()=>new T.Vector3()))
  let cursor=0
  function line(a,b){
    a.toArray(buffer,cursor)
    b.toArray(buffer,cursor+3)
    cursor+=6
  }
  function draw({a,b,r0,r1}){
    axis.subVectors(b,a).normalize()
    if(axis.lengthSq()===0)axis.set(0,1,0)
    helper.set(0,Math.abs(axis.y)>.9?0:1,Math.abs(axis.y)>.9?1:0)
    u.crossVectors(axis,helper).normalize()
    v.crossVectors(axis,u)
    for(let i=0;i<ringCount;i++){
      const first=i<3
      const latitude=(first?2-i:i-3)*Math.PI/4
      const radius=first?r0:r1
      center.copy(first?a:b).addScaledVector(axis,(first?-1:1)*radius*Math.sin(latitude))
      for(let j=0;j<sides;j++){
        const azimuth=j*2*Math.PI/sides
        const span=radius*Math.cos(latitude)
        rings[i][j].copy(center).addScaledVector(u,span*Math.cos(azimuth))
          .addScaledVector(v,span*Math.sin(azimuth))
      }
    }
    for(let i=0;i<ringCount;i++)for(let j=0;j<sides;j++){
      line(rings[i][j],rings[i][(j+1)%sides])
      if(i>0)line(rings[i-1][j],rings[i][j])
    }
  }
  return {
    update(capsules,hands){
      if(!mesh.visible)return
      cursor=0
      for(const capsule of capsules)draw(capsule)
      for(const capsule of hands)draw(capsule)
      geometry.setDrawRange(0,cursor/3)
      position.needsUpdate=true
    },
    show(visible){mesh.visible=visible},
    dispose(){
      mesh.removeFromParent()
      material.dispose()
      geometry.dispose()
    }
  }
}

export function createAnatomyModel(context,config={}){
  const {assets,athlete,kit,mode,renderer}=context
  let {tier,heatmap}=context
  const rig=castRig(athlete)
  const female=rig.female,split=!!config.createSolver
  const hasCloth=split&&!female
  const env=createOpticsEnvironment(assets,athlete,mode)
  const muscle=createMuscleSystem(female)
  const palette=createDisplayRigV2(rig)
  const source=female?assets.unwrinkledFemale:hasCloth?assets.deflatedMale.deflatedGeometry:assets.unwrinkledMale
  const geometry=cloneCastGeometry(source,female)
  if(hasCloth){
    // Keep the cached topology for cloth fitting and the full vertex buffers
    // for posed bounds. Each pane owns only its render index attribute.
    const {underTrouserIndex}=source.userData
    geometry.setIndex(new T.BufferAttribute(underTrouserIndex.array,1))
  }
  const sculpt=!!config.contactFolding
  const options={
    tier,useMuscles:true,usePsd:true,useContactFolding:sculpt,useSkinSliding:sculpt,
    usePathBStrain:true,hideTrousers:hasCloth,heatmapMode:heatmap,muscles:muscle,
    capsulesUniform:palette.capsulesUniform
  }
  let body,hair,layer,cloth,pass,passRoot,equilibrium,fitted,previousClothPose
  let cpuPoseMs=0,cpuMuscleMs=0,cpuUploadMs=0
  let clothResolution=context.resolution??config.resolution
  const makeEndpoint=()=>({capsules:[],hands:[],bones:new Float32Array(palette.uniform.value.length)})
  let endpointA=hasCloth?makeEndpoint():null,endpointB=hasCloth?makeEndpoint():null
  const surface=new T.Mesh(geometry,null)
  surface.name=female?'Anatomical gymnast in leotard':'Anatomical gymnast in singlet'
  surface.castShadow=surface.receiveShadow=true

  function releaseCloth(resource){
    if(!resource)return
    resource.solver.dispose?.()
    resource.mesh.removeFromParent()
    resource.mesh.geometry.dispose()
    if(resource.optics.dispose)resource.optics.dispose()
    else resource.optics.material.dispose()
  }
  function dispose(){
    pass?.dispose()
    if(passRoot)delete passRoot.userData.getPosedBounds
    layer?.dispose()
    releaseCloth(cloth)
    hair?.dispose?.()
    surface.removeFromParent()
    if(body?.dispose)body.dispose()
    else body?.material.dispose()
    geometry.dispose()
    releaseRig(rig)
  }

  function pose(snapshot){
    const start=performance.now()
    fitted=rig.applyPose(snapshot.pose)
    palette.update(null,fitted,snapshot,muscle.getCapsuleRadiusDeltas())
    body.updateLight(fitted)
    cpuPoseMs+=performance.now()-start
  }
  function collect(endpoint){
    copyCapsules(palette.capsules,endpoint.capsules)
    copyCapsules(palette.handCapsules,endpoint.hands)
    endpoint.bones.set(palette.uniform.value)
  }
  function withClothPose(snapshot){
    const {grab,cradle,hold,sit}=fitted
    return {...snapshot,pose:{...snapshot.pose,grab,cradle,hold,sit}}
  }
  function settle(resource,snapshot){
    const next=withClothPose(snapshot)
    resource.solver.resetToEquilibrium(next,palette.capsules,palette.handCapsules,undefined,palette.uniform.value)
    resource.solver.syncToGeometry(1)
    collect(endpointA)
    previousClothPose=next.pose
  }
  function replaceCloth(resolution){
    if(!hasCloth||cloth?.resolution===resolution)return
    const asset=config.buildTrouserMesh(assets.deflatedMale,{resolution})
    let optics,solver
    try{
      optics=createClothMaterialV2(env,{tier,heatmapMode:heatmap,garment:'trousers',
        capsulesUniform:palette.capsulesUniform})
      solver=config.createSolver(asset,renderer)
      const mesh=new T.Mesh(asset.geometry,optics.material)
      mesh.name=resolution==='high'?'High-resolution simulation trousers':'Portable simulation trousers'
      mesh.castShadow=mesh.receiveShadow=true
      mesh.frustumCulled=false
      const next={mesh,solver,optics,resolution}
      if(equilibrium){
        pose(equilibrium)
        settle(next,equilibrium)
      }
      releaseCloth(cloth)
      cloth=next
      rig.root.add(mesh)
    }catch(error){
      solver?.dispose?.()
      if(optics?.dispose)optics.dispose()
      else optics?.material.dispose()
      asset.geometry.dispose()
      throw error
    }
  }

  try{
    // fitLeotard retains the shipped wardrobe and panel UVs.
    if(female)rig.changeSuit=fitNeckline(geometry)
    const dress=fitLeotard(rig)
    dress(kit)
    body=createBodyMaterialV2(rig,palette,geometry,env,options)
    surface.material=body.material
    surface.userData.cast={point:palette.samplePoint}
    rig.castSurface=surface
    rig.root.traverse(node=>{if(node.isMesh)node.visible=false})
    rig.root.add(surface)
    dressHair(rig,capSurface(geometry,female))
    hair=upgradeHairV2(rig,env,{tier})
    bodyDepth(surface)
    if(split)layer=createCapsuleLayer(rig.root)
    replaceCloth(clothResolution)
    pose({pose:{}})
    const bounds=createBounds(surface,palette.samplePoint,()=>cloth?.mesh)
    const model={
      root:rig.root,
      setKit:dress,
      setLightingMode(nextMode){
        setOpticsLighting(env,nextMode)
        body.setLightingMode?.(nextMode)
        cloth?.optics.setLightingMode?.(nextMode)
        hair.setLightingMode?.(nextMode)
      },
      setOpticalMode(nextTier){
        tier=nextTier
        body.setOpticalMode(tier)
        cloth?.optics.setOpticalMode(tier)
        hair.setOpticalMode(tier)
      },
      setHeatmap(nextHeatmap){
        heatmap=nextHeatmap
        body.setHeatmap(heatmap)
        cloth?.optics.setHeatmap(heatmap)
        layer?.show(heatmap==='capsules')
        layer?.update(palette.capsules,palette.handCapsules)
      },
      setClothResolution(resolution){
        if(clothResolution===resolution)return
        replaceCloth(resolution)
        clothResolution=resolution
      },
      reset(snapshot){
        cpuPoseMs=cpuMuscleMs=0
        muscle.reset(snapshot)
        hair.reset(snapshot)
        pose(snapshot)
        if(cloth)settle(cloth,snapshot)
        equilibrium=snapshot
      },
      step(snapA,snapB,dt){
        cpuPoseMs=0
        const start=performance.now()
        muscle.step200Hz(snapB,dt)
        if(split)hair.step200Hz(snapB,dt)
        cpuMuscleMs=performance.now()-start
        pose(snapB)
        if(cloth){
          collect(endpointB)
          const next=withClothPose(snapB)
          cloth.solver.step200Hz({...snapA,pose:previousClothPose??snapA.pose},next,
            endpointA.capsules,endpointB.capsules,endpointA.hands,endpointB.hands,endpointA.bones,endpointB.bones)
          previousClothPose=next.pose
          const swap=endpointA
          endpointA=endpointB
          endpointB=swap
        }
        equilibrium=snapB
      },
      prepare(snapshot,alpha){
        pose(snapshot)
        if(cloth){
          const start=performance.now()
          cloth.solver.syncToGeometry(alpha)
          cpuUploadMs=performance.now()-start
        }
        hair.syncToUniforms(alpha)
        layer?.update(palette.capsules,palette.handCapsules)
      },
      bounds,
      telemetry(){
        const sim=cloth?.solver.getTelemetry()
        return {
          ...muscle.getTelemetry(),...sim,cpuPoseMs,cpuMuscleMs,cpuUploadMs,cpuClothMs:sim?.clothMs??0,
          clothVerts:cloth?.mesh.geometry.attributes.position.count??0,
          backendUsed:sim?.backendUsed??cloth?.solver.backendUsed??(cloth?'cpu-xpbd':undefined),
          sssActive:tier==='hero'&&(pass?.sssActive??false),sssMs:tier==='hero'?pass?.lastMs??0:0
        }
      },
      dispose
    }
    if(config.createPass){
      model.render=(activeRenderer,scene,camera)=>{
        if(tier==='hero'){
          if(!pass){
            pass=config.createPass(activeRenderer)
            // The extraction pass hides other top-level scene objects.
            passRoot=rig.root.parent??rig.root
            passRoot.userData.getPosedBounds=bounds
          }
          pass.render(scene,camera,passRoot,[surface],heatmap==='sss')
        }else activeRenderer.render(scene,camera)
      }
    }
    return model
  }catch(error){
    dispose()
    throw error
  }
}

export function createTheoryA(){
  return createWebGLTheory({id:'A',label:'Zero-Sim GPU Anatomy & Strain',shortLabel:'A'},createAnatomyModel)
}
