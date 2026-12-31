import {MathUtils} from 'three'
import {poses,signed} from '../flight.js'
import {seatPose as seat} from '../spring-flight.js'
import {seatReach} from '../spring-bed.js'
import {blendTime} from '../release-flight.js'
import {seatAmount} from './positions.js'

const {smoothstep:ease,lerp,clamp,radToDeg}=MathUtils
// Support the width of the seated pelvis. On the shoulders of a dip the
// highest point is often a few centimetres behind one sit bone.
function seatLevel(x,heightAt){
  let y=heightAt(x,0)
  for(const dx of [-.064,0,.064])for(const z of [-.072,.072])
    y=Math.max(y,heightAt(x+dx,z))
  return y
}

// Resting outlines measured from the hip pivot. A sharply cupped bed
// may reach the point of a sock before the heel, even with knees bent.
const foot=[[.892,.002,.069],[.915,.010,.072],[1.024,.048,.073],[1.063,.052,.073],[1.089,.059,.079]]
const blend=(a,b,w)=>{
  const p={}
  for(const key in b)p[key]=lerp(a[key]??b[key],b[key],w)
  return p
}

// The controller can retain a seated scoring pose for the entire next
// flight. Resolve the visible recovery before saving each frame. Otherwise
// the first sample of the next landing blends from seated at full height.
export function seatRecovery(state){
  const {phase,action,pose}=state
  if(state.liftoffSupport!=='seat'||phase!=='air'||
    !(action==='drop'||state.curve?.pose===seat&&action==='straight'))return
  const open=ease(state.t,.015,.34)
  const p=blend(seat,poses.straight,Math.max(open,1-pose.hip/seat.hip))
  p.seatTouch=1-open
  p.spread+=21*Math.sin(Math.PI*open)
  return p
}

// A seat drop uses the pike key. Keep the full calf grip during flight,
// then open the trunk, let the arms pass outside the legs, and extend the
// wrists before the webbing arrives. The scoring pose is never modified.
export function seatApproach(state){
  if(state.phase==='bed'){
    if((state.stroke?.support??state.support)!=='seat')return 0
    const start=state.stroke?.foldStart
    return start==null?1:ease(state.total-start,0,blendTime)
  }
  if(state.phase!=='air'||state.v>=0||state.turns?.length||
    state.activeShape!=='pike'&&state.nextShape!=='pike')return 0
  // Use the pelvis clearance. During an opening the collision ellipsoid
  // can already extend down to the toes while the legs are still raised.
  const gap=Math.max(0,state.airY-seatReach(state.angle,state.formDirection))
  const time=2*gap/(Math.sqrt(state.v**2+19.6*gap)-state.v)
  const facing=Math.abs(radToDeg(signed(state.angle+state.spin*time)))
  const entering=state.activeShape!=='pike'
  const keep=state.nextShape==='pike'||state.openingToSeat
  const weight=entering?ease(state.blendElapsed,0,blendTime):
    keep?1:1-ease(state.blendElapsed,0,blendTime*.65)
  return weight*(1-ease(time,.032,.25))*(1-ease(facing,23,46))
}

// The entry forecast also needs the airborne part of a seat reach.
// Defer the palm and heel fit until we have the rendered sheet.
export function seatPosture(pose,sit,load=0){
  const p=blend(pose,seat,sit)
  p.hip+=8*load;p.knee+=7*load;p.lean+=6*load;p.elbow+=16*load
  p.seatTouch=lerp(seatAmount(pose),1,sit)
  return p
}

export function seatView(state,heightAt){
  const {pose}=state
  if(!state.surface||state.fall)return pose
  const sit=state.seatWeight??seatApproach(state)
  if(sit>0){
    // The cloth can already be under the pelvis while the controller
    // is still confirming contact. Bend with the same sheet on approach.
    const load=ease(state.depth,0,.93)*sit*(1-ease(state.clearance,.015,.29))
    const p=seatPosture(pose,sit,load)
    // At liftoff the compression and sheet slope fade out, while the
    // seated pose itself carries on into the much longer recovery.
    const exiting=state.phase==='air'&&state.liftoffSupport==='seat'&&state.v>0
    if(!exiting)p.spread+=25*Math.sin(Math.PI*sit)
    // The seat sits just behind the mass centre. As the webbing cups
    // upwards, lift the heels by the slope seen along the actual legs.
    const forward=Math.cos(state.yaw)
    const hipX=state.x-(.102+.023*load)*forward+.22*Math.sin(state.angle)
    const hit=seatLevel(hipX,heightAt)
    let pitch=-Math.PI/2
    for(const [reach,rest,rise] of foot){
      const x=hipX+reach*forward
      const y=Math.max(heightAt(x,-.045),heightAt(x,.045))
      pitch=Math.max(pitch,Math.atan2(y-hit-rest-rise*load+.003,reach))
    }
    p.bedSlope=clamp(radToDeg(pitch-signed(state.angle)*forward),-15,28)*
      (1-ease(Math.max(0,state.clearance),.015,.29))*(exiting?sit:1)
    return p
  }
  // Raw, unbuffered callers still need the airborne recovery. A frame
  // with an explicit seat weight has already applied it at both endpoints.
  return pose.seatTouch===undefined?seatRecovery(state)??pose:pose
}

// The hand heels and the seat belong to the same support plane, even
// when the two palms sit on slightly different parts of the depression.
export function seatSupport(state,joints,heightAt,sit,normalY){
  if(!sit||!state.surface||state.fall)return {height:normalY,plant:0}
  const m=joints.hip.matrixWorld.elements
  const sheet=seatLevel(state.x+m[12],heightAt)
  // Until the legs are clear, the low point of the hull may still be
  // a sock. Do not use its zero gap to plant a pelvis still in the air.
  const pelvis=state.airY-seatReach(state.angle,Math.cos(state.yaw)>=0?1:-1)
  const gap=Math.max(0,state.clearance,state.seatWeight===undefined?0:pelvis-sheet)
  const level=sheet+.11-m[13]+gap
  const support=sit*(1-ease(gap,.01,.58))
  const plant=sit*(1-ease(gap,.001,.09))
  return {height:lerp(normalY,level,support),plant}
}
