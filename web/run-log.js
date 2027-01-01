import {commands} from './flight.js'
import {releaseTick} from './release-flight.js'
import {trampolineSettings} from './spring-flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'
import {createPracticeFlight} from './practice-mode.js'
import {rulesVersion} from './ranked/version.js'
import {validEntrySetting} from '../studies/shapes/entry-settings.js'
import {contactMotion} from '../studies/shapes/free-play.js'

const tickMs=releaseTick*1000
const format='tramped.trampoline',version=1
const tick=g=>Math.round(g.total/releaseTick)
const degrees=radians=>radians*180/Math.PI

function position(g){
  const motion=g.fall??g
  // After impact the limbs rotate independently. Keep the incoming
  // spin on the miss row and follow the moving centre of mass thereafter.
  const fall=g.fall?.t>0?g.fall:null
  return {phase:g.phase,stage:g.stage,jump:g.count,support:g.support,
    xM:motion.x,yM:g.fall?motion.y:g.airY,depthM:motion.depth,
    rollDeg:degrees(motion.angle),yawDeg:degrees(motion.yaw),twist:g.twist,
    spinDegPerSec:fall?undefined:degrees(g.spin),
    verticalMps:fall?fall.body.vy:g.v,horizontalMps:fall?fall.sign*fall.body.vx:g.vx}
}

// Record the actions accepted by Free Play. The input clock can restore
// an earlier game and replay late events. Each checkpoint keeps its own
// immutable tail, so superseded inputs and contacts disappear together.
export class RecordedFlight extends PlayableSpring {
  constructor(meter,clips){super(trampolineSettings,meter,clips)}
  reset(){
    super.reset()
    this.log=null
    this.initialPlatforms=this.safetyPlatforms
  }
  record(type,fields){
    const at=tick(this)
    this.log={row:{type,at,ms:at*tickMs,...fields},previous:this.log}
  }
  setSafetyPlatforms(enabled){
    if(!this.log)this.initialPlatforms=enabled
    else if(this.safetyPlatforms!==enabled)this.record('platforms',{enabled})
    super.setSafetyPlatforms(enabled)
  }
  press(key,twist){
    if(this.keys.has(key))return
    super.press(key,twist)
    if(this.keys.has(key))this.record('input',{key,down:true,offsetSeconds:this.buffer,
      twist:key==='ArrowUp'?twist??.5:undefined})
  }
  release(key){
    if(this.keys.has(key))this.record('input',{key,down:false,offsetSeconds:this.buffer})
    super.release(key)
  }
  clearKeys(){
    if(this.keys.size)this.record('input',{cancel:true,offsetSeconds:this.buffer})
    super.clearKeys()
  }
  step(dt){
    const phase=this.phase
    super.step(dt)
    if(this.phase===phase)return
    if(this.phase==='miss')this.record('miss',{...position(this),landing:this.lastLanding})
    else if(this.phase==='bed')this.record('contact',{...position(this),landing:this.pendingLanding})
    else if(this.phase==='air')this.record('takeoff',{...position(this),powered:this.powered})
  }
  // Capture held keys before Pause cancels them. Defer walking the
  // history and building the file until the player requests a download.
  snapshot({arena='gym',athlete,view,ended=false}={}){
    if(!this.log||this.phase==='ready')return null
    const revision=typeof __GAME_REVISION__==='string'?__GAME_REVISION__:undefined
    const header={type:'run',format,version,rulesVersion,revision,tickMs,arena,athlete,view,
      safetyPlatforms:this.initialPlatforms,settings:trampolineSettings}
    if(this.settings.controlledTravel){
      const {entryTime,entryStart,entryLimit,exitRate,exitCarry}=this.settings
      const rotation=exitRate==null?{setVersion:1}:{exitRate,exitCarry:exitCarry!==false}
      header.settings={...trampolineSettings,controlledTravel:true,...rotation,entryTime,entryStart,entryLimit}
      if(this.settings.directionalFolds)header.settings.directionalFolds=true
      if(this.fall?.matchedEntry)header.settings.matchedEntry=true
    }
    const at=tick(this)
    const end={type:ended||this.fall?'result':'paused',at,ms:at*tickMs,offsetSeconds:this.buffer,
      ...position(this),keys:[...this.keys],heldShape:this.heldShape,charge:this.charge,
      notice:this.notice,landing:this.fall?this.lastLanding:this.pendingLanding??this.lastLanding}
    return {header,log:this.log,end}
  }
}

