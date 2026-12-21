import {standing,poses} from '../flight.js'
import {measure} from '../anatomy.js'
import {stillPose} from '../visuals/stills.js'
import {blend,drive} from '../dmt/approach.js'
import {stride} from '../dmt/stride.js'
import {matHeight,clamp,smooth} from '../dmt/course.js'
import {soleCenter} from '../dmt/landing.js'

export const rad=Math.PI/180,gravity=9.81,surface=matHeight
export const mix=(a,b,u)=>a+(b-a)*u
export const start=-9.65,trackEnd=25.2,matEnd=trackEnd+6
export const plane=x=>x>=-10&&x<=matEnd?surface:0
export const seconds=.005
export const pace=.732026
export const reach={...standing,hip:10,knee:9,ankle:27,lean:6,lumbar:4,neck:-8,shoulder:151,spread:5,elbow:2}
export const lunge={...standing,hip:9,knee:20,ankle:10,lean:11,lumbar:1,neck:-10,shoulder:167,spread:6,elbow:2}
export const set={...poses.takeoff,ankle:55,shoulder:176,spread:4}
export const arch={...standing,hip:-5,knee:7,ankle:54,lean:-11,lumbar:-6,chest:-5,neck:-8,shoulder:163,spread:7,elbow:4}
export const bend={...standing,hip:19,knee:34,ankle:-11,lean:11,lumbar:4,neck:-11,shoulder:131,spread:9,elbow:5}
export const twist=stillPose('twist')
export const laneStride=(x,t)=>stride({x:x-10,t,phase:'run'})
export const running=t=>blend(standing,drive,smooth(t/.24))

// All world distances refer to the centre of mass. The display rig is
// independent, including its fitted grip, fabric and pointed toes.
export function geometry(meter,pose,yaw,angle,legs=null){
  return meter.sole(pose,yaw,angle,(rig,center,sole)=>{
    if(legs){
      rig.applyPose(pose,true,0,legs)
      const b=measure(rig)
      center=b.center
      sole={dx:b.footX-center.x,height:center.y-b.minY}
    }
    const {ankle,head}=rig.joints
    const a=ankle.matrixWorld.elements
    const wrists=rig.sides.map(s=>s.wrist.matrixWorld.elements)
    const fingers=rig.sides.map(s=>s.hand.matrixWorld.elements)
    const palm=center.y+.032-Math.min(wrists[0][13],wrists[1][13])
    const finger=center.y+.017-Math.min(fingers[0][13],fingers[1][13])
    const handX=.5*(wrists[0][12]+wrists[1][12])-center.x
    const skull=center.y+.114-head.matrixWorld.elements[13]
    const low=Math.max(sole.height,skull,palm,finger)
    return {...sole,low,skull,palm,finger,handX,ankle:a[12]-center.x,cx:center.x,cy:center.y}
  })
}
export function gait(hip,knee,ankle,shoulder=167,elbow=2){return {hip,knee,ankle,shoulder,elbow}}
export const split={weight:1,near:gait(39,38,5),far:gait(-25,18,54)}
export function legsBetween(a,b,s){
  const part=side=>blend(a[side],b[side],s)
  return {weight:1,near:part('near'),far:part('far')}
}

// Clockwise pitch travels down the runway. With the half turn complete
// the gymnast faces back down the track. Use the same rolling sock as
// Double Mini to fix the support in the world while the ankle unrolls.
export function foot(meter,profile,pose,pitch){
  const angle=-pitch*rad
  const body=geometry(meter,pose,Math.PI,angle)
  const roll=profile(pose.hip-pose.knee-pose.ankle+pitch)
  return {pose,angle,yaw:Math.PI,legs:null,body,dx:body.ankle+roll.dx-soleCenter}
}
export function standOn(g,plant,f,dent=0){
  g.x=plant-f.dx
  g.airY=surface+f.body.height-dent
  g.pose=f.pose
  g.angle=f.angle
  g.yaw=f.yaw
  g.legs=null
}

