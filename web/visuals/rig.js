import {createAthlete} from '../../pose/athlete.js'
import pike from '../../design/poses/pike.json' with {type:'json'}
import {fitHead} from './head.js'
import {fitSock} from './feet.js'
import {fittedPose,fitArms} from './positions.js'
import {fitUpper} from './anatomy.js'
import {fitFemaleUpper} from './female.js'
import {pelvis} from './pelvis.js'
import {fitLeg} from './trousers.js'
import {math} from '../../engine/runtime.js'
import {bodyPackets,torsoInputs} from '../../engine/packets.js'
import {bedGrid} from '../../engine/surface.js'

function bindTorso(bind,rig,state){
  const {skin,body}=bodyPackets(bind)
  const n=bind.weights.length
  const job=math.bindMesh(body,3*n+140,skin)
  job.data[2]=body.length
  const inputs=torsoInputs(job.weights,job.data,bind.transforms,rig.joints,rig.sides,state)
  const points=job.floats(0,n*3)
  bind.draw=(xyz,lift,angle,curl)=>{
    if(!inputs.prepare(lift,angle,curl))return false
    job.run()
    xyz.set(points)
    inputs.save()
    bind.setTension()
    return true
  }
  bind.plant=(xyz,matrix,heightAt,weight)=>{
    const grid=bedGrid(heightAt)
    if(!grid)return false
    inputs.plant(grid,matrix,weight)
    points.set(xyz)
    job.runMesh()
    xyz.set(points)
    return true
  }
}

export function displayRig(athlete){
  const female=athlete==='female'
  const state={female}
  const binding=math?.bindMesh?{}:null
  const rig=createAthlete({
    sock:(...args)=>fitSock(...args,state),leg:(...args)=>fitLeg(...args,state),arms:fitArms,tailored:true,
    // Keep the one-piece waist overlap on the pelvis in deep folds.
    waistStart:female?.105:undefined,pelvis:female?pelvis:null,
    binding,body:(m,j,s)=>{
      const deform=fitUpper(m,j,s,state,binding)
      if(female)fitFemaleUpper(m)
      return deform
    }
  })
  rig.female=female
  fitHead(rig.joints.neck,female)
  poseDriver(rig,state)
  rig.plantHands=(heightAt,weight)=>state.plantHands(heightAt,weight)
  // Establish the pike contact in the saved pose, independently of
  // which frame happens to play first after a load or a scrub.
  rig.applyPose(pike)
  if(binding)bindTorso(binding,rig,state)
  rig.applyPose({})
  return rig
}

// The dressed body is skinned in the vertex shader. Keep the original
// pose hierarchy and fitted contact patches, without deforming another
// full set of torso, leg and hand vertices behind the visible surface.
export function castRig(athlete){
  const state={female:athlete==='female'},feet=[]
  const rig=createAthlete({
    contactsOnly:true,arms:fitArms,
    sock(mesh,ankle,side){
      feet.push(fitSock(mesh,ankle,side,state))
    }
  })
  rig.female=state.female
  rig.castDriver=true
  poseDriver(rig,state,feet)
  // Establish the exact same reference transform for the hand/calf fit.
  rig.applyPose(pike)
  rig.applyPose({})
  return rig
}

function poseDriver(rig,state,feet){
  const neckHeight=rig.joints.neck.position.y
  const pose=rig.applyPose
  rig.applyPose=(p,transformsOnly=false,wrap=0,stride=null)=>{
    // The run and the landing solve each leg independently. A deeply
    // bent supporting knee must never trigger the airborne tuck fit.
    const next=stride?{...p,hold:0,grab:0,cradle:0,reach:0,sit:0}:fittedPose(p,wrap)
    Object.assign(state,next)
    state.planted=stride?.hipY!==undefined
    // Flexion brings the base of the skull closer to the shoulders as
    // the neck curves. A single rigid pivot leaves a gap under the jaw.
    rig.joints.neck.position.y=neckHeight-.025*next.grab
    // A loose running fist uses the fitted fingers, leaving both arms free.
    if(stride?.grip)state.hold=stride.grip
    pose(next,transformsOnly,0,stride)
    if(!transformsOnly&&feet)for(const update of feet)update()
    return next
  }
}
