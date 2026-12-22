import {standing,bodyMeter} from '../flight.js'
import {stepIndex,strikeX,runSpeed,acceleration,blend} from './approach.js'
import {mountEntry} from './entry.js'
import {footProfile} from './landing-motion.js'
import {start,clamp,smooth} from './course.js'

const rad=Math.PI/180,upper=.445,lower=.43
const mix=(a,b,u)=>a+(b-a)*u
// Build the profile once, outside the first playable frame.
const meter=bodyMeter(),sole=footProfile(meter)
const hipAtRest=upper+lower+sole(0).h,touch=.89,push=.898,dip=.129
const steps=[]
function step(i){
  if(steps[i])return steps[i]
  const x=strikeX(i)
  const speed=clamp(Math.sqrt((x-start)*2*acceleration)/runSpeed)
  const contact=.64+.217*speed*speed
  const reach=i ? .098+.115*speed : 0
  return steps[i]={i,x,contact,reach,speed,end:x+contact,next:strikeX(i+1)}
}

// The hips fall into the support leg, then trace a short flight arc.
// Matching the endpoint slopes avoids a vertical snap on either side
// of a strike, regardless of the length of the next stride.
function height(s,x){
  const u=clamp((x-s.x)/s.contact)
  const ground=mix(touch,push,u)-dip*u*(1-u)
  if(x<=s.end)return s.i?ground:mix(hipAtRest,ground,smooth(Math.sqrt(u/.37)))
  const width=s.next-s.end,t=(x-s.end)/width
  return mix(push,touch,smooth(t))+width*t*(1-t)*mix((dip+push-touch)/s.contact,(dip+touch-push)/step(s.i+1).contact,t)
}

// The flat foot's anchor is fixed in track space. Use the same rolling
// sole profile as the landing rig, then solve the two fixed-length bones.
function plant(s,x,hipY,yaw){
  const u=clamp((x-s.x)/s.contact)
  const pitch=-(s.i?4*(1-smooth(u/.26)):0)-60*u*u
  return solve(s.i%2?-1:1,s.reach-(x-s.x),hipY,yaw,pitch,0)
}
function solve(side,target,hipY,yaw,pitch,lift){
  const {dx,h}=sole(pitch)
  // The ankle is 41 mm from the midline. Compensate for the pelvis
  // turning across the lane, so counter-rotation cannot drag the foot.
  const a=(target+dx-side*.041*Math.sin(yaw))/Math.cos(yaw)
  const b=hipY-h-lift
  const k=Math.acos(clamp((a*a+b*b-upper*upper-lower*lower)/(2*upper*lower),-1,1))
  const f=Math.atan2(a,b)+Math.atan2(lower*Math.sin(k),upper+lower*Math.cos(k))
  return [f/rad,k/rad,(f-k)/rad-pitch]
}

