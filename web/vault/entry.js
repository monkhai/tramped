import {standing} from '../flight.js'
import {clamp,smooth,trackHeight,start} from '../dmt/course.js'
import {acceleration,blend,strikeX} from '../dmt/approach.js'
import {soleCenter} from '../dmt/landing.js'
import {stride} from '../dmt/stride.js'
import {keyPose,geometry,legsBetween} from '../tumbling/motion.js'
import {rad,mix,deck,handMat,boardYaw,tableYaw,launchYaw,family} from './course.js'

const arc=(a,b,u,d)=>mix(a,b,u)+4.905*d*d*u*(1-u)
const hands=b=>Math.max(b.palm,b.finger)
const pose=changes=>({...standing,ankle:65,shoulder:177,elbow:1,spread:3,...changes})
const direct=pose({hip:18,knee:12,ankle:19,lean:19,lumbar:5,neck:-13,shoulder:129,spread:12})
const back=pose({hip:13,knee:10,ankle:22,lean:12,lumbar:5,neck:-9,shoulder:157})
const load=pose({hip:22,knee:33,ankle:-7,lean:11,lumbar:3,neck:-12,shoulder:157})
const punch=pose({hip:1,knee:3,ankle:37,lean:10,neck:-9,shoulder:161})
const flic=pose({hip:-6,knee:4,ankle:41,lean:-12,lumbar:-7,middle:-5,chest:-4,neck:-9,shoulder:181})
const handstand=pose({ankle:73,neck:-10,shoulder:180,elbow:0,spread:1})
const measure=(g,p)=>({...p,body:geometry(g.inertia,p.pose,p.yaw,p.angle,p.legs)})

// Resolve the board anchor from the rolling sock, so a heel lift never
// moves the board or translates the gymnast by the length of the foot.
function onBoard(g,u){
  const e=g.entry,round=e.round
  const a=smooth(u/.43),b=smooth((u-.43)/.57)
  const p=blend(blend(round?back:direct,load,a),round?flic:punch,b)
  const angle=((round?-360:0)+mix(round?16:14,round?-16:-20,u))*rad
  const f=measure(g,{pose:p,angle,yaw:boardYaw(e)})
  const tilt=angle/rad+(round?360:0),sign=round?-1:1
  const roll=g.profile(p.hip-p.knee-p.ankle+sign*tilt)
  f.dx=f.body.ankle+sign*(soleCenter-roll.dx)
  return f
}

// Project the table normal into the supporting forearm's local frame.
// A backward reach needs turned-out hands. Flexion alone would put the
// gymnast on the fingertips or require a wrist angle over 140 degrees.
function palms(p,pitch,yaw,side,flex){
  const theta=pitch*rad,across=Math.abs(Math.sin(yaw))
  const spread=(1+across*7)*rad
  const x=Math.sin(theta)*Math.cos(yaw),z=-Math.sin(theta)*across
  const up=-Math.cos(theta)*Math.cos(spread)-z*Math.sin(spread)
  const out=-Math.cos(theta)*Math.sin(spread)+z*Math.cos(spread)
  const roll=(side?-34:Math.cos(yaw)<0?76:4)*rad
  const forward=x*Math.cos(roll)+out*Math.sin(roll)
  const normal=out*Math.cos(roll)-x*Math.sin(roll)
  const length=Math.hypot(up,forward)
  // The contact rig's fingertip radius is 15 mm smaller than its palm.
  const bend=Math.atan2(up,forward)-Math.asin(.015/(.179*length))
  p.elbowTwist=roll/rad*flex
  p.wrist=clamp(bend/rad,18,108)*flex
  p.wristTwist=-Math.atan2(length,normal)/rad*flex
}

// Do not squeeze a full turn into a smoothstep's short, fast middle.
// Ramp to a steady twist rate and decelerate before hand contact.
function turn(u){
  const ramp=.13
  const area=t=>t<ramp?t*t/(2*ramp):t-ramp/2
  return u<.5?area(u)/(1-ramp):1-area(1-u)/(1-ramp)
}

