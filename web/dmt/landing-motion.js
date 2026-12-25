import {standing} from '../flight.js'
import {measure} from '../anatomy.js'
import {blend} from './approach.js'
import {matHeight,clamp,smooth} from './course.js'
import {soleCenter,planLanding,balanceAt} from './landing.js'

const rad=Math.PI/180
const mix=(a,b,u)=>a+(b-a)*u

// Probe the posed skeleton over the piecewise floor. A fingertip, knee
// or head can be on a different part of the course from the socks.
const bodyPoints=[['hip',.116],['lumbar',.105],['middle',.117],['chest',.132],['head',.113]]
const armLegPoints=[['elbow',.042],['wrist',.030],['hand',.055],['knee',.058]]
export function firstContact(g,floor){
  return g.inertia.sole(g.pose,g.yaw,g.angle,(rig,center,sole)=>{
    let hit={...sole,feet:true}
    let top=floor(g.x+hit.dx)+hit.height
    const test=(joints,points)=>{
      for(const [name,radius] of points){
        const m=joints[name].matrixWorld.elements
        const dx=m[12]-center.x,height=center.y-m[13]+radius
        const contact=floor(g.x+dx)+height
        if(contact>top){
          hit={dx,height,feet:false}
          top=contact
        }
      }
    }
    test(rig.joints,bodyPoints)
    for(const side of rig.sides)test(side,armLegPoints)
    return hit
  })
}

// Move the feet a little into the direction of travel when an open
// dismount approaches the floor. Never correct the athlete's angle, spin,
// horizontal speed or twist. A late opening leaves less time to reach.
export function brace(g,dt){
  const remaining=g.duration-g.t
  const clear=!g.heldShape&&!g.turns.length&&g.activeShape==='open'
  const aim=clear?smooth((.21-remaining)/.185):0
  g.prepared+=clamp(aim-g.prepared,-dt/.085,dt/.09)
  if(!g.prepared)return
  const facing=Math.sign(Math.cos(g.yaw))
  // A small hip adjustment keeps the legs nearer vertical as the trunk
  // tips. This changes foot placement, never the somersault angle.
  const reach=facing*(8*g.vx-clamp(.62*Math.sin(g.angle)/rad,-12,12))
  const hip=7.25+clamp(reach,-24,25)
  const ready={...standing,hip,knee:10,ankle:hip+15,lean:3,neck:-3,shoulder:68,spread:24,elbow:14}
  g.pose=blend(g.pose,ready,g.prepared)
}

// For a rolling sole, d(ankle X)/d(pitch) is minus ankle height. Integrate
// the actual sock profile once so switching from toe to heel never slides
// the planted foot or jumps between contact vertices.
const profiles=new WeakMap()
export function footProfile(meter){
  if(profiles.has(meter))return profiles.get(meter)
  const angles=[]
  for(let deg=-110;deg<=90;deg++){
    const h=meter.sole({...standing,ankle:-deg},0,0,(rig,center,sole)=>
      rig.joints.ankle.matrixWorld.elements[13]-center.y+sole.height)
    const prev=angles.at(-1)
    angles.push({h,dx:prev?prev.dx-.5*rad*(prev.h+h):0})
  }
  const origin=angles[110].dx
  const profile=deg=>{
    const a=clamp(deg+110,0,200),i=Math.min(199,Math.floor(a))
    const p=angles[i],q=angles[i+1]
    return {h:mix(p.h,q.h,a-i),dx:mix(p.dx,q.dx,a-i)-origin}
  }
  profiles.set(meter,profile)
  return profile
}

export function landingFor(g){
  const hit=g.impact,p=hit.pose
  const facing=Math.cos(g.yaw)>0?1:-1
  const pitch=p.hip-p.knee-p.ankle+facing*hit.tilt
  const roll=g.profile(pitch)
  return g.inertia.sole(p,g.yaw,hit.angle,(rig,center,sole,inertia)=>{
    const hip=rig.joints.hip.matrixWorld.elements,ankle=rig.joints.ankle.matrixWorld.elements
    const support=g.x+ankle[12]-center.x+facing*(soleCenter-roll.dx)
    const plan=planLanding({x:g.x,support,height:sole.height,vx:hit.vx,v:hit.v,spin:hit.spin,
      inertia,facing},g.gravity)
    plan.pitch=pitch
    plan.hipX=g.x+hip[12]-center.x
    plan.hipY=matHeight+sole.height+hip[13]-center.y
    return plan
  })
}

// A support change has a real foot strike. Bringing the trailing foot
// alongside is a quieter closing movement, not another balance correction.
function feetAt(plan,t){
  const {steps,support,rest,close}=plan
  const feet=[{x:support,lift:0},{x:support,lift:0}]
  const move=(i,target,u)=>{
    const foot=feet[i%2]
    const distance=Math.abs(target-foot.x)
    foot.x=mix(foot.x,target,smooth(u))
    foot.lift=(.054+.093*distance)*Math.sin(Math.PI*clamp(u))**2
  }
  let count=0
  for(const s of steps){
    if(t<s.start)break
    move(count,s.to,(t-s.start)/(s.end-s.start))
    if(t<s.end)break
    count++
  }
  if(steps.length&&t>rest.start+.025)move(count,rest.base,(t-rest.start-.025)/(close-rest.start-.025))
  return {feet,count}
}
const thigh=.445,shin=.43
const reach=thigh+shin
const salute={...standing,shoulder:144,spread:29}
const pulse=u=>u>=0&&u<1?6.75*u*(1-u)**2:0

