import {MathUtils} from 'three'
import {poses} from '../flight.js'
import {SpringFlight} from '../spring-flight.js'
import {flatReach} from '../spring-bed.js'
import {armReach,feetPose,flatPose} from './contact.js'

const {clamp,lerp}=MathUtils

// Only visual channels cross a display interval. Keyboard/touch state,
// landing verdicts, the session clock and energy all stay on the live tick.
function geometry(game){
  const {x,h,airY,hullY,angle,yaw,puckWeight=0,phase,support,surface}=game
  let pose=phase==='bed'&&support==='feet'?feetPose(game):flatPose(game)
  if(phase==='air'&&game.action==='takeoff'&&game.liftoffSupport==='feet'){
    pose=blendPose(poses.straight,pose,armReach(game))
  }
  // The final tick of a shape blend can be reassigned to a different
  // collision shape on impact. A shorter collision radius is not lift.
  const sin=Math.sin(angle)
  const flat=MathUtils.smoothstep(Math.abs(sin),.60,.88)
  const side=sin*Math.cos(yaw)<0?'front':'back'
  const low=flat?lerp(hullY,airY-flatReach(side,angle),flat):hullY
  return {x,h,airY,hullY:low,angle,yaw,puckWeight,pose,surface,phase,t:game.t,v:game.v,spin:game.spin}
}

// A checkpoint can be retained for a late key release. Never recycle a
// mutable spring array under a replay. Pose objects are already immutable.
export class PlayableSpring extends SpringFlight {
  get fraction(){return clamp(this.buffer/this.stepSize,0,1)}
  get displayHeight(){
    return this.previousFrame&&!this.fall?lerp(this.previousFrame.h,this.h,this.fraction):this.h
  }
  reset(){
    super.reset()
    this.previousFrame=null
  }
  step(dt){
    if(this.phase!=='ready'&&!this.fall){
      const frame=geometry(this)
      frame.surface={...frame.surface,heights:frame.surface.heights.slice()}
      this.previousFrame=frame
    }
    super.step(dt)
  }
}

function blendPose(a,b,u){
  if(a===b||u===1)return b
  if(u===0)return a
  const pose={}
  for(const key in b)pose[key]=lerp(a[key]??b[key],b[key],u)
  return pose
}

// The screen samples the two adjacent simulation ticks even if several
// ticks ran since the last draw. Never integrate a fractional physics tick.
export function springFrame(game){
  if(!game.surface||game.fall)return game
  const frame=geometry(game),prev=game.previousFrame
  if(prev){
    const u=game.fraction
    for(const key of ['x','h','airY','hullY','puckWeight','v','spin']){
      frame[key]=lerp(prev[key],frame[key],u)
    }
    frame.t=lerp(prev.phase===frame.phase?prev.t:0,frame.t,u)
    for(const key of ['angle','yaw']){
      const d=frame[key]-prev[key]
      frame[key]=prev[key]+u*Math.atan2(Math.sin(d),Math.cos(d))
    }
    frame.pose=blendPose(prev.pose,frame.pose,u)
    const a=prev.surface.heights,b=frame.surface.heights
    const heights=new Float64Array(b.length)
    for(let i=0;i<b.length;i++)heights[i]=lerp(a[i],b[i],u)
    frame.surface={...frame.surface,heights}
  }
  const {support,action,activeShape,nextShape,turns,liftoffSupport,curve}=game
  return Object.assign(frame,{support,action,activeShape,nextShape,turns,liftoffSupport,curve})
}