export function runLog({header,log,end}){
  const rows=[end]
  for(let entry=log;entry;entry=entry.previous)rows.push(entry.row)
  rows.push(header)
  return rows.reverse().map(row=>JSON.stringify(row)).join('\n')+'\n'
}

// A Studio review saved before the release window can contain a flip
// anywhere on the rise. Preserve that rule only for its replay cursor.
class StudioReplayV4 extends PlayableSpring {
  get inReleaseGrace(){return this.phase==='air'&&this.stage==='rise'}
}

// Only controls and venue changes drive playback. Recorded contacts and
// the final state are observations to compare against a fresh simulation.
export function openRun(text,meter,clips,{review=false}={}){
  const [header,...rows]=text.trim().split('\n').map(line=>JSON.parse(line))
  const legacy=review&&rulesVersion===5&&header.rulesVersion===4&&header.settings?.controlledTravel===true
  if(header.format!==format||header.version!==version||(!legacy&&header.rulesVersion!==rulesVersion)||
      header.tickMs!==tickMs||!['paused','result'].includes(rows.at(-1)?.type))
    throw Error('Expected a complete Trampoline run from this version.')
  const g=legacy?new StudioReplayV4(trampolineSettings,meter,clips):createPracticeFlight(meter,clips)
  if(header.settings?.controlledTravel===true){
    g.settings.controlledTravel=true
    if(header.settings.directionalFolds===true)g.settings.directionalFolds=true
    // Preview runs saved before the rate was recorded used 90% of layout.
    const {entryTime,entryStart,entryLimit,exitRate,setVersion}=header.settings
    if(setVersion!==1){
      g.settings.exitRate=exitRate===1.05?1.05:.9
      // Earlier previews dropped an unfinished Exit on the first twist.
      g.settings.exitCarry=header.settings.exitCarry===true
    }
    if(validEntrySetting('time',entryTime))g.settings.entryTime=entryTime
    if(validEntrySetting('start',entryStart))g.settings.entryStart=entryStart
    if(validEntrySetting('limit',entryLimit))g.settings.entryLimit=entryLimit
    if(g.settings.entryTime&&header.settings.matchedEntry===true)
      g.entryFall=contactMotion(header.athlete==='female'?'female':'male').entryFall
  }
  g.setSafetyPlatforms(header.safetyPlatforms)
  let at=0
  for(const row of rows){
    if(!Number.isSafeInteger(row.at)||row.at<at)throw Error('Invalid replay tick.')
    if(row.offsetSeconds!==undefined&&(!Number.isFinite(row.offsetSeconds)||row.offsetSeconds<0||row.offsetSeconds>releaseTick+1e-9))
      throw Error('Invalid replay input time.')
    if(row.type==='input'&&!row.cancel&&!commands.includes(row.key)&&!(row.key==='Shift'&&g.settings.controlledTravel))
      throw Error('Unknown replay control.')
    at=row.at
  }
  return {header,rows,game:g,at:0,index:0,end:at}
}

// A seek and a full replay consume the same events in the same order.
// The cursor includes all inputs accepted at this tick, even a short tap.
export function advanceRun(cursor,to,onTick){
  const {game:g,rows}=cursor
  if(!Number.isSafeInteger(to)||to<cursor.at||to>cursor.end)throw Error('Invalid replay target.')
  while(cursor.index<rows.length&&rows[cursor.index].at<=to){
    const row=rows[cursor.index]
    stepTo(row.at)
    cursor.index++
    // Fractional tap spacing determines whether the arms fold at 175 ms.
    if(row.offsetSeconds!==undefined)g.buffer=row.offsetSeconds
    if(row.type==='platforms')g.setSafetyPlatforms(row.enabled)
    if(row.type!=='input')continue
    if(row.cancel)g.clearKeys()
    else if(row.down)g.press(row.key,row.twist)
    else g.release(row.key)
  }
  stepTo(to)
  onTick?.(g,cursor.at)
  return g

  function stepTo(tick){
    while(cursor.at<tick){
      onTick?.(g,cursor.at)
      g.buffer=0
      g.step()
      cursor.at++
    }
  }
}

export function replayRun(text,meter,clips,onTick){
  const cursor=openRun(text,meter,clips)
  return advanceRun(cursor,cursor.end,onTick)
}
