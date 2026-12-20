import {createAthlete} from '../../../pose/athlete.js'
import {fitHead} from './head.js'
import {fitSock} from './feet.js'
import {fittedPose,fitArms} from './positions.js'
import {fitUpper} from './anatomy.js'
import {fitLeg} from './trousers.js'

export function displayRig(){
  const state={}
  const rig=createAthlete({
    sock:fitSock,leg:(...args)=>fitLeg(...args,state),arms:fitArms,
    body:(m,j,s)=>fitUpper(m,j,s,state)
  })
  fitHead(rig.joints.neck)
  const pose=rig.applyPose
  rig.applyPose=(p,transformsOnly=false,wrap=0)=>{
    const next=fittedPose(p,wrap)
    Object.assign(state,next)
    pose(next,transformsOnly)
    return next
  }
  rig.plantHands=(heightAt,weight)=>state.plantHands(heightAt,weight)
  return rig
}
