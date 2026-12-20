import {poses,Flight} from '../flight.js'
import {seatPose} from '../spring-flight.js'
import {drops} from '../drops.js'
import {stance} from '../../../pose/stance.js'
import {fittedPose} from './positions.js'

export const names={tuck:'Tuck',pike:'Pike',straight:'Straight',puck:'Puck',twist:'Straight twist',
  takeoff:'Takeoff',front:'Front drop',back:'Back drop',seat:'Seat drop',standing:'Standing'}
export const angles=[0,45,90,135,180,225,270,315]
export const degrees=n=>((Math.round(n)%360)+360)%360
export function stillPose(name){
  if(name==='standing')return stance
  if(name==='seat')return seatPose
  if(name==='twist'){
    const g=new Flight({},()=>1)
    g.basePose=poses.straight
    g.wrapArms(1,0)
    return g.pose
  }
  return drops[name]?.touch??poses[name]
}

// Only the camera reference is levelled. The free-play model uses the
// original flight orientation and the complete bone lengths.
export function setStill(pivot,rig,name){
  if(!Object.hasOwn(names,name))throw RangeError(name)
  pivot.rotation.set(0,0,0)
  pivot.updateMatrixWorld(true)
  const p=stillPose(name)
  rig.applyPose(p,false,name==='puck'?1:0)
  if(name==='pike')pivot.rotation.z=(90-fittedPose(p).hip)*Math.PI/180
  if(name==='front'||name==='back')pivot.rotation.z=(name==='front'?-1:1)*Math.PI/2
  pivot.updateMatrixWorld(true)
}
