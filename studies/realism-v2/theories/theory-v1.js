import {appearance} from '../../../web/visuals/appearance.js'
import {castRig} from '../../../web/visuals/rig.js'
import {fitLeotard} from '../../../web/arenas/fabric.js'
import {cloneCastGeometry,createBounds,createWebGLTheory,releaseRig,setBaselineLighting} from './shared-env.js'

async function createBaseline({assets,athlete,kit}){
  const rig=castRig(athlete)
  try{
    const female=rig.female
    const limb=assets.complexion[athlete],leg=female?assets.complexion.knee:null
    const source=female?assets.femaleGeometry:assets.maleGeometry
    // The study build supplies these resources to the shipped factory.
    // Its original fitting, palette, dress, hair and shadow code all run.
    const body=await appearance(athlete,{
      inputs:[assets.lightingAtlas,limb.image,female?assets.femaleBytes:assets.maleBytes,
        assets.textile.image,leg?.image],
      complexion:{value:limb},legDetail:{value:leg},textile:{value:assets.textile},
      geometry:()=>cloneCastGeometry(source,female)
    })
    let frame
    const dress=fitLeotard(rig)
    const fitted=body.fit(rig,()=>frame)
    dress(kit)
    const surface=rig.castSurface
    return {
      root:rig.root,
      setKit:dress,
      setLightingMode(mode){setBaselineLighting(body,mode)},
      setOpticalMode(){},
      setHeatmap(){},
      reset(){},
      step(){},
      prepare(snapshot){
        frame={state:snapshot,fitted:rig.applyPose(snapshot.pose)}
        fitted.apply()
      },
      bounds:createBounds(surface,surface.userData.cast.point),
      dispose(){releaseRig(rig)}
    }
  }catch(error){
    releaseRig(rig)
    throw error
  }
}

export function createTheoryV1(){
  return createWebGLTheory({id:'v1',label:'Shipped Realism v1',shortLabel:'v1'},createBaseline)
}
