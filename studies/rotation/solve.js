import {Vector3} from 'three'
import {bodySampler, moments, orient, rad} from './body.js'
import {contact,gravity} from './contact.js'
import {initialPose,flightPose,clamp} from './motion.js'

export const defaults={
  drop:4.9, travel:.18, lean:-.75, incoming:0, push:135, close:320,
  first:'pike', depth:100, duration:210, change:490, middle:'straight',
  arms:'rest', sweep:80, hold:500, last:'pike'
}

const xyz=()=>new Vector3()
const sample=bodySampler()
const turn=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
const ms=t=>1000*t

// A side camera can track the hip-to-shoulder line directly. A shortening
// projection can make a small 3D motion look arbitrarily fast. Leave a gap
// when the line projects to less than one quarter of its length.
export function torsoSpeed(a,b,dt) {
  if(a.x*a.x+a.y*a.y<=a.lengthSq()/16 || b.x*b.x+b.y*b.y<=b.lengthSq()/16)return null
  return Math.atan2(a.y*b.x-a.x*b.y,a.x*b.x+a.y*b.y)/(dt*rad)
}

// Decompose body orientation as Rz(-flip) Rx(tilt) Ry(twist). Only the
// readout uses these angles. The integrator stays in quaternions throughout.
function annotate(frames,launch) {
  let flip=0,twist=0,prev
  const x=xyz(),y=xyz(),z=xyz()
  for(const f of frames){
    const {q}=f
    x.set(1,0,0).applyQuaternion(q)
    y.set(0,1,0).applyQuaternion(q)
    z.set(0,0,1).applyQuaternion(q)
    flip+=turn(Math.atan2(y.x,y.y),flip)
    twist+=turn(Math.atan2(-x.z,z.z),twist)
    f.ms=ms(f.t-launch.t)
    f.flip=flip/rad
    f.twist=twist/(2*Math.PI)
    f.tilt=Math.asin(clamp(y.z,-1,1))/rad
    f.momentum=-f.H.z
    f.forwardTorque=-f.torque
    f.height=f.center.y-launch.center.y
    // Projected inertia about a fixed horizontal axis through the COM.
    const axis=xyz().set(x.z,y.z,z.z)
    f.inertia=axis.dot(axis.clone().applyMatrix3(moments(f.shape).I))
    f.torso=f.shape.shoulders.clone().sub(f.shape.hip).applyQuaternion(q)
    if(prev){
      const dt=f.t-prev.t
      f.rate=(f.flip-prev.flip)/dt
      f.turns=(f.twist-prev.twist)/dt
      f.torsoRate=torsoSpeed(prev.torso,f.torso,dt)
    }else{
      // The drive starts at rest relative to the frame. The incoming
      // boundary can already have nonzero angular momentum.
      f.rate=f.momentum/(f.inertia*rad)
      f.turns=0
      f.torsoRate=f.rate
    }
    prev=f
  }
}

// Integrate prescribed movement with constant *world* angular momentum.
// First return to the bed is a geometric estimate, never a landing score.
export function flight(launch,at,dt) {
  const {H,velocity,center}=launch
  const point=xyz()
  let current=launch
  const frames=[]
  function step(t) {
    const shape=at(t)
    const d=t-(current.t-launch.t)
    const q=orient(current.q,H,moments(current.shape,shape,d),d)
    const pos=center.clone().addScaledVector(velocity,t)
    pos.y-=gravity*t*t/2
    const v=velocity.clone()
    v.y-=gravity*t
    let clearance=Infinity, part
    for(const marker of shape.support){
      const h=pos.y+point.copy(marker.offset).applyQuaternion(q).y-marker.r
      if(h<clearance){clearance=h; part=marker.part}
    }
    return {t:t+launch.t,q,shape,center:pos,velocity:v,H,clearance,part,
      force:0,shear:0,torque:0,depth:0}
  }
  for(let i=1;i*dt<3.5;i++){
    const next=step(i*dt)
    if(next.velocity.y<0 && next.clearance<=0){
      // Leave no frame of the descent below the bed.
      let lo=(i-1)*dt,hi=i*dt
      for(let j=0;j<12;j++){
        const mid=(lo+hi)/2
        if(step(mid).clearance>0)lo=mid
        else hi=mid
      }
      frames.push(step(hi))
      return frames
    }
    frames.push(next)
    current=next
  }
  throw new Error('No landing within 3.5 s')
}

export function simulate(options={},dt=.0025) {
  if(!(dt>=.00025 && dt<=.01))throw new RangeError('Step must be between 0.25 and 10 ms')
  const o={...defaults,...options}
  const {frames,bottom,launch}=contact(t=>sample(initialPose(ms(t),o)),o,dt)
  const air=flight(launch,t=>sample(flightPose(ms(t),ms(launch.t),o)),dt)
  frames.push(...air)
  annotate(frames,launch)
  const end=frames.at(-1)
  const peak=launch.velocity.y**2/(2*gravity)
  return {o,frames,bottom,launch,end,peak}
}

export function atTime({frames},ms) {
  let lo=0,hi=frames.length-1
  while(hi-lo>1) {
    const mid=(lo+hi)>>1
    if(frames[mid].ms>ms)hi=mid
    else lo=mid
  }
  return ms-frames[lo].ms<=frames[hi].ms-ms?frames[lo]:frames[hi]
}