// First flight and block share a continuous arm line. At a side-on
// plant the first palm takes the load before the second one joins it.
function reach(g,u,block){
  const e=g.entry,front=!e.round
  const yaw=block?mix(tableYaw(e),launchYaw(e),turn(clamp(u/.82))):
    mix(boardYaw(e),tableYaw(e),turn(u))
  const pitch=block?mix(g.family.pitch,g.family.release,u):
    mix(front?20:16,g.family.pitch,u)-(front?0:10)*Math.sin(Math.PI*u)*u
  const angle=-(pitch+(front?0:360))*rad
  const open=block?1:smooth(u)
  const p=blend(front?punch:flic,handstand,open)
  const arch=front?0:Math.sin(Math.PI*u)*(block?0:1)
  p.lean-=arch*12
  p.lumbar-=arch*6
  p.hip-=arch*6
  p.spread+=Math.abs(Math.sin(yaw))*7
  // Flex the wrist into the support plane, then peel it off on release.
  const flex=block?1:smooth((u-.37)/.63)
  palms(p,block?pitch:g.family.pitch,block?yaw:tableYaw(e),e.on%2,flex)
  // In a full-on back handspring, keep the reach short until the turn
  // clears the leading hand. Extend the shoulders into the plant.
  if(!block&&e.round&&e.on===4)p.shoulder-=32*smooth((u-.40)/.32)*(1-smooth((u-.78)/.22))
  return measure(g,{pose:p,yaw,angle,flex})
}

const roundOn=.39,roundOff=.628
function roundPose(g,u){
  const f=keyPose('roundoff',u,g.hurdleQuality??1)
  // Load one palm while the shoulders are still turning, then bring
  // the second palm down before the legs meet over the hand mat.
  f.yaw=Math.PI*smooth((u-.085)/.405)
  // Finish the snap on the raised board, facing back up the runway.
  f.pose=blend(f.pose,back,smooth((u-.76)/.24))
  f.flex=smooth((u-.18)/.16)*(1-smooth((u-.65)/.13))
  return measure(g,f)
}

function runFrame(g,x,gather=0){
  const legs=stride({phase:'run',x})
  // Begin the arm swing on Jump, without changing either foot's anchor.
  for(const arm of [legs.near,legs.far]){
    arm.shoulder=mix(arm.shoulder,86,gather)
    arm.elbow=mix(arm.elbow,25,gather)
  }
  return measure(g,{legs,pose:legs.pose,yaw:0,angle:0})
}

// Both hurdles leave the same sprint on a toe-off. A round-off needs
// the extra stride's distance for the hand plant. Changing the mount
// mid-run must never move the runner, change speed or restart the gait.
const run=7.65,origin=-22.52
const distanceToHurdle=round=>strikeX(round?9:10)+.857-start
const sprintTime=length=>length/run+run/(2*acceleration)
export const roundRunTime=sprintTime(distanceToHurdle(true))
// Press on the same stride for either approach. A direct entry then
// finishes one more running step while a round-off dives for the mat.
export const jumpTime=roundRunTime-.125
export const jumpWindow=.09
export const jumpStripe={
  x:origin+run*(jumpTime-run/(2*acceleration)),
  width:2*run*jumpWindow
}

// The board stays put when the player turns in the hurdle. Reach a
// different spot on the table according to the angle and time in flight.
export function planEntry(g){
  const e=g.entry
  g.family=family(e)
  const {speed}=g.family
  const on=onBoard(g,0),off=onBoard(g,1),plant=reach(g,0,true)
  const preflight=e.round?(e.on>=3?.245:.19):e.on===4?.22:.165
  const board=e.round?-1.31:-1.76
  const hand=board-off.dx+plant.body.leadX+speed*(e.round?.90:.80)*preflight
  const arrival={x:board-on.dx,y:deck+on.body.height}
  const round=e.round?.46:0
  let end=arrival,link
  if(round){
    const first=roundPose(g,0),a=roundPose(g,roundOn),b=roundPose(g,roundOff)
    const palm=arrival.x-speed*(1-roundOff)*round+b.body.leadX
    link={palm,foot:first.body.dx,x0:palm-a.body.leadX,x1:palm-b.body.leadX,
      y0:handMat+hands(a.body),y1:handMat+hands(b.body)}
    end={x:link.x0-run*roundOn*round,y:trackHeight+first.body.height}
  }
  // The stride tracks the hips. The hurdle carries the centre of mass
  // at board speed, or at run speed into the round-off lunge.
  const length=distanceToHurdle(e.round)
  const takeoff=origin+length+runFrame(g,start+length,1).body.cx
  const hurdle=(end.x-takeoff)/(round?run:speed)
  return {board,hand,arrival,end,link,length,origin,
    runTime:sprintTime(length),hurdle:Math.round(hurdle/g.stepSize)*g.stepSize,round,boardTime:.105,preflight,
    from:{x:board-off.dx,y:deck+off.body.height},
    to:{x:hand-plant.body.leadX,y:g.tableHeight+hands(plant.body)}}
}

