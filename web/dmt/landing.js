import {clamp,smooth} from './course.js'

// Metres, seconds and radians. Work per unit mass, so inertia is in m².
// The support point is the middle of the usable sole after the foot rolls
// flat. Positive velocity and step length always mean screen right.
export const soleCenter=.070
const baseRadius=.105
const maxSteps=3

// Constant-height inverted pendulum during single support. With pressure
// at p the point x + v/w moves away from p at an exponential rate w.
function pendulum(x,v,p,w,t){
  const c=Math.cosh(w*t),s=Math.sinh(w*t)
  return {x:p+(x-p)*c+v*s/w,v:v*c+(x-p)*w*s}
}

// A brief braking impulse during compression, then residual travel until
// the knees finish bending. Integrating a linear speed ramp preserves the
// incoming velocity at first contact and the exit velocity at the bottom.
function absorb(a,t){
  const r=Math.min(t,a.brake)
  const change=a.vx-a.post
  return {x:a.x+a.post*t+change*r*(1-.5*r/a.brake),v:a.vx-change*r/a.brake}
}
export function planLanding({x,support,height,vx,v,spin,inertia,facing},gravity=9.8){
  const down=Math.max(0,-v)
  const energy=.5*(vx*vx+down*down+inertia*spin*spin)
  const load=clamp(energy/38,0,1.22)
  const compression=.112+.048*load
  const brake=.055+.025*load
  const low=.97-.287*load
  const w=Math.sqrt(gravity/low)
  const reach=support-x

  // Minus the angular momentum about the feet, so positive tips right.
  // h*vx travels onward, a foot ahead brakes on impact, and clockwise
  // somersaults add to forward travel. Project onto the planted leg.
  const momentum=height*vx-reach*down-inertia*spin
  const leverage=height/(inertia+reach*reach+height*height)
  const free=momentum*leverage
  // Moving pressure inside the sole during impact has limited authority.
  // Aim to settle over the base. A short contact cannot supply an
  // arbitrary horizontal impulse, even with optimal ankle control.
  const desired=(reach-.5*brake*vx)/(compression-.5*brake+1/w)
  const control=.063*down*leverage
  const friction=.62*(down+gravity*brake)
  const post=clamp(free+clamp(desired-free,-control,control),vx-friction,vx+friction)
  const dissipated=Math.max(0,energy-.5*post*post)
  const dent=clamp(Math.sqrt(2*dissipated/28000),0,.056)
  const plan={x,vx,post,reach,momentum,energy,dissipated,load,compression,brake,low,w,
    dent,support,facing,steps:[],travel:0}
  let state=absorb(plan,compression),time=compression,base=support
  plan.capture=state.x+state.v/w
  for(;;){
    const error=state.x+state.v/w-base
    if(Math.abs(error)<=baseRadius)break
    const dir=Math.sign(error)
    if(plan.steps.length>=maxSteps){plan.lost=true;break}
    const pressure=base+dir*baseRadius
    const haste=clamp((Math.abs(error)-baseRadius)/.6)
    const duration=(plan.steps.length?.210:.176)-.038*haste
    const next=pendulum(state.x,state.v,pressure,w,duration)
    // A swing takes time. Catch the predicted balance point at foot strike,
    // then remove the energy lost in transferring weight to the new leg.
    const ahead=(next.x+next.v/w-base)*dir
    const span=dir*clamp(ahead,.14,.56)
    const to=base+span
    const angle=Math.atan((next.x-base)/low)-Math.atan((next.x-to)/low)
    const retained=Math.cos(angle)
    if(Math.abs(next.x-base)>.61||Math.abs(next.x-to)>.58){
      plan.lost=true
      break
    }
    plan.steps.push({start:time,end:time+duration,from:base,to,pressure,...state,speed:next.v})
    state={x:next.x,v:next.v*retained}
    time+=duration
    base=to
  }
  plan.travel=base-support
  plan.rest={...state,start:time,base}
  plan.close=plan.steps.length?time+.22:time
  plan.duration=plan.close+.72
  return plan
}

export function balanceAt(plan,t){
  if(t<=plan.compression)return absorb(plan,t)
  for(const step of plan.steps){
    if(t<step.end)return pendulum(step.x,step.v,step.pressure,plan.w,t-step.start)
  }
  // Once the capture point is underfoot, damp the remaining sway while
  // the pressure returns to the middle of the final stance.
  const {start,base,x,v}=plan.rest
  const dt=t-start,k=plan.w*1.65
  const b=v+k*(x-base),decay=Math.exp(-k*dt)
  // Fade the last few millimetres of sway before the salute ends. Use
  // the derivative too so a resting replay ends at exactly zero speed.
  const u=clamp((t-plan.duration+.28)/.28)
  const weight=1-smooth(u),offset=(x-base+b*dt)*decay
  return {x:base+offset*weight,v:(v-k*b*dt)*decay*weight-6*u*(1-u)*offset/.28}
}
