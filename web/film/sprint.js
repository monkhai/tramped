import {Euler,Vector3} from 'three'
import {acceleration,runPhase,runSpeed} from '../dmt/approach.js'
import {clamp,smooth,start} from '../dmt/course.js'

const rad=Math.PI/180
const mix=(a,b,u)=>a+(b-a)*u
const turn=(v,x,y,z,order='ZXY')=>v.applyEuler(new Euler(x*rad,y*rad,z*rad,order))

// Arena anchors the hips in X and Y but centres the rig on its measured Z.
// Roll the shoulder line just enough to keep that lateral centre unchanged.
// Only the mass above the chest pivot contributes to the difference. Use
// the segment lengths and weights from athlete.js and anatomy.js, so there
// is no second rig, mesh pass or previous-frame estimate.
const upper=.30*(.028*.44+.016+.006)
const forearm=.255*(.016*.43+.006)
const hand=.179*.006*.46
function balance(legs,near,far){
  const p=legs.pose
  const head=turn(new Vector3(.013,.28,0),p.neckSide,p.neckTwist,-p.neck).multiplyScalar(.08*.52)
  head.y+=.22*(.20*.46+.08)+.16*.10
  function arm(side,limb){
    const v=turn(new Vector3(0,-hand,0),0,0,p.wrist)
    v.y-=forearm
    turn(v,0,0,limb.elbow)
    v.y-=upper
    return turn(v,-side*p.spread,-side*p.shoulderTwist,limb.shoulder)
  }
  function moment(a,b){
    const m=head.clone().add(arm(1,a)).add(arm(-1,b))
    return turn(m,0,p.chestTwist,0)
  }
  // Express the lane's lateral axis in the rolled, untwisted chest frame.
  const axis=turn(new Vector3(0,0,1),0,-p.leanTwist,p.lean,'ZYX')
  turn(axis,-p.lumbarSide,-p.lumbarTwist,p.lumbar,'YXZ')
  turn(axis,-p.middleSide,-p.middleTwist,p.middle,'YXZ')
  turn(axis,-p.chestSide,0,p.chest,'YXZ')
  const target=axis.dot(moment(legs.near,legs.far)),m=moment(near,far)
  const a=axis.y*m.y+axis.z*m.z,b=axis.z*m.y-axis.y*m.z
  const roll=Math.asin(clamp((target-axis.x*m.x)/Math.hypot(a,b),-1,1))-Math.atan2(a,b)
  return {...p,chestSide:p.chestSide+roll/rad}
}

export function sprint(legs,g){
  if(!legs||(g.phase!=='run'&&g.phase!=='hurdle')||legs.weight!==1||legs.placement)return legs
  // End before the first blended entry. An early jump carries the last
  // swing along ordinaryHurdle's distance clock. Ease out before it starts
  // interpolating between hip and mass anchoring at 70 ms.
  const t=g.phase==='hurdle'?g.t:0
  if(t>=.07)return legs
  const x=t?g.releaseX+g.vx*t*(1-.5*t/.09):g.x
  const end=(g.window?.early??-4.4)-.24
  const weight=smooth((x-start)/.4)*smooth((end-x)/1.05)*(1-smooth(t/.07))
  if(!weight)return legs

  const pace=clamp(Math.sqrt((x-start)*2*acceleration)/runSpeed)
  const steps=2*runPhase(x)
  const phase=steps+.315+.37*smooth(1-2*steps)
  const prepare=smooth((x+7.1)/2.35),drive=smooth(t/.12)
  function swing(limb,lead){
    // Lengthen the last forward stroke while the other elbow already
    // travels back. The hands never settle together beside the thighs.
    const angle=Math.PI*(phase+(lead?-.46*prepare:1-.07*prepare))
    const shoulder=legs.pose.lean-14-(38+13*pace)*Math.cos(angle)+1.5*Math.sin(2*angle)
    // The forearm trails the upper arm by about 30 ms at full speed.
    // Keep a bent rear elbow and close the front arm towards the chest.
    const bend=Math.cos(angle-.40)
    const elbow=84.5-19*bend-5*bend*bend
    return {...limb,
      shoulder:mix(limb.shoulder,mix(shoulder,-22,drive),weight),
      elbow:mix(limb.elbow,mix(elbow,26,drive),weight)}
  }
  const near=swing(legs.near,true),far=swing(legs.far,false)
  return {...legs,near,far,pose:balance(legs,near,far)}
}
