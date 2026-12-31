import {Euler, Quaternion, Vector3} from 'three'
import {capsuleLayout, clamp, smooth} from './skeleton-v2.js'

export const MUSCLE_UNIFORM_COUNT = 24
const DT=.005, RADIANS=Math.PI/180, GRAVITY=9.80665, GAMMA=4
const rise=1-Math.exp(-DT/.020), decay=1-Math.exp(-DT/.065)
const loadAlpha=1-Math.exp(-DT/.025)
const finite=x=>Number.isFinite(x) ? x : 0

// Uniform order: paired deltoid heads, biceps, brachialis, triceps,
// extensors, flexors; then pec, lat, rectus, oblique, trap, paired SCM,
// quad/VMO, hamstring, gastroc, soleus/Achilles, glute.
const channels = [
  [27], [18,19], [16,17], [21,22], [],
  [0,2,4], [1,3,5], [6,8,10], [7,9,11], [12,14], [13,15],
  [23,24], [23,24], [23,24], [23,24], [25,26], [25,26], [], [],
  [27], [27], [23], [23], [16],
]
const capsMm=[5,6,6,4,0,6,6,5,5,4,4,8,8,7,7,6,6,0,0,8,8,7,7,5]
const translations = [
  [0,0,0],[0,.155,0],[0,.105,0],[0,.11,0],[0,.22,0],
  [0,.16,.188],[0,-.30,0],[0,-.255,0],[0,0,.078],[0,-.445,-.021],[0,-.43,-.016],
  [0,.16,-.188],[0,-.30,0],[0,-.255,0],[0,0,-.078],[0,-.445,.021],[0,-.43,.016],
]
const parents=[-1,0,1,2,3,3,5,6,0,8,9,3,11,12,0,14,15]
const jointNames=['','lumbar','middle','chest','neck','shoulder','elbow','wrist','hip','knee','ankle']
const jointSign=[0,0,0,0,0,1,1,1,1,1,1,-1,-1,-1,-1,-1,-1]

function shortened(length) {
  const shorten=clamp((1-length)/.27)
  return shorten*(.56+.44*Math.exp(-((length-.82)**2)/.070))
}

function midpointMagnitude(magnitude,linear,cubic) {
  if (!magnitude) return 0
  let x=Math.min(magnitude/linear,Math.cbrt(magnitude/cubic))
  for (let i=0; i<5; i++) x-=(x*(linear+cubic*x*x)-magnitude)/(linear+3*cubic*x*x)
  return x
}

