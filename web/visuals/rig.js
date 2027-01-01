import {createAthlete} from '../../pose/athlete.js'
import pike from '../../design/poses/pike.json' with {type:'json'}
import {fitHead} from './head.js'
import {fitSock} from './feet.js'
import {fitMotion,fitArms} from './positions.js'
import {fitUpper} from './anatomy.js'
import {bindGeometry} from './buffers.js'
import {fitFemaleUpper} from './female.js'
import {pelvis} from './pelvis.js'
import {fitLeg} from './trousers.js'
import {math} from '../../engine/runtime.js'
import {bodyPackets,torsoInputs} from '../../engine/packets.js'
import {bedGrid} from '../../engine/surface.js'

function bindTorso(bind,rig,state){
  const {skin,body,bodySlots}=bodyPackets(bind)
  const job=bindGeometry(bind.geometry,body,bodySlots,skin)
  job.data[2]=body.length
  const inputs=torsoInputs(job.weights,job.data,bind.transforms,rig.joints,rig.sides,state)
  bind.draw=(_,lift,angle,curl)=>{
    if(!inputs.prepare(lift,angle,curl))return false
    job.run()
    inputs.save()
    bind.setTension()
    return true
  }
  bind.plant=(_,matrix,heightAt,weight)=>{
    const grid=bedGrid(heightAt)
    if(!grid)return false
    inputs.plant(grid,matrix,weight)
    job.runMesh()
    return true
  }
}

export function displayRig(athlete,{deferStudy=false,capture}={}){
  const female=athlete==='female'
  const state={female,capture}
  const binding=math?.bindMesh?{}:null
  const rig=createAthlete({
    sock:(...args)=>fitSock(...args,state),leg:(...args)=>fitLeg(...args,state),arms:fitArms,tailored:true,upperSpine:true,
    // Keep the one-piece waist overlap on the pelvis in deep folds.
    waistStart:female?.105:undefined,pelvis:female?pelvis:null,
    binding,deferStudy,body:(m,j,s)=>{
      if(binding)binding.geometry=m.geometry
      const deform=fitUpper(m,j,s,state,binding??capture)
      if(female)fitFemaleUpper(m)
      return deform
    }
  })
  rig.female=female
  fitHead(rig.joints.neck,female)
  fitMotion(rig,state)
  // Establish the pike contact in the saved pose, independently of
  // which frame happens to play first after a load or a scrub.
  rig.applyPose(pike)
  // Both grips now live on the hand vertices.
  state.shins=null
  if(binding)bindTorso(binding,rig,state)
  if(deferStudy)return rig
  rig.applyPose({})
  return rig
}

// The dressed body is skinned in the vertex shader. Keep the original
// pose hierarchy and fitted contact patches, without deforming another
// full set of torso, leg and hand vertices behind the visible surface.
export function castRig(athlete){
  const state={female:athlete==='female',contactOnly:true},feet=[]
  const rig=createAthlete({
    contactsOnly:true,arms:fitArms,upperSpine:true,
    sock(mesh,ankle,side){
      feet.push(fitSock(mesh,ankle,side,state))
    }
  })
  rig.female=state.female
  rig.castDriver=true
  fitMotion(rig,state,feet)
  // Establish the exact same reference transform for the hand/calf fit.
  rig.applyPose(pike)
  rig.applyPose({})
  return rig
}
