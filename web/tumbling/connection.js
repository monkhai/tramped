import {blend} from '../dmt/approach.js'
import {clamp,smooth} from '../dmt/course.js'
import {gravity,rad,surface,seconds,mix,foot,standOn,samplePose,arch,reach,bend,set} from './motion.js'

const handHeight=b=>Math.max(b.palm,b.finger)
const arc=(a,b,t,time)=>mix(a,b,t)+.5*gravity*time*time*t*(1-t)
export const connectors={ArrowLeft:'flic',ArrowRight:'whip'}
export const shapes={KeyS:'tuck',KeyD:'pike',KeyF:'straight'}
export const labels={roundoff:'Round-off',flic:'Flic',whip:'Whip',straight:'Layout',pike:'Pike',tuck:'Tuck'}
export const isLink=type=>type==='whip'||type==='flic'||type==='roundoff'
export const snaps={ideal:.072,radius:.115}
export const snapAt=remaining=>smooth(1-Math.abs(remaining-snaps.ideal)/snaps.radius)
export const onTime=quality=>quality>=.5
export const period=t=>Math.round(t/seconds)*seconds

// The free arcs meet the two ends of a fixed hand plant. During support
// solve the body's translation *from* its wrists, including the small
// compression of the rod floor. There is no world-space distance target.
export function beginLink(g,type){
  const round=type==='roundoff',whip=type==='whip'
  const v=g.vx
  const duration=period((round?.455:whip?.435:.414)*(6.55/v)**.68)
  const start=samplePose(g.inertia,type,0).body
  const end=samplePose(g.inertia,type,1).body
  const link={x:g.x,y0:start.height,y1:end.height,v}
  if(!whip){
    const on=round?.40:.38,off=round?.628:.62
    const entry=samplePose(g.inertia,type,on).body
    const exit=samplePose(g.inertia,type,off).body
    const palm=g.x+v*on*duration+entry.handX
    Object.assign(link,{on,off,palm,yIn:handHeight(entry),yOut:handHeight(exit),xOut:palm-exit.handX})
  }
  g.halves=0
  g.phase='link'
  g.link=link
  g.duration=duration
  g.t=0
  g.support=''
  g.dent=0
  g.snapBlend=0
  moveLink(g)
}
export function moveLink(g){
  const {link:l,duration:d,type}=g
  const u=clamp(g.t/d)
  g.snapBlend+=clamp(g.quality-g.snapBlend,0,.15)
  const {pose,yaw,angle,legs,body:b}=samplePose(g.inertia,type,u,g.snapBlend)
  let h
  g.dent=0
  g.support=''
  if(type==='whip'){
    g.x=l.x+l.v*u*d
    h=arc(l.y0,l.y1,u,d)
  }else if(u<l.on){
    g.x=l.x+l.v*u*d
    h=arc(l.y0,l.yIn,u/l.on,d*l.on)
  }else if(u<=l.off){
    const time=(u-l.on)/(l.off-l.on)
    g.support='hands'
    g.contactX=l.palm
    g.dent=.023*Math.sin(Math.PI*time)**2
    g.x=l.palm-b.handX
    h=handHeight(b)
  }else{
    g.x=l.xOut+l.v*(u-l.off)*d
    h=arc(l.yOut,l.y1,(u-l.off)/(1-l.off),d*(1-l.off))
  }
  g.airY=surface+Math.max(b.low,h)-g.dent
  g.pose=pose
  g.legs=legs
  g.yaw=yaw
  g.rotation=u>0?(angle-g.angle)/seconds:0
  g.angle=angle
  g.vx=l.v
  // The feet close faster than the COM rises from hand support. Load
  // accounts for this closing speed, even in a low handspring.
  g.v=type==='whip'?((l.y1-l.y0)/d+gravity*d*(.5-u)):-.35-Math.abs(g.rotation)*.19
}

// Choose the release impulse only once, after absorbing the strike. The
// connectors retain different fractions of forward speed. Body angle,
// vertical speed and a well-timed snap all change the next takeoff.
export function beginPunch(g,plant){
  const incoming={pose:g.pose,pitch:-Math.atan2(Math.sin(g.angle),Math.cos(g.angle))/rad,
    vx:g.vx,down:Math.max(0,-g.v),rotation:g.rotation}
  const high=g.phase==='salto'
  g.phase='punch'
  g.t=0
  g.duration=period(high?.145:.110)
  g.plant=g.contactX=plant
  g.support='feet'
  g.dent=0
  g.incoming=incoming
  g.load=Math.min(.083,.027+.005*incoming.down+.0027*incoming.vx)
  g.commit=null
  g.yaw=Math.PI
  g.angle=-incoming.pitch*rad
  g.legs=null
  g.puckWeight=0
}
export function movePunch(g){
  const u=clamp(g.t/g.duration),i=g.incoming
  const compressed=.5
  const takeoff=g.commit&&!isLink(g.commit)
  const b=smooth(u/compressed),a=smooth((u-compressed)/(1-compressed))
  const pose=u<compressed?blend(i.pose,bend,b):blend(bend,takeoff?set:arch,a)
  const pitch=u<compressed?mix(i.pitch,0,b):mix(0,takeoff?5:19,a)
  g.dent=g.load*Math.sin(Math.PI*u)**2
  standOn(g,g.plant,foot(g.inertia,g.profile,pose,pitch),g.dent)
  g.v=i.down*-Math.cos(u*Math.PI)
  g.rotation=i.rotation*(1-b)
}

export function impulse(g){
  const {vx,down,pitch}=g.incoming
  const hit=Math.cos(clamp((pitch+16)*rad,-.88,.88))
  const whip=g.commit==='whip'
  const retention=whip?.773:.738
  const work=(whip?8.95:8.4)+3.1*g.quality
  const horizontal=retention*vx*vx+.34*down*down+work
  const speed=clamp(Math.sqrt(horizontal)*hit,3.8,7.55)
  if(isLink(g.commit))return {vx:speed}
  // A set exchanges travel for lift. The final, steeper block gives
  // more vertical speed. A transition needs enough travel to continue.
  const final=g.count===7
  const carry=speed*(final?.377:.514)
  const upward=Math.sqrt((speed*speed-carry*carry)*.60+6.25+1.9*g.quality)
  return {vx:carry,vy:upward}
}
export const strike=g=>g.x+foot(g.inertia,g.profile,reach,-16).dx