function place(g,f,x,y,support='',contactX=0){
  g.pose=f.pose
  g.legs=f.legs??null
  g.flex=f.flex??0
  g.angle=f.angle
  g.yaw=f.yaw
  g.x=x
  g.airY=y
  g.support=support
  g.contactX=contactX
}

export function runPose(g,t){
  const {length}=g.plan
  g.vx=Math.min(run,t*acceleration)
  const distance=clamp(g.vx*(t-.5*g.vx/acceleration),0,length)
  const gather=g.jumpAt==null?0:smooth((t-g.jumpAt)/clamp(roundRunTime-g.jumpAt,.10,.28))
  const f=runFrame(g,start+distance,gather)
  place(g,f,origin+distance+f.body.cx,trackHeight+Math.max(f.body.height,f.legs.hipHeight+f.body.cy))
}

export function hurdlePose(g,u){
  const a=g.takeoff,{end,hurdle}=g.plan
  const round=g.entry.round
  const dest=round?roundPose(g,0):onBoard(g,0)
  const drive=smooth(u/.44),gather=smooth((u-.36)/.64)
  const arms=round?158:135
  const knee={near:{hip:81,knee:87,ankle:20,shoulder:arms,elbow:8},
    far:{hip:-12,knee:49,ankle:47,shoulder:arms-12,elbow:12}}
  const p=blend(blend(a.pose,pose({lean:4,neck:-6,spread:25}),drive),dest.pose,gather)
  // Pull the trailing heel through under a high knee before reaching
  // both feet forward. Extending it directly would clip the board lip.
  const lift=legsBetween(a.legs,round?knee:{near:knee.far,far:knee.near},drive)
  const together={hip:57,knee:60,ankle:6,shoulder:146,elbow:5}
  const legs=round?legsBetween(lift,dest.legs,gather):
    legsBetween(legsBetween(lift,{near:together,far:together},smooth((u-.34)/.36)),
      {near:direct,far:direct},smooth((u-.70)/.30))
  legs.grip=a.legs.grip*(1-drive)
  const f=measure(g,{pose:p,angle:dest.angle*gather,yaw:0,legs})
  const h=arc(a.y,end.y,u,hurdle)
  place(g,f,mix(a.x,end.x,u),Math.max(trackHeight+f.body.height,h))
}

export function roundoffPose(g,u){
  const {link:l,end,arrival,round:d}=g.plan
  const f=roundPose(g,u),b=f.body
  if(u<roundOn){
    const t=u/roundOn
    // The lunge pivots over one foot before the first hand takes over.
    const x=mix(end.x+l.foot-b.dx,mix(end.x,l.x0,t),smooth((u-.13)/.14))
    place(g,f,x,Math.max(arc(end.y,l.y0,t,d*roundOn),
      trackHeight+b.height,handMat+hands(b)))
  }else if(u<=roundOff){
    place(g,f,l.palm-b.leadX,handMat+hands(b),'runway',l.palm)
  }else{
    const t=(u-roundOff)/(1-roundOff)
    place(g,f,mix(l.x1,arrival.x,t),Math.max(arc(l.y1,arrival.y,t,d*(1-roundOff)),
      handMat+hands(b),deck+b.height))
  }
}

export function boardPose(g,u){
  const f=onBoard(g,u)
  const k=g.entry.round?.055:.065
  g.depth=k*(.78+.22*g.hurdleQuality)*Math.sin(Math.PI*u)
  place(g,f,g.plan.board-f.dx,deck+f.body.height-g.depth,'board',g.plan.board)
  g.vx=g.family.speed
}
export function preflightPose(g,u){
  const {from,to,preflight}=g.plan
  const f=reach(g,u,false)
  const y=arc(from.y,to.y,u,preflight)
  place(g,f,mix(from.x,to.x,u),Math.max(deck+f.body.height,y))
}
export function tablePose(g,u){
  const f=reach(g,u,true)
  const x=g.plan.hand
  place(g,f,x-f.body.leadX,g.tableHeight+hands(f.body),'table',x)
}
