import {poses,standing,signed} from '../flight.js'
import {blend} from '../dmt/approach.js'
import {clamp,smooth} from '../dmt/course.js'
import {rad,gravity,seconds,mix,reach,twist,surface,geometry} from './motion.js'
import {shapes} from './connection.js'
import {noSomersaults,sampleSomersaults,saltoName as recognizeSalto,skillLabel} from '../skills.js'

const tau=2*Math.PI
const names={...poses,twist,open:poses.straight}
const duration=.14
const halfTime=.22
const openRate=.36
const rates=new WeakMap()

// Inertia is measured from the same athlete used for flight in Free Play.
// The constant keeps the gymnast steerable during a rapid change of shape.
function envelopes(meter){
  if(!rates.has(meter)){
    const reserve=.15
    const ratio=pose=>(1+reserve)/(reserve+meter(pose))
    rates.set(meter,{open:openRate,straight:1,tuck:ratio(poses.tuck),pike:ratio(poses.pike),
      twist:1.018,puck:ratio(poses.puck)*1.018})
  }
  return rates.get(meter)
}
export function beginSalto(g,impulse){
  g.phase='salto'
  g.t=0
  g.support=''
  g.dent=0
  g.rates=envelopes(g.inertia)
  g.vx=impulse.vx
  g.v=impulse.vy
  const final=g.count===8
  g.duration=(g.v+Math.sqrt(g.v*g.v+2*gravity*(g.airY-surface-(final?1.1:1.17))))/gravity
  const effort=clamp((g.v-5.4)*.153+.008*g.lastSnap,-.17,.15)
  // A longer set carries less angular speed. This is the only angular
  // impulse. The player is free to open early or rotate past vertical.
  g.momentum=(final?5.33:5.4)*(1-effort)
  g.rotation=-g.momentum
  g.yaw=Math.PI
  g.halves=0
  g.somersaultTwists=noSomersaults
  g.turns=[]
  g.hold=Array.from(g.keys).some(k=>shapes[k]===g.type)?g.type:null
  g.started=g.type
  g.shape='set'
  g.rate=1
  g.change=null
  g.tucked=0
  g.piked=0
  g.hasOpened=g.type!=='straight'
  g.puckWeight=0
  g.minimumHold=.095
  g.brace=0
  g.origin={x:g.x,y:g.airY,vy:g.v,angle:g.angle}
}
export function addTwist(g){
  const at=Math.max(g.t,g.turns.at(-1)?.end??0)
  g.turns.push({start:at,end:at+halfTime,from:g.halves+g.turns.length})
}
export function moveSalto(g){
  const t=g.t,from=g.origin
  g.x=from.x+g.vx*t
  g.v=from.vy-gravity*t
  g.airY=from.y+from.vy*t-.5*gravity*t*t
  const previousYaw=g.yaw,previousAngle=g.angle
  const turn=g.turns[0]
  if(turn){
    const u=clamp((t-turn.start)/halfTime)
    g.yaw=(1+turn.from+smooth(u))*Math.PI
    if(t>=turn.end-1e-8){
      g.halves++
      g.turns.shift()
    }
  }
  const hand=g.hold??(t<g.minimumHold?g.started:null)
  const target=g.turns.length?(hand==='tuck'?'puck':'twist'):
    hand??(!g.hasOpened?'straight':'open')
  if(target!==g.shape){
    g.change={at:t-seconds,pose:g.pose,rate:g.rate,wrap:g.puckWeight}
    g.shape=target
  }
  const c=g.change
  const u=smooth((t-c.at)/duration)
  g.rate=mix(c.rate,g.rates[target],u)
  g.rotation=-g.momentum*g.rate
  g.angle+=g.rotation*seconds
  g.somersaultTwists=sampleSomersaults(g.somersaultTwists,
    previousAngle-from.angle,g.angle-from.angle,(previousYaw-Math.PI)/tau,(g.yaw-Math.PI)/tau)
  g.pose=u===1?names[target]:blend(c.pose,names[target],u)
  g.puckWeight=mix(c.wrap,Number(target==='puck'),u)
  if(target==='tuck')g.tucked+=seconds
  if(target==='pike')g.piked+=seconds
  const prepare=(target==='straight'||target==='open')&&!g.turns.length
  const aim=prepare?smooth((.20-g.duration+t)/.176):0
  g.brace+=clamp(aim-g.brace,-seconds/.075,seconds/.10)
  if(g.brace){
    const facing=Math.cos(g.yaw)>0?1:-1
    const hip=7.25+clamp(facing*(8*g.vx-clamp(.62*Math.sin(g.angle)/rad,-12,12)),-24,25)
    const catchPose={...standing,hip,knee:10,ankle:hip+15,lean:3,neck:-3,shoulder:68,spread:24,elbow:14}
    g.pose=blend(g.pose,g.count===8?catchPose:reach,g.brace)
  }
  if(g.v>=0||g.airY>surface+1.42)return
  const body=geometry(g.inertia,g.pose,g.yaw,g.angle)
  if(g.airY>surface+body.low)return
  g.airY=surface+body.low
  const tilt=signed(g.angle)/rad
  const turns=Math.round(-g.angle/tau)
  const folded=g.shape==='pike'||g.shape==='tuck'||g.shape==='puck'
  const reason=turns<1?'Finish the rotation':
    g.turns.length?'Twist earlier':
    g.count<8&&g.halves%2?'Finish a full twist to connect':
    folded||g.brace<.24?'Open earlier':
    Math.abs(tilt)>26||body.low>body.height+.012?tilt<0?'Over-rotated':'Under-rotated':''
  return {reason,turns,tilt}
}
export function openingCue(g){
  if(g.phase!=='salto'||!g.hold||g.hold==='straight'||g.turns.length)return null
  const time=Math.max(0,g.duration-g.t)
  // Account for the unfinished part of a shape change. Integrate
  // smoothstep from the current blend fraction to 1, so the opening
  // marker stays still even while the angular velocity is increasing.
  const u=clamp((g.t-(g.change?.at??0))/duration)
  const deficit=(.5-u+u**3-.5*u**4)*duration
  const fast=g.momentum*g.rates[g.hold],coast=g.momentum*openRate
  const angle=-g.angle-(fast-g.momentum*(g.change?.rate??1))*deficit
  const turns=Math.max(1,Math.floor((angle+fast*time+12*rad)/tau))
  const delay=(tau*turns-.15-angle-time*coast)/(fast-coast)-duration*.5
  return {delay,turns,shape:g.hold}
}
export function saltoName(g,turns){
  const shape=g.tucked>.12?'tuck':g.piked>.12?'pike':'straight'
  const skill=recognizeSalto({flip:turns,twist:g.halves/2,direction:'back'},g.somersaultTwists)
  if(skill==='Full'&&shape==='straight')return skill
  if(skill)return skillLabel({skill,shape})
  const fold={tuck:'Tuck',pike:'Pike',straight:'Layout'}[shape]
  const n=turns>1?turns+'× ':''
  const yaw=g.halves?['','½','1','1½','2','2½','3'][g.halves]??String(g.halves/2):''
  return n+fold+(yaw?' · '+yaw:'')
}
