import {frame,stepFrame,visitPass} from './replay.js'
import {skillName} from './routines.js'

const tickMs=1000*stepFrame
const degrees=180/Math.PI
const round=n=>Math.round(n*100)/100
const controls={KeyD:'Pike',KeyS:'Tuck',KeyF:'Layout',ArrowUp:'Half twist'}

function control(s,{key,down,cancel}){
  if(cancel)return 'Cancel holds'
  if(key==='Space')return !down?'Jump':s.ready?'Run':'Lift'
  if(controls[key])return controls[key]
  return (key==='ArrowRight')!==!!s.reversed?'Front':'Back'
}

function posture(s,twist=s.twist){
  return {rollDeg:round(s.roll),twistDeg:round(twist*360),
    hipDeg:round(s.pose.hip),kneeDeg:round(s.pose.knee)}
}

function timing(g,s){
  if(!s.kick)return
  const {start,end}=s.kick
  return [start,end].map(u=>Math.round(1000*(g.total-g.t+u*g.duration)))
}

// Only serialize gameplay fields. A pass file never includes a URL, a
// device identifier, wall-clock times or events from outside the controls.
// "at" is the exact replay tick. All ms fields are on the simulation clock.
export function runLog(game,{arena='gym',layout='desktop',ignored=[]}={}){
  if(!game.ended||!game.inputs.length)throw Error('Finish a run before saving.')
  const {flatBed='current',spotter=false,speed,strictness,jump,flip,twist,focus,unload}=game.settings
  const settings={flatBed,spotter,speed,strictness,jump,flip,twist,focus,unload}
  const revision=typeof __DMT_REVISION__==='string'?__DMT_REVISION__:undefined
  const rows=[{type:'run',format:'tramped.dmt',version:1,revision,tickMs,arena,layout,settings}]
  const add=(type,at,fields)=>rows.push({type,at,ms:at*tickMs,...fields})
  function input(g,event){
    const s=frame(g,false)
    const jump=event.key==='Space'&&s.run
    const arrow=event.key==='ArrowRight'||event.key==='ArrowLeft'
    add('input',event.at,{...event,control:control(s,event),phase:s.phase,leg:s.leg||undefined,heldShape:s.shape,
      ...(jump?{xM:round(s.x),greenM:[s.window.early,s.window.late].map(round),
        inGreen:s.x>=s.window.early&&s.x<=s.window.late}:null),
      ...(arrow&&!event.down?{chargePct:round(s.charge*100),canRelease:s.canRelease}:null),
      ...(s.flight?posture(s):null),kickWindowMs:timing(g,s)})
  }

  let previous,priorCue,missed=0
  function tick(g,at){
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
    const cue=s.quad&&s.halfOut===3?'hold':s.halfOut?'half-out':s.open&&s.shape?'open':
      s.hand&&s.canRelease?'release':undefined
    if(cue&&cue!==priorCue)add('cue',at,{leg,phase:s.phase,action:cue,shape:s.shape,
      flips:s.quad?4:s.halfOut||g.openingCue?.goal,kickWindowMs:s.open?timing(g,s):undefined})
    priorCue=cue
    previous=s
  }
  // Reconstruct only on explicit export, never during a live frame. The
  // replay input list already accounts for late events and lost focus.
  visitPass(settings,game.inertia,game.inputs,game.clips,tick,input)
  return rows.map(row=>JSON.stringify(row)).join('\n')+'\n'
}
