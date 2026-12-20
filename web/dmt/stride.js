import {runPhase,runSpeed,acceleration} from './approach.js'
import {start,clamp,smooth} from './course.js'

const degree=180/Math.PI,rad=1/degree
const upper=.445,lower=.43
const mix=(a,b,u)=>a+(b-a)*u
const key=(u,a,b,c,d)=>.5*(2*b+(c-a)*u+(2*a-5*b+4*c-d)*u*u+(-a+3*b-3*c+d)*u**3)
// The stance leg is solved from a planted toe and a rolling heel. The swing
// leg follows the heel lift, drive, extension and recovery of a running step.
function stance(t,travel){
  const roll=52*smooth((t-.32)/.68)
  const sin=Math.sin(roll*rad),cos=Math.cos(roll*rad)
  const x=travel*(.47-t)-(.19*cos-.055*sin)
  const ankle=.19*sin+.056*cos+.016
  const y=.87+.02*t-.066*Math.sin(Math.PI*t)-ankle
  const knee=Math.acos(clamp((x*x+y*y-upper*upper-lower*lower)/(2*upper*lower),-1,1))
  const hip=Math.atan2(x,y)+Math.atan2(lower*Math.sin(knee),upper+lower*Math.cos(knee))
  return [hip*degree,knee*degree,(hip-knee)*degree+roll]
}
function leg(u,span,travel,speed){
  const shoulder=19-61*Math.cos((u+.095)*Math.PI*2)
  const elbow=77+18*Math.cos((u+.42)*Math.PI*2)
  const swing=(u-span)/(1-span)
  if(swing<=0){
    const [hip,knee,ankle]=stance(u/span,travel)
    return {hip,knee,ankle,shoulder,elbow}
  }
  const rows=[stance(1,travel),[-1,79,22],[25,121,18],[64,119,11],
    [mix(58,81,speed),93,3],[72,68,-3],[59,39,0],stance(0,travel)]
  const frame=swing*(rows.length-1)
  const i=Math.floor(frame)
  const angle=k=>key(frame-i,rows[Math.max(0,i-1)][k],rows[i][k],rows[i+1][k],rows[Math.min(i+2,rows.length-1)][k])
  return {hip:angle(0),knee:angle(1),ankle:angle(2),shoulder,elbow}
}
function recoveryStep(g){
  // The leading foot catches the landing. The other foot follows after
  // weight transfer. Solve both knees from the two planted ankle targets.
  const d=g.stepDistance*Math.sign(Math.cos(g.yaw))
  const pose=g.pose
  const a=pose.hip*rad,b=(pose.hip-pose.knee)*rad
  const footAngle=b-pose.ankle*rad
  const standingX=upper*Math.sin(a)+lower*Math.sin(b)
  const standingY=upper*Math.cos(a)+lower*Math.cos(b)
  function reach(t){
    const u=clamp(t)
    const x=standingX+d*smooth(u)-g.shift*Math.sign(Math.cos(g.yaw))
    const y=standingY-.095*Math.sin(Math.PI*u)
    const k=Math.acos(clamp((x*x+y*y-upper*upper-lower*lower)/(2*upper*lower),-1,1))
    const angle=Math.atan2(x,y)+Math.atan2(lower*Math.sin(k),upper+lower*Math.cos(k))
    return {hip:angle*degree,knee:k*degree,ankle:(angle-k-footAngle)*degree,shoulder:pose.shoulder,elbow:pose.elbow}
  }
  return {weight:1,near:reach((g.t-.08)/.22),far:reach((g.t-.26)/.24)}
}
export function stride(g){
  if(g.phase==='landed'&&g.stepDistance&&g.t<.51)return recoveryStep(g)
  if(g.phase!=='run'&&g.phase!=='hurdle')return null
  const gather=g.phase==='hurdle'?smooth(g.t/.235):0
  if(gather>=1)return null
  const x=g.phase==='run'?g.x:g.releaseX+Math.min(.33,g.t*3)
  const fast=clamp((x-start)*2*acceleration/runSpeed**2)
  const span=mix(.318,.226,fast),distance=2*mix(.97,1.87,fast)*span
  const phase=(runPhase(x)+.005)%1
  const local=phase%.5
  const stance=clamp(local/span)
  const flight=clamp((local-span)/(.5-span))
  const hipHeight=.87+.02*(stance-flight)-.066*Math.sin(Math.PI*stance)+.05*Math.sin(Math.PI*flight)
  const weight=(g.phase==='run'?smooth(g.t/.27):1)*(1-gather)
  return {weight,hipHeight,near:leg(phase,span,distance,fast),far:leg((phase+.5)%1,span,distance,fast)}
}
