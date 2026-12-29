import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix3,Quaternion,Vector3} from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {measure} from '../../web/anatomy.js'
import {bodySampler,moments,mass,orient,moveArms,rad} from './body.js'
import {gravity} from './contact.js'
import {poses} from './motion.js'
import {atTime,simulate,torsoSpeed} from './solve.js'
import {preset,experiments} from './experiments.js'
import {takeoff} from './analysis.js'

function close(x,y,tol=1e-8) {
  assert.ok(Math.abs(x-y)<=tol,`${x} vs ${y} (tolerance ${tol})`)
}

test('the 17-link mass model reproduces game COM and transverse inertia',()=>{
  const sample=bodySampler(),rig=createAthlete({contactsOnly:true,arms:moveArms})
  for(const pose of [...Object.values(poses),{...poses.straight,spread:80,sweep:61}]){
    rig.applyPose(pose,true)
    const shape=sample(pose)
    assert.equal(shape.weights.length,4*17)
    close(shape.weights.reduce((a,b)=>a+b,0)/4,mass)
    const {I,A}=moments(shape)
    close(A.length(),0)
    close(shape.center.distanceTo(measure(rig,'center').center),0)
    close(I.elements[8],mass*measure(rig,'inertia'))
    assert.ok(I.determinant()>0)
    assert.deepEqual(I.clone().transpose().elements,I.elements)
  }
})

test('a tilted, rigid, axisymmetric body matches the analytical free-top solution',()=>{
  const I=new Matrix3().set(12,0,0, 0,1,0, 0,0,12)
  const body={inverse:I.clone().invert(),A:new Vector3()}
  const H=new Vector3(0,0,-60),tilt=.17
  const axis=(x,y,z,angle)=>new Quaternion().setFromAxisAngle(new Vector3(x,y,z),angle)
  // The body y axis precesses around H at |H|/I_transverse. The remaining
  // body spin is (1/I_longitudinal - 1/I_transverse) times H along y.
  const exact=axis(0,0,1,-5).multiply(axis(1,0,0,tilt)).multiply(axis(0,1,0,-55*Math.sin(tilt)))
  function error(n){
    let q=axis(1,0,0,tilt)
    for(let i=0;i<n;i++)q=orient(q,H,body,1/n)
    return q.angleTo(exact)
  }
  const coarse=error(400)
  assert.ok(coarse<.13*rad)
  assert.ok(error(800)<.27*coarse)
})

test('bed impulse accounts for changes in velocity and rotation, including a moving arrival',()=>{
  for(const incoming of [-2,0,2]){
    const r=simulate({incoming,first:'pike',close:210})
    const {frames,bottom,launch}=r
    assert.ok(bottom.depth>.5&&bottom.t<launch.t)
    assert.ok(launch.velocity.y>0)
    close(launch.depth,0,1e-7)
    close(frames[0].rate,incoming/frames[0].inertia/rad)
    let dx=0,dy=0,dH=0
    for(let i=1;frames[i].ms<=0;i++){
      const f=frames[i],dt=f.t-frames[i-1].t
      assert.ok(f.force>=0)
      assert.ok(Math.abs(f.shear)<=.45*f.force)
      dx+=f.shear*dt
      dy+=f.force*dt
      dH-=f.torque*dt
    }
    close(dx,mass*(launch.velocity.x-frames[0].velocity.x))
    close(dy,mass*(launch.velocity.y-frames[0].velocity.y+gravity*launch.t))
    close(dH,takeoff(r).gain)
  }
})

test('a fold on the bed can alter the launch, a fold after toe-off cannot',()=>{
  const run=(first,close)=>simulate({first,depth:80,middle:'hold',close})
  const a=run('straight',320), b=run('pike',320), c=run('tuck',400)
  for(const r of [b,c]){
    close(r.launch.t,a.launch.t)
    close(r.launch.momentum,a.launch.momentum)
    close(r.peak,a.peak)
    close(takeoff(r).straightTurns,takeoff(a).straightTurns)
  }
  assert.ok(atTime(b,600).rate>atTime(a,600).rate*1.9)
  assert.ok(atTime(c,600).rate>atTime(b,600).rate)
  const pike=run('pike',205),tuck=run('tuck',205)
  assert.ok(takeoff(pike).shapeFromToeOffMs<0)
  assert.ok(Math.abs(pike.launch.momentum-tuck.launch.momentum)>1)
  assert.ok(Math.abs(pike.peak-tuck.peak)>.05)
})

