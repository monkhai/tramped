import {Pass,TrialPass,usesTrial} from './pass.js'
import {takeoffPose} from './rotation.js'
import {twistArms} from '../visuals/spring-frame.js'
import {worldsExample} from './routines.js'
import {releaseTick} from '../release-flight.js'
import {contactPlane} from './rebound.js'
import {missFeedback} from '../practice-controls.js'

// Keep every physics tick. Playback can then present the most recent tick
// at any screen refresh rate, and manual stepping never skips a key tap.
export const stepFrame=releaseTick

export function replayIndex({frames,i,speed},seconds,timeScale){
  const next=i+seconds*timeScale*speed/stepFrame
  // At 24 Hz three frames are exactly 25 ticks. Don't present tick 24
  // because the sum of three fractional advances landed a few ulps short.
  const tick=Math.round(next)
  return Math.min(frames.length-1,Math.abs(next-tick)<1e-9?tick:next)
}

// The example is a player, not an animation. No state edits, waypoint
// tracking, endpoint correction or use of the landing signal before contact.
const examples={
  mount:[{shape:'KeyS',half:975},{shape:'KeyD',half:600}],
  spotter:[
    {shape:'KeyD',half:605,worlds:1155,previous:1175,projected:1480,trial:1300},
    {shape:'KeyS',half:950,worlds:730,previous:895,projected:1000,trial:945}
  ]
}
export function example(g){
  const time=Math.round(g.t*1000)
  const spotter=g.settings.spotter
  if(g.worlds&&!spotter)return worldsExample(g)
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
  if(!g.settings.auto&&!g.keys.has('Space'))g.press('Space')
  // A double needs less momentum than a triple. Start its charge later
  // on the descent so the pike can stay closed past the top of the arc.
  const chargeAt=g.worlds&&g.leg==='Entry'?1345:0
  if(g.leg!=='Dismount'&&g.v<0&&!g.hand&&time>=chargeAt)g.press('ArrowRight')
  if(g.leg==='Entry')return
  let half=g.worlds?trick.worlds:trick.half
  if(!spotter&&!g.worlds&&!g.legacyPuck&&g.leg==='Mount')half=1015
  if(g.trial)half=g.scaledBlock?trick.trial:g.usesFlightLoad?trick.projected:trick.previous
  if(time===half)g.press('ArrowUp')
  if(time===half+45)g.release(trick.shape)
  if(time===half+65)g.release('ArrowUp')
}

const degrees=180/Math.PI
export function frame(g,copy=true){
  const flight=g.phase==='air',run=g.phase==='run'
  const live=g.fall??g
  let pose=g.pose
  if(g.usesCadenceArms&&g.turns.length){
    // A tap between ticks can start a turn while the previous pose
    // still includes the block. Begin from the unmodified shape until
    // the arm or puck blend supplies its own intermediate pose.
    const rise=flight&&g.v>0
    const body=rise&&!g.armFold&&!g.twistPoseChange?g.basePose:pose
    pose=twistArms(g,body)
    if(rise)pose=takeoffPose(g,pose,1-g.armFold)
  }
  const stage=g.phase==='bed'?g.nextLeg:g.leg
  const roll=g.phase==='bed'?g.steps.at(-1)?.flip*360||0:Math.abs(g.angle-g.startAngle)*degrees
  return {
    phase:g.phase,stage:g.stage,leg:stage,spotter:g.settings.spotter,x:g.x,vx:g.vx,v:g.v,
    t:g.t,total:g.total,airY:g.airY,pose,yaw:g.yaw,angle:g.angle,
    fall:g.fall&&{x:live.x,y:live.y,pose:live.pose,angle:live.angle,yaw:live.yaw,
      depth:live.depth,terrain:live.terrain},
    window:g.window,releaseX:g.releaseX,ring:g.ring,depth:g.depth,plant:g.plant,matDent:g.matDent,matX:g.matX,
    footfalls:g.footfalls,stance:g.stance,landingLoad:g.landing?.load,landingX:g.landing?.x,
    arrival:g.landing?g.impact:null,stepTravel:g.landing?g.matX-g.landing.support:0,
    hullY:g.phase==='bed'?g.bodyHeight-contactPlane:0,
    ...(g.worlds?{worlds:true,extension:g.extension,settingUp:g.settingUp,clearance:g.clearance,
      canCharge:g.canCharge,
      reversed:Math.cos(flight&&g.v<0&&g.leg!=='Dismount'?g.yawGoal:g.startYaw)<0,
      queued:g.setup?.twists?.length??(g.phase==='bed'?g.twistQueued:0)}:null),
    ...(g.flatStroke?{flatStroke:true,footLevel:g.footLevel}:null),
    surface:g.ring||g.phase==='bed'?copy?{...g.surface,heights:g.surface.heights.slice()}:g.surface:null,
    hand:g.hand,charge:g.usableCharge(g.charge),armed:g.setup?.flip??g.armed,flipped:g.flipped,keys:copy?new Set(g.keys):g.keys,steps:g.steps,
    turning:!!g.turns.length,
    twist:g.twist,puckWeight:g.puckWeight,roll,powered:g.powered,
    canRelease:g.settingUp&&!g.setup?.flip||g.phase==='bed'&&!g.entry&&!g.queuedFlip||flight&&g.stage==='rise'&&!g.flipped&&g.leg!=='Entry',
    shape:g.heldShape,notice:g.notice,
    result:g.outcome,reason:g.ended&&!g.outcome.ok?missFeedback(g.lastLanding,g.notice):'',
    ready:g.phase==='ready',ended:g.ended,run,flight
  }
}

export function replay(options,meter,events,clips,capture=frame){
  const snapshots=[]
  visitPass(options,meter,events,clips,g=>snapshots.push(capture(g)))
  return snapshots
}

// Scrubbing and run files use the same clock and event order. A diagnostic
// can inspect the charge just before key-up, without saving the mesh per tick.
export function visitPass(options,meter,events,clips,onTick,beforeInput){
  // Fill in only the settings absent from older JSONL headers. Live
  // input arrays have no row type and follow the current defaults.
  if(events?.[0]?.type==='input')options={auto:false,rotationVersion:1,legacyPuck:true,...options}
  const Game=usesTrial(options)?TrialPass:Pass
  const g=new Game(options,meter,clips)
  g.recording=false
  let index=0
  for(let i=0;i<=3300;i++){
    if(events){
      while(index<events.length&&events[index].at===i){
        const event=events[index++]
        beforeInput?.(g,event)
        const {key,down,cancel,twist}=event
        if(cancel)g.clearKeys()
        else if(down)g.press(key,twist)
        else g.release(key)
      }
    }else example(g)
    if(onTick(g,i)===false)break
    if(g.ended&&g.t>=(g.fall?1.85:g.landing.duration+.25))break
    g.step()
  }
}
