import {Pass} from './pass.js'
import {releaseTick} from '../release-flight.js'
import {missFeedback} from '../practice-controls.js'

// Keep every physics tick. Playback can then present the most recent tick
// at any screen refresh rate, and manual stepping never skips a key tap.
export const stepFrame=releaseTick

// The example is a player, not an animation. No state edits, waypoint
// tracking, endpoint correction or use of the landing signal before contact.
export function example(g){
  if(g.phase==='ready')g.press('Space')
  if(g.phase==='run'&&g.x>=-3.85)g.release('Space')
  if(g.phase==='hurdle'&&!g.settings.spotter&&!g.hand)g.press('ArrowRight')
  const time=Math.round(g.t*1000)
  if(g.phase==='bed'&&g.hand&&time===60){
    g.release('ArrowRight')
    g.press(g.nextLeg==='Dismount'?'KeyS':'KeyD')
  }
  if(g.phase!=='air')return
  if(!g.keys.has('Space'))g.press('Space')
  if(g.leg!=='Dismount'&&g.v<0&&!g.hand)g.press('ArrowRight')
  if(g.leg==='Mount'&&time===1050||g.leg==='Spotter'&&time===1010)g.release('KeyD')
  const half=g.settings.spotter?685:705
  if(g.leg==='Dismount'){
    if(time===half)g.press('ArrowUp')
    if(time===half+35)g.release('ArrowUp')
    if(time===860)g.release('KeyS')
  }
}

const degrees=180/Math.PI
export function frame(g,copy=true){
  const flight=g.phase==='air',run=g.phase==='run'
  const live=g.fall??g
  const stage=g.phase==='bed'?g.nextLeg:g.leg
  const roll=g.phase==='bed'?g.steps.at(-1)?.flip*360||0:Math.abs(g.angle-g.startAngle)*degrees
  return {
    phase:g.phase,stage:g.stage,leg:stage,spotter:g.settings.spotter,x:g.x,vx:g.vx,v:g.v,
    t:g.t,total:g.total,airY:g.airY,pose:g.pose,yaw:g.yaw,angle:g.angle,
    fall:g.fall&&{x:live.x,y:live.y,pose:live.pose,angle:live.angle,yaw:live.yaw,
      depth:live.depth,terrain:live.terrain},
    window:g.window,releaseX:g.releaseX,ring:g.ring,depth:g.depth,plant:g.plant,matDent:g.matDent,shift:g.shift,stepDistance:g.stepDistance,
    surface:g.ring||g.phase==='bed'?copy?{...g.surface,heights:g.surface.heights.slice()}:g.surface:null,
    hand:g.hand,charge:g.charge,armed:g.armed,flipped:g.flipped,keys:copy?new Set(g.keys):g.keys,steps:g.steps,
    twist:g.twist,puckWeight:g.puckWeight,roll,powered:g.powered,
    canRelease:g.phase==='bed'||flight&&g.stage==='rise'&&!g.flipped&&g.leg!=='Entry',
    reminder:g.reminder?.until>g.total?g.reminder.message:null,open:g.openNow,shape:g.heldShape,notice:g.notice,
    result:g.outcome,reason:g.ended&&!g.outcome.ok?missFeedback(g.lastLanding,g.notice):'',
    ready:g.phase==='ready',ended:g.ended,run,flight
  }
}
export function replay(options,meter,events,clips){
  const g=new Pass(options,meter,clips)
  g.recording=false
  const snapshots=[]
  let index=0
  for(let i=0;i<=3300;i++){
    if(events){
      while(index<events.length&&events[index].at===i){
        const {key,down,cancel}=events[index++]
        if(cancel)g.clearKeys()
        else if(down)g.press(key)
        else g.release(key)
      }
    }else example(g)
    snapshots.push(frame(g))
    if(g.ended&&g.t>=(g.fall?1.85:1.05))break
    g.step()
  }
  return snapshots
}
