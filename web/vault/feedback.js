import {clamp} from '../dmt/course.js'
import {jumpWindow,jumpTime} from './entry.js'
import {shapeKeys,twistText} from './replay.js'
import {entries,flightsFor,nextTurn} from './course.js'

const shapes={straight:'Layout',tuck:'Tuck',pike:'Pike',puck:'Puck'}

export function instructions({entry,flight}){
  const side=entry.round?'Back':'Front'
  const turns=entries.filter(e=>e.round===entry.round).indexOf(entry)
  const turn=turns?'Turn × '+turns:''
  const charge=flight.charge??1,shape=shapes[flight.fold]
  const flip=charge===1?'Hold '+side:entry.round?'Tap Back':''
  const route=['Run',flip,turn,'Jump'].filter(Boolean).join(' → ')
  const steps=[]
  if(charge===1)steps.push('Release '+side+' on the board.')
  else if(charge)steps.push('Hold '+side+' to '+Math.round(charge*100)+'% and release on the board.')
  if(shape)steps.push('Hold '+shape+'.')
  steps.push(flight.id==='yamashita'?'Skip Lift.':'Tap Lift at the table.')
  if(flight.twists)steps.push('Tap Twist '+flight.twists*2+' times in the air.')
  if(shape)steps.push('Release '+shape+' to open.')
  return {route,recipe:steps.join(' ')}
}

// Like Double Mini, expand the last strides. The stripe and the marker
// use the very same clock, including when the player changes direction.
export const position=error=>100*(1-Math.sqrt(clamp((.19-error)/(.19+jumpTime))))
export const band=[position(-jumpWindow),position(jumpWindow)]

export function action(s){
  if(s.phase==='ready'||s.done)return 'Run'
  return s.approaching?'Jump':'Lift'
}

// A cue can highlight a button, never actuate it. Leave the player about
// 200 ms of wall time to react to the springboard and the opening.
export function guide(s,key){
  const arrow=s.entry.round?'ArrowLeft':'ArrowRight'
  if(s.outcome)return [s.outcome.message]
  if(s.approaching){
    if(Math.abs(s.jumpError)<=jumpWindow)return ['Tap Jump','Space']
    if(s.jumpError>0)return ['Late jump']
    if(s.jumpError>-.8)return ['Jump on the stripe']
    if(!s.hand)return ['Hold '+key('ArrowLeft')+' or '+key('ArrowRight')+' to flip']
    return [key('ArrowUp')+' for '+nextTurn(s.entry).name]
  }
  if(s.phase==='air'){
    if(s.opening!=null&&s.opening<=.075){
      return ['Release '+shapes[s.held],shapeKeys[s.held]]
    }
    if(s.notice)return [s.notice]
    if(s.entry.kas&&s.charge&&s.t<.32){
      if(!s.goal)return [key('ArrowUp')+' twice for a full twist']
      if(s.goal===.5)return [key('ArrowUp')+' again for a full twist']
    }
    if(s.goal)return [twistText(s.goal)]
    if(s.held)return ['Hold '+shapes[s.held]]
    if(s.opened)return ['Opening']
    if(s.t<.32&&s.charge)return [key('ArrowUp')+' adds ½ twist']
    return [s.charge?'Layout':'Straight']
  }
  if(s.hand){
    if(s.boardError<-.115)return ['Release '+key(arrow)+' on the board']
    if(s.boardError<.17)return ['Release '+key(arrow),arrow]
    return ['Late release']
  }
  if(s.missedRelease==='early'&&s.boardError<-.15)return ['Hold '+key(arrow)+' again']
  if(s.missedRelease)return [s.missedRelease==='early'?'Early release':'Late release']
  if(s.boardError<-.50&&!s.charge)return ['Hold '+key(arrow)+' to flip']
  if(s.canLift)return [s.held?'Hold '+shapes[s.held]+' · tap Lift':'Tap Lift for height','Space']
  if(s.pending)return [twistText(s.pending)]
  if(s.held)return ['Hold '+shapes[s.held]]
  return [s.charge?'Hold a shape':'Lift ready']
}

// Give one change to try on the next run. Fix an earlier missed input
// before asking the player to compensate for it by changing shape.
export function feedback(g){
  const side=g.entry.round?'Back':'Front'
  if(g.missedRelease==='early')return 'Hold '+side+' longer. Release as your feet hit the board.'
  if(g.missedRelease==='late')return 'Release '+side+' earlier, as your feet hit the board.'
  if(g.outcome.hint)return g.outcome.hint
  const {shape,flips,twists,tilt}=g.result
  if(!g.outcome.ok){
    if(g.hurdleQuality<.8)
      return 'Jump '+(g.jumpAt<jumpTime?'later':'earlier')+', near the middle of the stripe.'
    if(g.releaseError!=null&&g.boardQuality<.8)
      return 'Release '+side+' '+(g.releaseError<0?'later':'earlier')+', as your feet hit the board.'
    if(g.charge>0&&g.charge<.95&&(shape==='layout'||g.charge<.36))
      return side+' was '+Math.round(100*g.charge)+'% charged. Hold it through Jump for a layout.'
    if(!g.powered&&tilt>0)return 'Tap Lift before your hands leave the table for more height.'
    // An early opening on the way to a double can carry the gymnast
    // past a single. The landing alone doesn't tell us which was intended.
    if(tilt<0&&flips===1&&!twists&&g.charge>=.95&&(shape==='pike'||shape==='tuck'))
      return 'Hold '+shapes[shape]+' longer for two flips. Use less charge for one.'
    if(tilt<0)return 'Open earlier to slow the flip.'
    if(shapes[shape])return 'Hold '+shapes[shape]+' a little longer before opening.'
    return 'Hold Tuck briefly in the air to speed up the flip.'
  }
  if(g.notice)return 'No time for the last twist. Tap Twist sooner or try fewer turns.'
  if(!flips)return 'Hold '+side+' through Jump. Release on the board to flip.'
  if(!g.powered)return 'Tap Lift before your hands leave the table for more height.'
  if(g.entry.kas&&twists<1)return 'For a Kasamatsu, tap Twist twice after the board.'
  if(flips===1&&!twists&&shape==='layout'){
    if(!flightsFor(g.entry).some(f=>f.flips===2))
      return 'Tap Twist after the board to add a half turn.'
    return 'Try a double. Hold Pike before the table, then release to open.'
  }
  return ''
}