// Non-uniform, shape-preserving cubic splines. Individual keys describe
// joint angles at support events. They never prescribe a landing position.
function spline(rows){
  const points=rows.map(([u,pitch,pose])=>({u,pitch,pose:{...standing,ankle:73,elbow:0,spread:3,...pose}}))
  const keys=Object.keys(standing)
  const series=key=>{
    const values=points.map(p=>key==='pitch'?p.pitch:p.pose[key])
    const slopes=points.slice(1).map((p,i)=>(values[i+1]-values[i])/(p.u-points[i].u))
    const tangents=points.map((_,i)=>{
      if(i===0)return slopes[0]
      if(i===slopes.length)return slopes[i-1]
      const a=slopes[i-1],b=slopes[i]
      return a*b<=0?0:2*a*b/(a+b)
    })
    return {key,values,tangents}
  }
  const coeffs=['pitch',...keys].map(series)
  return u=>{
    let j=1
    while(j<points.length-1&&u>points[j].u)j++
    const i=j-1,d=points[j].u-points[i].u,t=clamp((u-points[i].u)/d)
    const a=t*(1-t)*(1-t)*d,b=-t*t*(1-t)*d,c=smooth(t)
    const pose={}
    let pitch=0
    for(const {key,values,tangents} of coeffs){
      const v=mix(values[i],values[j],c)+a*tangents[i]+b*tangents[j]
      if(key==='pitch')pitch=v
      else pose[key]=v
    }
    return {pose,pitch}
  }
}
const handstand={shoulder:180,spread:2,neck:-10}
const post={hip:29,lean:7,lumbar:10,middle:6,chest:4,shoulder:177,neck:-8}
const close={hip:36,lean:12,lumbar:12,middle:7,chest:4,shoulder:154,neck:-9,ankle:62}
const press={hip:5,lean:1,lumbar:2,neck:-11,shoulder:180,spread:2}
const finish=[1,344,reach]
const flic=spline([
  [0,19,arch],
  [.16,63,{hip:-14,lean:-21,lumbar:-13,middle:-8,chest:-8,neck:-12,shoulder:184}],
  [.32,110,{hip:-13,lean:-21,lumbar:-13,middle:-7,chest:-6,shoulder:183,neck:-13}],
  [.38,133,{hip:-9,lean:-15,lumbar:-7,middle:-3,chest:-2,shoulder:181,neck:-12}],
  [.452,164,{...handstand,lean:-6,lumbar:-3,middle:-1,hip:-3}],[.50,180,handstand],[.62,207,press],[.748,253,post],[.875,301,close],finish
])
const roundoff=spline([
  [0,13,lunge],
  [.135,47,{hip:12,knee:9,lean:14,neck:-10,shoulder:173,spread:8}],
  [.28,98,{hip:1,knee:3,hipSide:29,lean:8,neck:-9,shoulder:177,spread:7}],
  [.40,147,{hip:0,hipSide:11,lean:-3,lumbar:-3,neck:-8,shoulder:178,spread:3}],
  [.525,179,handstand],[.628,209,press],[.76,256,post],[.89,305,close],finish
])
const whip=spline([
  [0,19,arch],
  [.16,71,{hip:-9,lean:-19,lumbar:-12,middle:-8,chest:-4,neck:-10,shoulder:121,elbow:11,spread:18}],
  [.34,128,{hip:-11,lean:-13,lumbar:-11,middle:-7,chest:-3,neck:-6,shoulder:41,elbow:12,spread:19}],
  [.51,183,{hip:-4,lean:-1,lumbar:-3,neck:1,shoulder:8,elbow:4,spread:6}],
  [.71,250,{hip:9,lean:8,lumbar:7,middle:3,neck:1,shoulder:21,elbow:4,spread:9}],
  [.88,305,{hip:21,lean:9,lumbar:8,neck:-6,shoulder:95,elbow:7,spread:13,ankle:61}],finish
])
const curves={roundoff,flic,whip}
export function keyPose(type,u,quality=0){
  const round=type==='roundoff'
  const {pose,pitch}=curves[type](u)
  const yaw=round?Math.PI*smooth((u-.06)/.37):Math.PI
  let legs=null
  if(round&&u<.535){
    // Sweep the trailing leg up first, then close both heels over the hands.
    const a=smooth(u/.21),b=smooth((u-.21)/.325)
    const spread=(side,key,peak)=>mix(mix(split[side][key],peak,a),pose[key],b)
    const limb=(side,d)=>gait(spread(side,'hip',d*42),spread(side,'knee',2),
      spread(side,'ankle',73),pose.shoulder,pose.elbow)
    legs={weight:1,near:limb('near',1),far:limb('far',-1)}
  }
  if(type!=='whip'){
    // Extend the wrists before loading and unroll as the shoulders push
    // away. In the hand-support interval the fingers lie along the track.
    const load=smooth((u-.18)/.16)*(1-smooth((u-.65)/.13))
    const spine=pose.lean+pose.lumbar+pose.middle+pose.chest
    pose.wrist=clamp(450-pitch+spine-pose.shoulder-pose.elbow,0,110)*load
    pose.wristTwist=-90*load
  }
  // A timed drive sharpens the closing part of the movement. Both
  // versions meet the same foot position at the instant of contact.
  const snap=quality*Math.sin(Math.PI*clamp((u-.63)/.37))**2
  pose.hip+=snap*8
  pose.lumbar+=snap*3
  return {pose,yaw,legs,angle:-pitch*rad}
}
export function samplePose(meter,type,u,quality){
  const frame=keyPose(type,u,quality)
  return {...frame,body:geometry(meter,frame.pose,frame.yaw,frame.angle,frame.legs)}
}
