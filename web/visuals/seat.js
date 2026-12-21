import {MathUtils} from 'three'
import {poses,signed} from '../flight.js'
import {seatPose as seat} from '../spring-flight.js'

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
  for(const key in a)p[key]=lerp(a[key],b[key],w)
  return p
}

// A seat drop uses the pike key. Keep the full calf grip during flight,
// then open the trunk, let the arms pass outside the legs, and extend the
// wrists before the webbing arrives. The scoring pose is never modified.
export function seatView(state,heightAt){
  const {pose,phase,support,action}=state
  if(!state.surface||state.fall)return pose
  let sit=0,load=0
  const onBed=phase==='bed'
  if(onBed&&support==='seat'){
    sit=1
    load=ease(state.depth,0,.93)
  }else if(!onBed&&phase==='air'&&state.v<0&&
    (state.activeShape==='pike'||state.nextShape==='pike')&&!state.turns?.length){
    const gap=Math.max(0,state.clearance)
    const time=2*gap/(Math.sqrt(state.v**2+19.6*gap)-state.v)
    const facing=Math.abs(radToDeg(signed(state.angle+state.spin*time)))
    sit=(1-ease(time,.032,.25))*(1-ease(facing,23,46))
  }
  if(sit>0){
    const p=blend(pose,seat,sit)
    p.hip+=8*load;p.knee+=7*load;p.lean+=6*load;p.elbow+=16*load
    p.spread+=25*Math.sin(Math.PI*sit)
    p.seatTouch=sit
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
      (1-ease(Math.max(0,state.clearance),.015,.29))
    return p
  }
  if(state.liftoffSupport==='seat'){
    // A released key leaves the old contact pose in the controller
    // through the next flight. Show the legs returning under the body.
    if(phase==='air'&&(action==='drop'||state.curve?.pose===seat&&action==='straight')){
      const open=ease(state.t,.015,.34)
      const p=blend(seat,poses.straight,Math.max(open,1-pose.hip/seat.hip))
      p.seatTouch=1-open
      p.spread+=21*Math.sin(Math.PI*open)
      return p
    }
    if(onBed&&support==='feet'&&state.t<.16&&state.touch?.hip>0&&
       state.touch.lumbar===0&&Math.abs(state.touch.knee*seat.hip-state.touch.hip*seat.knee)<.001){
      const p={...pose},remaining=1-ease(state.t,0,.16)
      for(const key in seat)p[key]+=(poses.straight[key]-state.touch[key])*remaining
      return p
    }
  }
  return pose
}

// The hand heels and the seat belong to the same support plane, even
// when the two palms sit on slightly different parts of the depression.
export function seatSupport(state,joints,heightAt,sit,normalY){
  if(!sit||!state.surface||state.fall)return {height:normalY,plant:0}
  const gap=Math.max(0,state.clearance)
  const m=joints.hip.matrixWorld.elements
  const level=seatLevel(state.x+m[12],heightAt)+.11-m[13]+gap
  const support=sit*(1-ease(gap,.01,.58))
  const plant=sit*(1-ease(gap,.001,.09))
  return {height:lerp(normalY,level,support),plant}
}