test('a side camera sees the spine fold as well as the overall flip',()=>{
  const r=simulate(preset('shape')[1])
  const rig=createAthlete({contactsOnly:true,arms:moveArms})
  // Reproject the actual joint positions independently of the sampler.
  function angle(f){
    rig.root.quaternion.copy(f.q)
    rig.applyPose(f.shape.pose,true)
    const hip=rig.joints.hip.getWorldPosition(new Vector3())
    const [a,b]=rig.sides.map(s=>s.shoulder.getWorldPosition(new Vector3()))
    const line=a.lerp(b,.5).sub(hip)
    return Math.atan2(line.x,line.y)
  }
  let prev=angle(r.frames[0])
  for(let i=1;i<r.frames.length;i++){
    const f=r.frames[i],next=angle(f)
    const delta=(next-prev)/rad
    close(f.torsoRate,(delta-360*Math.round(delta/360))/(f.t-r.frames[i-1].t),1e-6)
    prev=next
  }
  const fold=atTime(r,595),held=atTime(r,970),opening=atTime(r,1305)
  assert.ok(fold.torsoRate>fold.rate+300)
  close(held.torsoRate,held.rate)
  assert.ok(opening.rate>0&&opening.torsoRate<0)
  const along=new Vector3(.01,.12,1),up=new Vector3(0,1,0)
  assert.equal(torsoSpeed(along,up,.0025),null)
  assert.equal(torsoSpeed(up,along,.0025),null)
})

test('actual orientation increments reconstruct the world momentum during a moving wrap',()=>{
  const r=simulate({...preset('twist')[1],arms:'wrap',hold:950})
  let relative=0
  for(let i=1;i<r.frames.length;i++){
    const f=r.frames[i],prev=r.frames[i-1]
    if(prev.ms<0)continue
    const dt=f.t-prev.t
    const local=prev.q.clone().conjugate().multiply(f.q)
    const axis=new Vector3(local.x,local.y,local.z)
    const angle=2*Math.atan2(axis.length(),local.w)
    const w=axis.normalize().multiplyScalar(angle/dt)
    const {I,A}=moments(prev.shape,f.shape,dt)
    relative=Math.max(relative,A.length())
    const mid=prev.q.clone().slerp(f.q,.5)
    const H=w.applyMatrix3(I).add(A).applyQuaternion(mid)
    close(H.distanceTo(r.launch.H),0,1e-4)
    close(f.q.length(),1)
    close(f.center.y,r.launch.center.y+r.launch.velocity.y*f.ms/1000-gravity*(f.ms/1000)**2/2)
    close(f.force,0)
  }
  assert.ok(relative>5)
  close(r.end.clearance,0,.00005)
  assert.ok(r.end.velocity.y<0)
  assert.ok(r.frames.at(-2).clearance>0)
})

test('matching, mirrored and mistimed arm sweeps give different rotation histories',()=>{
  const [a,b]=preset('twist')
  const wide=simulate(a),right=simulate(b),left=simulate({...b,sweep:-b.sweep})
  const early=simulate({...b,hold:b.hold-50})
  const at=(r,ms=1820)=>atTime(r,ms)
  close(at(wide).twist,0)
  assert.ok(Math.abs(at(right).twist)>.98)
  for(const t of [450,900,1260,1820]){
    close(at(right,t).twist,-at(left,t).twist)
    close(at(right,t).tilt,-at(left,t).tilt)
    close(at(right,t).flip,at(left,t).flip)
    close(at(right,t).height,at(wide,t).height)
  }
  // Even with identical final joints, residual tilt and the angle
  // already travelled depend on how the movement was timed.
  assert.deepEqual(at(early).shape.pose,at(right).shape.pose)
  assert.ok(Math.abs(at(early).tilt-at(right).tilt)>10)
  assert.ok(Math.abs(at(early).rate-at(right).rate)>5)
  assert.ok(Math.abs(at(wide).flip-at(right).flip)>10)
  close(at(wide).rate,at(right).rate,.1)
})

test('all example pairs converge at half the integration step',()=>{
  for(const id of Object.keys(experiments))for(const o of preset(id)){
    const r=simulate(o),fine=simulate(o,.00125)
    close(r.launch.t,fine.launch.t,.00002)
    close(r.launch.momentum,fine.launch.momentum,.05)
    close(r.end.flip,fine.end.flip,1)
    close(r.end.twist,fine.end.twist,.001)
    close(r.end.ms,fine.end.ms,2)
  }
  assert.throws(()=>simulate({},0),RangeError)
})