export function createMuscleSystem(female) {
  const activation=new Float32Array(28), target=new Float64Array(28)
  const tissue=new Float32Array(24*4), radius=new Float32Array(24)
  const shifts=new Float64Array(24*3), velocity=new Float64Array(24*3)
  const uniforms={uMuscleAct:{value:activation},uTissueShift:{value:tissue},uMuscleGain:{value:1}}
  const stats={peakActivation:0,maxTissueMm:0,maxLoadG:0}
  const frame=parents.map(()=>({pos:new Vector3(),quat:new Quaternion()}))
  const offsets=translations.map(p=>new Vector3(...p))
  const fit=capsuleLayout(female)
  const centres=fit.map(c=>c.a.clone().lerp(c.b,.5))
  const euler=new Euler(), rotation=new Quaternion(), inverse=new Quaternion(), world=new Quaternion()
  const up=new Vector3(), spin=new Vector3(), centre=new Vector3(), acceleration=new Vector3()
  const eff=new Vector3(), rhs=new Vector3()
  const names=['elbow','knee','hip','shoulder','ankle','neckTwist','middle','lumbar','chest','wrist']
  const previous=new Float64Array(names.length), rate=new Float64Array(names.length)
  let filtered=0, accumulator=0, initialized=false

  function updateRate(p, reset) {
    for (let i=0; i<names.length; i++) {
      const value=finite(p[names[i]])*RADIANS
      rate[i]=reset ? 0 : clamp((value-previous[i])/DT,-89,89)
      previous[i]=value
    }
  }

  function excitation(snapshot,p) {
    const grab=clamp(finite(p.grab)+.8*finite(p.cradle)+.55*finite(p.hold))
    const bed=clamp(filtered/8)
    const set=clamp(finite(p.hold)+.35*finite(p.sit)+.18*smooth(Math.abs(finite(snapshot.flipRate)),2,10))
    const elbow=clamp(finite(p.elbow)/145), knee=clamp(finite(p.knee)/150)
    const hip=clamp(finite(p.hip)/145), reach=smooth(finite(p.shoulder),22,170)
    const spread=smooth(Math.abs(finite(p.spread)),23,95), point=smooth(finite(p.ankle),12,73)
    const neckTurn=clamp(finite(p.neckTwist)/55,-1,1), neckBend=smooth(Math.abs(finite(p.neck)),0,43)
    const co=.08+.45*bed+.22*set
    for (let i=0; i<2; i++) {
      const s=1-2*i, humeral=clamp(s*finite(p.shoulderTwist)/66,-1,1)
      const supination=clamp(s*(finite(p.elbowTwist)+.64*finite(p.wristTwist))/83,-1,1)
      target[i]=.08+.65*reach+.12*humeral+.20*bed+.10*clamp(rate[3]/14)
      target[2+i]=.06+.70*spread+.34*reach+.24*co
      target[4+i]=.05+.50*smooth(-finite(p.shoulder),3,55)+.26*spread+.20*grab-.12*humeral+.30*co
      target[6+i]=shortened(1-.27*elbow)+.17*grab+.12*supination+.10*clamp(rate[0]/14)+.12*bed
      target[8+i]=shortened(1-.22*elbow)+.28*grab-.07*supination+.13*co
      target[10+i]=.07+(1-elbow)*(.27*reach+.40*set+.41*bed)+.20*clamp(-rate[0]/15)+.15*grab
      target[12+i]=.09+.44*grab+.24*smooth(-finite(p.wrist),0,60)+.17*Math.abs(supination)+.16*bed
      target[14+i]=.07+.63*grab+.27*smooth(finite(p.wrist),0,58)+.16*clamp(rate[9]/13)
      target[21+i]=.09+.85*clamp(-s*neckTurn)+.32*neckBend+.10*co+.16*clamp(-s*rate[5]/8)
    }
    // The common arc integrates the three spine bends and uses its
    // shortening and torsion to recruit the anterior/oblique core.
    const lumbar=finite(p.lumbar)*RADIANS, middle=finite(p.middle)*RADIANS, chest=finite(p.chest)*RADIANS
    const arc=.31*lumbar+.38*(lumbar+middle)+.31*(lumbar+middle+chest)
    const torsion=clamp(Math.abs(finite(p.lumbarTwist)+finite(p.middleTwist)+finite(p.chestTwist))/65)
    const speed=clamp((rate[6]+rate[7]+rate[8])/30)
    target[16]=.08+.28*(1-spread)*reach+.34*co+.21*grab
    target[17]=.08+.62*reach+.31*grab+.26*co
    target[18]=shortened(1-.16*clamp(arc))+.24*hip+.63*co+.14*speed
    target[19]=.08+.46*torsion+.16*hip+.49*co
    target[20]=.12+.52*reach+.17*spread+.37*co
    target[23]=.10+(1-knee)*(.36*bed+.52*set+.28)+.29*hip+.23*clamp(-rate[1]/19)+.15*co
    target[24]=shortened(1-.23*knee+.08*hip)+.24*grab+.32*co+.15*clamp(rate[1]/19)
    target[25]=.10+.62*point+.45*bed+.14*set+.10*clamp(rate[4]/14)
    target[26]=.07+.63*point+.35*bed+.16*grab
    target[27]=.08+.46*(1-hip)*(.35+bed+set)+.22*clamp(-rate[2]/18)+.27*co+.19*finite(p.sit)
  }

  function updateFrames(p) {
    for (let i=1; i<frame.length; i++) {
      const obj=frame[i], parent=frame[parents[i]], side=jointSign[i]
      const index=i>=11 ? i-6 : i
      const name=jointNames[index], sign=side ? -side : 1
      const x=sign*finite(p[name==='shoulder' ? 'spread' : name+'Side'])*RADIANS
      const y=sign*finite(p[name+'Twist'])*RADIANS
      let z=finite(p[name])
      if (index<=4 || index===9 || index===10) z=-z
      if (index===8) z+=finite(p.lean)
      obj.pos.copy(offsets[i])
      if (index===5) {
        const lift=.064*smooth(z,65,175)
        obj.pos.y=.16*Math.cos(lift)+.188*Math.sin(lift)
        obj.pos.z=side*(.188*Math.cos(lift)-.16*Math.sin(lift))
      }
      obj.pos.applyQuaternion(parent.quat).add(parent.pos)
      rotation.setFromEuler(euler.set(x,y,z*RADIANS,'ZXY'))
      obj.quat.multiplyQuaternions(parent.quat,rotation)
    }
  }

  function integrate(snapshot,staticPose) {
    const p=snapshot.pose ?? {}
    const load=Math.max(0,finite(snapshot.contactG))
    if (staticPose) filtered=load
    else filtered+=loadAlpha*(load-filtered)
    updateRate(p,staticPose || snapshot.launchImpulse)
    excitation(snapshot,p)
    let peak=0, maxShift=0
    for (let i=0; i<28; i++) {
      const a=clamp(target[i]), current=activation[i]
      activation[i]=staticPose ? a : current+(a-current)*(a>current ? rise : decay)
      peak=Math.max(peak,activation[i])
    }

    const rot=snapshot.rootQuat ?? [0,0,0,1], w=snapshot.angVel ?? [0,0,0]
    world.set(finite(rot[0]),finite(rot[1]),finite(rot[2]),finite(rot[3])).normalize()
    up.set(0,1,0).applyQuaternion(world.conjugate())
    spin.set(finite(w[0]),finite(w[1]),finite(w[2])).clampLength(0,100)
    const proper=140*Math.tanh(GRAVITY*(snapshot.stance ? Math.max(filtered,1) : filtered)/140)
    updateFrames(p)
    for (let i=0; i<24; i++) {
      const contributors=channels[i]
      let a=0
      for (let k=0; k<contributors.length; k++) a+=activation[contributors[k]]
      if (contributors.length) a/=contributors.length
      const pad=capsMm[i]*.001*(female && capsMm[i]>4 ? .90 : 1)
      const j=3*i, out=4*i
      if (!pad) continue
      const bone=frame[fit[i].bone]
      centre.copy(centres[i]).applyQuaternion(bone.quat).add(bone.pos)
      centre.y-=.06
      acceleration.crossVectors(spin,centre).crossVectors(spin,acceleration).clampLength(0,90)
      eff.copy(up).multiplyScalar(proper).add(acceleration)
      eff.applyQuaternion(inverse.copy(bone.quat).conjugate()).negate()
      const low=i>=11 && i<=16 ? 6.8 : 8.5
      const high=i>=11 && i<=16 ? 25 : 22
      const omega=2*Math.PI*(low+(high-low)*a), k=omega*omega
      const stiffness=k*GAMMA/(pad*pad)
      if (staticPose) {
        const force=eff.length(), m=midpointMagnitude(force,k,stiffness)
        eff.multiplyScalar(force ? m/force : 0).toArray(shifts,j)
      } else {
        // Implicit midpoint Kelvin–Voigt step. With isotropic damping and
        // radial hardening the nonlinear solve reduces to one cubic.
        const half=DT*.5, visc=1+half*2*(.32+.30*a)*omega
        rhs.fromArray(shifts,j).multiplyScalar(visc)
        acceleration.fromArray(velocity,j)
        rhs.addScaledVector(acceleration,half).addScaledVector(eff,half*half)
        const b=rhs.length(), m=midpointMagnitude(b,visc+half*half*k,half*half*stiffness)
        rhs.multiplyScalar(b ? m/b : 0)
        for (let v=0; v<3; v++) {
          const mid=rhs.getComponent(v)
          velocity[j+v]=2*(mid-shifts[j+v])/half-velocity[j+v]
          shifts[j+v]=2*mid-shifts[j+v]
        }
      }
      eff.fromArray(shifts,j)
      const length=eff.length(), visual=pad*Math.tanh(length/pad)
      eff.multiplyScalar(length ? visual/length : 0).toArray(tissue,out)
      tissue[out+3]=a
      maxShift=Math.max(maxShift,visual*1000)
      // A circular shin collider cannot widen one side and keep its
      // anterior crest fixed. Its belly moves in the surface shader.
      radius[i]=i===15 || i===16 ? 0 : clamp((a-.14)*(female ? .007 : .010)+.24*eff.x,-.005,.012)
    }
    stats.peakActivation=Math.max(stats.peakActivation,peak)
    stats.maxTissueMm=Math.max(stats.maxTissueMm,maxShift)
    stats.maxLoadG=Math.max(stats.maxLoadG,load)
  }

  function reset(snapshot={}) {
    initialized=true
    accumulator=0
    velocity.fill(0)
    shifts.fill(0)
    stats.peakActivation=stats.maxTissueMm=stats.maxLoadG=0
    integrate(snapshot,true)
  }

  function step200Hz(snapshot={},dt=DT) {
    if (snapshot.seek) return reset(snapshot)
    if (!initialized) reset({})
    accumulator+=Math.max(0,finite(dt))
    while (accumulator+1e-9>=DT) {
      integrate(snapshot,false)
      accumulator=Math.max(0,accumulator-DT)
    }
  }

  return {reset,step200Hz,uniforms,getCapsuleRadiusDeltas:()=>radius,getTelemetry:()=>({...stats})}
}