// The heel folds under the body before the knee drives forward. Extend
// late and sweep the foot back under the moving hips before touchdown.
function swing(s,x){
  const next=step(s.i+2)
  const u=clamp((x-s.end)/(next.x-s.end))
  s.keys??=swingKeys(s,next)
  return curve(s.keys,u)
}
function swingKeys(s,next){
  const pace=s.speed
  const off=mix(s.end,next.x,.043)
  const lift=solve(s.i%2?-1:1,s.x+s.reach-off+.019,height(s,off),twist(off),-76,.038)
  // Rows are swing fraction, thigh angle, knee flexion and ankle pitch.
  return [[0,...plant(s,s.end,push,twist(s.end))],[.043,...lift],
    [.12,mix(-7,-18,pace),mix(79,64,pace),29],[.245,-4,107,20],
    [.38,33,134,14],[.49,57,124,5],
    [.62,mix(55,76,pace),106,0],[.70,mix(57,74,pace),87,-2],
    [.80,65,56,-3],[.87,50,29,3],[.94,38,24,9],[1,...plant(next,next.x,touch,twist(next.x))]]
}
function curve(keys,t){
  let i=0
  while(i<keys.length-2&&t>keys[i+1][0])i++
  const a=keys[Math.max(i-1,0)],b=keys[i],c=keys[i+1],d=keys[Math.min(i+2,keys.length-1)]
  const span=c[0]-b[0],u=clamp((t-b[0])/span)
  return [1,2,3].map(j=>mix(b[j],c[j],smooth(u))+span*u*(1-u)*mix((c[j]-a[j])/(c[0]-a[0]),(b[j]-d[j])/(d[0]-b[0]),u))
}
function phase(x){
  const i=stepIndex(x),s=step(i)
  return i+(x-s.x)/(s.next-s.x)
}
function twist(x){return rad*4.5*Math.cos(Math.PI*(phase(x)+.23))*smooth((x-start)/.18)}
function run(x){
  const s=step(stepIndex(x))
  const speed=clamp(Math.sqrt((x-start)*2*acceleration)/runSpeed)
  const ready=smooth(Math.sqrt((x-start)/.115))
  const hipHeight=height(s,x)
  // Torso and pelvis lead opposite arms. Keep the gaze down the lane.
  const body=twist(x)/rad
  const u=phase(x)
  const arm=-Math.cos(Math.PI*(u+.305+.37*smooth(1-u*2)))
  // The arms lengthen towards the back and relax at the sides before
  // the hurdle. Keep the support leg on the original footstep clock.
  const settle=smooth((x+6.8)/1.3)*(1-smooth((x+5.5)/1.85))
  const lift=smooth((x+5.35)/1.9)*(1-smooth((x+3.15)/1.4))
  const lean=ready*(mix(25,7,speed)-4*lift)
  const pose={...standing,lean,lumbar:3*ready,chest:-1.5*ready,neck:-lean*.89,
    leanTwist:body,lumbarTwist:-body*1.5,chestTwist:-body*1.7,neckTwist:body*1.7,
    chestSide:2*arm*ready,neckSide:-2*arm*ready,
    shoulderTwist:-18*ready,wrist:-5*ready,spread:6+5*speed+4*lift}
  function side(near){
    const support=near===(s.i%2===0)
    let joints
    if(!s.i&&!support){
      // The first leg starts beside the planted foot, without a previous swing.
      const a=step(1)
      const lift=Math.sin(Math.PI*u)**2
      const pitch=-31*lift-4*smooth(u)
      const target=mix(start,a.x+a.reach,smooth((u-.03)/.97))-x
      joints=solve(-1,target,hipHeight,body*rad,pitch,.163*lift)
    }else if(support&&x<=s.end)joints=plant(s,x,hipHeight,body*rad)
    else joints=swing(support?s:step(s.i-1),x)
    const [hip,knee,ankle]=joints
    const swingArm=arm*(near?1:-1)
    const front=(1+swingArm)/2
    const shoulder=mix(lean-8+mix(34,49,speed)*swingArm,near?-15:-25,settle)
    const elbow=mix(20+60*front,25,settle)
    return {hip,knee,ankle,shoulder:mix(12,mix(shoulder,near?106:-23,lift),ready),
      elbow:mix(3,mix(elbow,near?44:25,lift),ready)}
  }
  return {weight:1,hipHeight,pose,grip:.34*ready*(1-.58*lift),near:side(true),far:side(false)}
}

const entry=mountEntry(meter,sole,curve,run,ordinaryHurdle)

export function stride(g){
  if(g.phase==='landed')return g.stance
  if(g.phase==='run')return run(g.x)
  if(g.phase==='bed'||g.phase==='hurdle')return entry(g)
  return null
}

function ordinaryHurdle(g){
  // Carry the released stride into a single-leg drive, then bring both
  // feet together for the actual pass's two-foot entry on the incline.
  const t=g.t,drive=smooth(t/.12),gather=smooth((t-.07)/.225)
  const x=g.releaseX+g.vx*Math.min(t,.09)*(1-.5*clamp(t/.09))
  const legs=run(x)
  const leading=stepIndex(g.releaseX)%2===1?'near':'far'
  for(const side of ['near','far']){
    const lead=side===leading
    const target={hip:lead?77:-12,knee:lead?96:31,ankle:lead?23:33,shoulder:-22,elbow:26}
    legs[side]=blend(legs[side],target,drive)
  }
  legs.weight=1-gather
  legs.pose=blend(legs.pose,g.pose,smooth(t/.2))
  legs.grip*=1-drive
  legs.hipHeight=mix(legs.hipHeight,.895,drive)
  return legs
}
