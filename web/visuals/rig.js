import {createAthlete} from '../../pose/athlete.js'
import pike from '../../design/poses/pike.json' with {type:'json'}
import {fitHead} from './head.js'
import {fitSock} from './feet.js'
import {fittedPose,fitArms} from './positions.js'
import {fitUpper} from './anatomy.js'
import {fitLeg} from './trousers.js'

export function displayRig(){
  const state={}
  const rig=createAthlete({
    sock:(...args)=>fitSock(...args,state),leg:(...args)=>fitLeg(...args,state),arms:fitArms,tailored:true,
    body:(m,j,s)=>fitUpper(m,j,s,state)
  })
  fitHead(rig.joints.neck)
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
    pose(next,transformsOnly,0,stride)
    return next
  }
  rig.plantHands=(heightAt,weight)=>state.plantHands(heightAt,weight)
  // Establish the pike contact in the saved pose, independently of
  // which frame happens to play first after a load or a scrub.
  rig.applyPose(pike)
  rig.applyPose({})
  return rig
}
