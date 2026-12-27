import {frame} from '../dmt/replay.js'
import {sampleApproach} from './approach.js'
import {sampleReplay} from './replay.js'

// Cross a takeoff or strike in the outgoing coordinate system. The next
// support, dent, phase clock and camera lock begin at the contact tick.
// The sheet continues through release at full strength before it rings.
function endpoint(a,b,h){
  if(a.phase!==b.phase)return {...a,t:a.t+h,x:b.x,airY:b.airY,vx:b.vx,v:b.v,
    pose:b.pose,angle:b.angle,yaw:b.yaw,puckWeight:b.puckWeight,
    surface:a.phase==='bed'?b.surface:a.surface,depth:b.depth}
  if(a.footfalls!==b.footfalls){
    // Finish the swing without dragging the new footprint across the mat.
    return {...b,footfalls:a.footfalls,matX:a.matX,matDent:0}
  }
  return b
}

// Flight.advance already visits the tick immediately before the displayed
// one, even when a draw spans multiple steps or an input splits the frame.
// Carry the same one-tick delay from the first stride through the salute.
export function liveSample(){
  let previous,source
  function beforeStep(game){
    source=game
    previous=game.phase==='ready'||game.fall?null:frame(game)
  }
  function sample(s,game,dt=game.buffer){
    // A delayed input can replace the spring state within the same pass.
    // Keep the last real display endpoint if the ticks are still adjacent.
    const h=game.stepSize
    if(!previous||source!==game||s.fall||
       Math.abs(s.total-previous.total-h)>1e-9||dt>=h)return s
    if(dt<=0)return previous
    let a=previous
    const u=dt/h
    if(a.run||a.phase==='hurdle'){
      // Keep the pre-block velocity for the incoming stride. The real
      // endpoint includes any vertical correction at the incline.
      const picture=sampleApproach(a,{stepSize:h,buffer:dt,gravity:game.gravity})
      if(a.phase==='hurdle')picture.airY=a.airY+(s.airY-a.airY)*u
      return picture
    }
    if(a.phase==='landed'&&!a.stance&&s.stance){
      // The first settled step changes from mass to hip anchoring. The
      // landing plan already measured the hips in the actual impact pose.
      const {hipX,hipY}=game.landing
      a={...a,stance:{hipX,hipY,weight:1,near:a.pose,far:a.pose}}
    }
    const picture=sampleReplay([a,endpoint(a,s,h)],u)
    // Replay keeps the recorded timestamp. The live shutter follows the
    // same fractional instant as the camera, body and apparatus.
    if(picture!==a)picture.total=a.total+dt
    return picture
  }
  return {beforeStep,sample}
}
