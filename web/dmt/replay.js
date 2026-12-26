import {Pass} from './pass.js'
import {halfOutCue} from './rotation.js'
import {releaseTick} from '../release-flight.js'
import {contactPlane} from './rebound.js'
import {missFeedback} from '../practice-controls.js'

// Keep every physics tick. Playback can then present the most recent tick
// at any screen refresh rate, and manual stepping never skips a key tap.
export const stepFrame=releaseTick

// At quarter speed a display can visit the same physics tick several times.
// Keep the fractional time, but redraw a held tick only for a UI change.
export function reviewFrame(review,elapsed,timeScale,dirty){
  const before=Math.floor(review.i)
  if(review.play){
    const end=review.frames.length-1
    review.i=Math.min(end,review.i+elapsed*timeScale*review.speed/stepFrame)
    if(review.i===end)review.play=false
  }
  const index=Math.floor(review.i)
  if(dirty||index!==before)return review.frames[index]
}

// The example is a player, not an animation. No state edits, waypoint
// tracking, endpoint correction or use of the landing signal before contact.
const examples={
  mount:[{shape:'KeyS',half:975},{shape:'KeyD',half:600}],
  spotter:[{shape:'KeyD',half:605},{shape:'KeyS',half:950}]
}
export function example(g){
  const time=Math.round(g.t*1000)
  const spotter=g.settings.spotter
  const trick=examples[spotter?'spotter':'mount'][g.nextLeg==='Dismount'?1:0]
  if(g.phase==='ready')g.press('Space')
  if(g.phase==='run'){
    if(!spotter&&g.x>=-6&&!g.hand)g.press('ArrowRight')
    if(g.x>=-3.85)g.release('Space')
  }
  if(g.phase==='bed'&&g.hand&&time===60){
    g.release('ArrowRight')
    g.press(trick.shape)
  }
  if(g.phase!=='air')return
  if(!g.keys.has('Space'))g.press('Space')
  if(g.leg!=='Dismount'&&g.v<0&&!g.hand)g.press('ArrowRight')
  if(g.leg==='Entry')return
  const {half}=trick
  if(time===half)g.press('ArrowUp')
  if(time===half+45)g.release(trick.shape)
  if(time===half+65)g.release('ArrowUp')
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
    window:g.window,releaseX:g.releaseX,ring:g.ring,depth:g.depth,plant:g.plant,matDent:g.matDent,matX:g.matX,
    footfalls:g.footfalls,stance:g.stance,landingLoad:g.landing?.load,landingX:g.landing?.x,
    arrival:g.landing?g.impact:null,stepTravel:g.landing?g.matX-g.landing.support:0,
    hullY:g.phase==='bed'?g.bodyHeight-contactPlane:0,
    surface:g.ring||g.phase==='bed'?copy?{...g.surface,heights:g.surface.heights.slice()}:g.surface:null,
    hand:g.hand,charge:g.charge,armed:g.armed,flipped:g.flipped,keys:copy?new Set(g.keys):g.keys,steps:g.steps,
    halfOut:halfOutCue(g),turning:!!g.turns.length,
    twist:g.twist,puckWeight:g.puckWeight,roll,powered:g.powered,
    canRelease:g.phase==='bed'&&!g.entry&&!g.queuedFlip||flight&&g.stage==='rise'&&!g.flipped&&g.leg!=='Entry',
    reminder:g.reminder?.until>g.total?g.reminder.message:null,open:g.openNow,shape:g.heldShape,notice:g.notice,
    result:g.outcome,reason:g.ended&&!g.outcome.ok?missFeedback(g.lastLanding,g.notice):'',
    ready:g.phase==='ready',ended:g.ended,run,flight
  }
}
export function replay(options,meter,events,clips,capture=frame){
  const g=new Pass(options,meter,clips)
  g.recording=false
  const snapshots=[]
  let index=0
  for(let i=0;i<=3300;i++){
    if(events){
      while(index<events.length&&events[index].at===i){
        const {key,down,cancel,twist}=events[index++]
        if(cancel)g.clearKeys()
        else if(down)g.press(key,twist)
        else g.release(key)
      }
    }else example(g)
    snapshots.push(capture(g))
    if(g.ended&&g.t>=(g.fall?1.85:g.landing.duration+.25))break
    g.step()
  }
  return snapshots
}
