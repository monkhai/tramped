import {MathUtils} from 'three'

const {clamp,degToRad,lerp,radToDeg,smoothstep}=MathUtils
const upperArm=.30,forearm=.255,hand=.195
const elbow=130,bend=degToRad(elbow)

// Depth from the hip pivot to the front of each gymnast's fitted kit.
export const frontRadius=female=>female?.111:.133

// In a front drop the abdomen bears the load. The knees and elbows
// reach different heights on the cupped sheet, especially off centre.
// Sample both sides in metres relative to the middle of the depression.
export function frontView(state,heightAt,female){
  const {x,yaw,pose,frontWeight}=state
  const bed=heightAt(x,0),forward=Math.cos(yaw)
  // The cloth rings after release. Follow its slope only as it cups
  // around the gymnast, so a rising wave cannot tug an airborne elbow.
  const contact=1-smoothstep(state.hullY,-.015,.18)
  const rise=(reach,z)=>{
    const at=x+forward*reach
    return contact*Math.max(0,heightAt(at,z)-bed,heightAt(at,-z)-bed)
  }
  const load=contact*clamp(-bed/.85,0,1)
  const hip=-radToDeg(Math.atan2(Math.max(0,rise(-.61,.06)-.022),.445))
  const lumbar=-2-2*load,middle=-2-3*load,chest=-5-6*load
  const arch=-(lumbar+middle+chest)

  // Extend the spine from the waist up. Counter-rotate the shoulder so
  // each upper arm points across the bed. Its spread now controls just
  // the elbow height, independently of the amount of back extension.
  const shoulderY=frontRadius(female)+.105*Math.sin(degToRad(-lumbar))+
    .11*Math.sin(degToRad(-lumbar-middle))+.16*Math.sin(degToRad(arch))
  const elbowY=rise(.38,.48)+(female?.054+.004*load:.059+.008*load)
  const spread=Math.acos(clamp((shoulderY-elbowY)/upperArm,-.65,.65))

  // Turn the bent forearm towards the head. Leave room for the fingers
  // where the sheet turns upwards beyond the wrist.
  const handY=rise(.74,.21)+(female?.046:.052)-.008*load
  const wristY=Math.max(rise(.575,.325)+(female?.043:.048),lerp(elbowY,handY,.55)-.038)
  const slope=(wristY-elbowY)/forearm
  const twist=(slope+Math.cos(spread)*Math.cos(bend))/(Math.sin(spread)*Math.sin(bend))
  const wrist=Math.atan2(handY-wristY,hand)-Math.atan(slope)
  const target={hip,knee:32+19*load,ankle:64,lumbar,middle,chest,neck:-26,
    shoulder:90-arch,spread:radToDeg(spread),shoulderTwist:radToDeg(Math.asin(clamp(twist,-.6,.6))),
    elbow,wrist:0,wristSide:clamp(radToDeg(wrist),-25,36)}
  const fitted={...pose}
  for(const key in target)fitted[key]=lerp(pose[key],target[key],frontWeight)
  return fitted
}
