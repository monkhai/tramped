import {Vector3} from 'three'
import {mass, moments, sagittal, orient} from './body.js'
import {clamp} from './motion.js'

export const gravity = 9.81

// One compliant patch, with a hardening spring and contact-only damping.
// All constants are hypotheses in SI units. No target height or flip rate.
function support(depth, speed) {
  return depth * (5350 + 5200*depth*depth) * Math.max(0, 1 + .018*speed)
}

function foot(shape,q) {
  const toe=shape.toe.clone().applyQuaternion(q), heel=shape.heel.clone().applyQuaternion(q)
  const fraction=clamp(.36+(heel.y-toe.y)*6,0,1)
  const arm=heel.clone().lerp(toe,fraction)
  arm.y=Math.min(toe.y,heel.y)
  return arm
}

function advance(state,next,dt) {
  const {q,center,velocity,H,arm,depth,shape}=state
  const mid=moments(shape,next,dt)
  // Midpoint predictor/corrector. Horizontal compliance resists foot
  // drift. At zero normal load both tractions vanish together.
  let rotation=orient(q,H,mid,dt), v=velocity.clone(), h=H.clone()
  let point, deflection, force, torque, pos, shear
  for(let j=0;j<3;j++){
    pos=center.clone().addScaledVector(velocity,dt/2).addScaledVector(v,dt/2)
    point=foot(next,rotation)
    deflection=-pos.y-point.y
    const z=Math.max(0,(depth+deflection)/2)
    force=support(z,(deflection-depth)/dt)
    const shift=pos.x+point.x, prev=center.x+arm.x
    shear=clamp(-820*(shift+prev)/2-45*(shift-prev)/dt,-.45*force,.45*force)
    torque=((point.x+arm.x)*force-(point.y+arm.y)*shear)/2
    v.set(velocity.x+dt*shear/mass,velocity.y+dt*(force/mass-gravity),0)
    h.z=H.z+dt*torque
    rotation=orient(q,H.clone().lerp(h,.5),mid,dt)
  }
  return {t:state.t+dt,shape:next,q:rotation,center:pos,velocity:v,H:h,arm:point,
    depth:deflection,force,shear,torque}
}

// Positive incoming momentum and lean mean a forward somersault.
// The incoming landing is a boundary condition, not a bonus multiplier.
export function contact(at,o,dt) {
  const q=sagittal(o.lean), shape=at(0)
  const r=foot(shape,q)
  let state={t:0,q,shape,arm:r,depth:0,force:0,shear:0,torque:0,
    center:new Vector3(-r.x,-r.y,0),
    velocity:new Vector3(o.travel,-Math.sqrt(2*gravity*o.drop),0),
    H:new Vector3(0,0,-o.incoming)}
  const frames=[state]
  let bottom=state
  while(state.t<.55){
    let next=advance(state,at(state.t+dt),dt)
    if(next.depth<=0 && bottom.depth>0){
      // Resolve the actual unloading instant, including the last impulse.
      let step=dt
      for(let j=0;j<5 && Math.abs(next.depth)>1e-9;j++){
        step*=state.depth/(state.depth-next.depth)
        next=advance(state,at(state.t+step),step)
      }
      frames.push(next)
      return {frames,bottom,launch:next}
    }
    frames.push(next)
    if(next.depth>bottom.depth)bottom=next
    state=next
  }
  throw new Error('No release within 550 ms')
}
