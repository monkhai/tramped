import {frame,stepFrame,visitPass} from './replay.js'
import {skillName} from './routines.js'

const tickMs=1000*stepFrame
const degrees=180/Math.PI
const round=n=>Math.round(n*100)/100
const controls={KeyA:'Puck',KeyD:'Pike',KeyS:'Tuck',KeyF:'Layout',ArrowUp:'Half twist'}

function control(s,{key,down,cancel,twist}){
  if(cancel)return 'Cancel holds'
  if(key==='Space')return !down?'Jump':s.ready?'Run':'Lift'
  if(key==='ArrowUp'&&twist===.25)return 'Quarter twist'
  if(controls[key])return controls[key]
  return (key==='ArrowRight')!==!!s.reversed?'Front':'Back'
}

function posture(s,twist=s.twist){
  return {rollDeg:round(s.roll),twistDeg:round(twist*360),
    hipDeg:round(s.pose.hip),kneeDeg:round(s.pose.knee)}
}

// Only serialize gameplay fields. A pass file never includes a URL, a
// device identifier, wall-clock times or events from outside the controls.
// "at" is the exact replay tick. All ms fields are on the simulation clock.
export function runLog(game,{arena='gym',layout='desktop',ignored=[],athlete,mountFrames=[],inputs=game.inputs}={}){
  if(!inputs.length)throw Error('Start a run before saving.')
  const pausedAt=game.ended?null:Math.round(game.total/stepFrame)
  const {flatBed='current',spotter=false,speed,strictness,jump,flip,twist,focus,unload,auto}=game.settings
  const settings={flatBed,spotter,speed,strictness,jump,flip,twist,focus,unload,auto,legacyPuck:game.legacyPuck}
  if(game.worlds)settings.rotationVersion=game.settings.rotationVersion
  const revision=typeof __DMT_REVISION__==='string'?__DMT_REVISION__:undefined
  const rows=[{type:'run',format:'tramped.dmt',version:1,revision,tickMs,arena,layout,athlete,settings}]
  const add=(type,at,fields)=>rows.push({type,at,ms:at*tickMs,...fields})
  function input(g,event){
    const s=frame(g,false)
    const jump=event.key==='Space'&&s.run
    const arrow=event.key==='ArrowRight'||event.key==='ArrowLeft'
    add('input',event.at,{...event,control:control(s,event),phase:s.phase,leg:s.leg||undefined,heldShape:s.shape,
      ...(jump?{xM:round(s.x),greenM:[s.window.early,s.window.late].map(round),
        inGreen:s.x>=s.window.early&&s.x<=s.window.late}:null),
      ...(arrow&&!event.down?{chargePct:round(g.charge*100),effectiveChargePct:s.canRelease?round(s.charge*100):0,
        canRelease:s.canRelease}:null),
      ...(s.flight?posture(s):null)})
  }

  let previous,missed=0,shown=0
  function tick(g,at){
    while(shown<mountFrames.length&&Math.round(mountFrames[shown].shownMs/tickMs)<=at)
      add('mountFrame',at,mountFrames[shown++])
    while(ignored[missed]?.at===at)add('ignored',at,ignored[missed++])
    const s=frame(g,false)
    const leg=s.leg||undefined
    if(s.ended){
      const {ok,message,zone,count,travel,tilt}=game.outcome
      const skills=game.steps.map(step=>({leg:step.leg,name:skillName(step),
        rollDeg:round(360*step.flip),twistDeg:round(360*step.twist),tiltDeg:round(step.tilt)}))
      // Feet-first and balance checks can fail after touchdown has already
      // reset the twist counter. Never borrow a twist from the previous bed.
      const impact=g.impact?.time===g.total?g.pendingLanding??g.lastLanding:null
      add('result',at,{ok,message,zone,leg,skills,steps:count,
        ...(ok?{travelM:round(travel),tiltDeg:round(tilt)}:posture(s,impact?.twist))})
      return false
    }
    if(s.phase==='bed'&&previous?.phase!=='bed'){
      const {x,v,tilt,spin}=g.impact
      add('contact',at,{leg,xM:round(x),verticalMps:round(v),tiltDeg:round(tilt),spinDegPerSec:round(spin*degrees)})
    }
    // Match the spring's confirmed turning point used by the release calculation.
    if(s.phase==='bed'&&s.stage==='rebound'&&previous?.stage==='compression')
      add('rebound',at,{leg,dipCm:round(s.depth*100)})
    if(s.flight){
      if(!previous?.flight){
        const c=g.contacts.at(-1)
        add('takeoff',at,{leg,powered:c.power,bedMs:Math.round(1000*c.duration),
          dipCm:round(c.depth*100),verticalMps:round(c.launch),forwardMps:round(c.travel)})
      }
      const turn=Math.floor((s.roll+180)/360)
      if(turn&&previous.roll<turn*360-180)
        add('inversion',at,{leg,turn,...posture(s)})
    }
    if(at===pausedAt){
      add('paused',at,{phase:s.phase,leg,keys:[...s.keys],heldShape:s.shape,...posture(s)})
      return false
    }
    previous=s
  }
  // Reconstruct only on explicit export, never during a live frame. The
  // replay input list already accounts for late events and lost focus.
  visitPass(settings,game.inertia,inputs,game.clips,tick,input)
  return rows.map(row=>JSON.stringify(row)).join('\n')+'\n'
}