// Solve both legs to the world-space ankle targets. The rig's thigh and
// shank rotate about Z in the athlete's local forward frame, so the body
// angle and the direction after a half twist both matter.
function legTo(hipX,hipY,ankle,side,tilt,arm,elbow){
  const dx=side*(ankle.x-hipX),dy=hipY-ankle.y
  const k=Math.acos(clamp((dx*dx+dy*dy-thigh*thigh-shin*shin)/(2*thigh*shin),-1,1))
  const h=Math.atan2(dx,dy)+Math.atan2(shin*Math.sin(k),thigh+shin*Math.cos(k))
  return {hip:h/rad-side*tilt,knee:k/rad,ankle:(h-k)/rad-ankle.pitch,shoulder:arm,elbow}
}

export function settleLanding(g,dt){
  const {landing:p,impact:hit,t}=g
  const {facing,compression,load}=p
  const {feet,count}=feetAt(p,t)
  const state=balanceAt(p,t)
  const step=p.steps[count-1]
  const u=clamp(t/compression)
  const absorb=1-(1-u)**2
  const rise=smooth((t-p.close-.05)/.56)
  const roll=p.pitch*(1-clamp(t/(compression*.5)))**2
  const correcting=clamp(facing*(p.capture-p.support)*2.5,-1,1)
  const squat={...standing,lean:17+15*load+(correcting<0?29:5)*correcting,lumbar:4,middle:3,neck:-16,
    shoulder:112-28*correcting,spread:15+30*Math.abs(correcting),elbow:12}
  const pose=blend(blend(hit.pose,squat,absorb),salute,rise)
  // Preserve the angular speed on the first tick and arrest it as the
  // feet load. Keep the same whole-turn count through the entire landing.
  const previousAngle=g.angle
  g.angle=hit.angle-hit.tilt*rad*smooth(u)+hit.spin*t*(1-u)**2
  const tilt=hit.tilt+(g.angle-hit.angle)/rad
  g.spin=g.rotation=(g.angle-previousAngle)/dt
  g.footfalls=count
  g.matX=step?.to??p.support
  g.matDent=step?(.009+.006*Math.min(2,Math.abs(step.speed)))*pulse((t-step.end)/.116):
    p.dent*pulse(t/(compression*1.08))
  function ankleAt(foot,pitch){
    const sole=g.profile(pitch)
    const dip=g.matDent*Math.exp(-15*(foot.x-g.matX)**2)
    return {pitch,x:foot.x+facing*(sole.dx-soleCenter),y:matHeight+sole.h+foot.lift-dip}
  }
  const ankles=feet.map(foot=>ankleAt(foot,roll-90*foot.lift))
  const low=matHeight+.827-.214*load
  const depth=p.hipY-low
  const power=clamp(-hit.v*compression/Math.max(.1,depth),1.65,4.5)
  // On a long backward step the original heel is still bearing weight
  // well in front of the hips. Stay low until the other foot takes over.
  const shift=correcting<0&&p.steps.length?p.steps[0].end:compression
  const move=smooth((t-shift)/.18)*(1-rise)
  const lift=(.064+.062*Math.max(0,correcting))*move+.13*(feet[0].lift+feet[1].lift)
  const high=mix(low+depth*(1-u)**power+lift,matHeight+.947,rise)
  const sway=facing*clamp((feet[0].x-feet[1].x)*35,-19,19)
  // Keep the target COM when arms or the free leg swing. Re-evaluate the
  // same mass distribution as flight, moving the pelvis, never the feet.
  let hipX=state.x+mix(p.hipX-p.x,-facing*mix(.17,.055,rise),absorb)
  const result=g.inertia.sole(pose,g.yaw,g.angle,rig=>{
    for(let i=0;i<4;i++){
      let hipY=high
      for(const a of ankles)hipY=Math.min(hipY,a.y+Math.sqrt(Math.max(0,reach**2-(hipX-a.x)**2)))
      // As the shin tips forward, roll onto the ball of the foot instead
      // of forcing the ankle past its range or translating the whole sock.
      const solve=(j,arm)=>{
        let a=ankles[j],leg=legTo(hipX,hipY,a,facing,tilt,arm,pose.elbow)
        for(let k=0;k<4&&leg.ankle< -30.1;k++){
          const pitch=Math.max(-67,a.pitch+leg.ankle+30)
          a=ankleAt(feet[j],pitch)
          leg=legTo(hipX,hipY,a,facing,tilt,arm,pose.elbow)
        }
        return leg
      }
      const near=solve(0,pose.shoulder-sway),far=solve(1,pose.shoulder+sway)
      const stance={weight:1,hipX,hipY,near,far}
      rig.applyPose(pose,true,0,stance)
      const {center}=measure(rig,'center')
      const delta=state.x-hipX-center.x
      if(i===3||Math.abs(delta)<.0001)return {stance,y:hipY+center.y}
      hipX+=delta
    }
  })
  const {stance,y}=result
  g.stance=stance
  // Keep the common pose representative for tools that display joint angles.
  for(const k of ['hip','knee','ankle'])pose[k]=.5*(stance.near[k]+stance.far[k])
  g.pose=g.basePose=pose
  g.x=state.x
  g.vx=state.v
  g.v=(y-g.airY)/dt
  g.airY=y
}
