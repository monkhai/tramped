import {arenaPicker} from './arenas/picker.js'
import {stage} from './scene.js'
import {advanceSession,inputClock} from './input-clock.js'
import {clearControls,chargeFeedback,missFeedback} from './practice-controls.js'
import {practiceMode} from './practice-mode.js'
import {Flight,defaults,bodyMeter,poses} from './flight.js'
import {ReleaseFlight} from './release-flight.js'
import {FastFlight} from './fast-flight.js'
import {TimedFlight} from './timed-flight.js'
import {timedTwists} from './timed-demo.js'
import {SpringFlight,springDefaults,maxStats} from './spring-flight.js'
import {LabFlight} from './bounce-lab.js'
import {ChartTwistTrial,CoastTrial,TakeoffTrial,TwistTrial} from './twist-trial.js'
import {bouncePanel} from './bounce-panel.js'
import {PlayableSpring} from './visuals/spring-frame.js'
import {springDemo,tripleTuck,twistDemo,heightRun,strongHeightRun,strongTripleTuck,seatDrop} from './spring-demo.js'
import {fastDemo,doublePikeDemo,triplePikeDemo} from './fast-demo.js'
import {releaseInput} from './release-demo.js'
import {dropTrials,dropInput} from './drop-demo.js'
import {releaseTwists,releaseShapes,releaseTwistSeconds,releaseShapeSeconds} from './release-routines.js'
import {routine} from './routine.js'
import {twistRun,runSeconds} from './twist-routine.js'
import {session} from '../transition/session.js'
import {Score} from './score.js'
import {actions,lookup,assign,restoreBindings,standard,bindable,label} from './keys.js'

const $=id=>document.getElementById(id)
const all=s=>[...document.querySelectorAll(s)]
const canvas=document.querySelector('canvas'),menu=$('menu')
const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
const pads=all('[data-key]')
const name='tramped.controls.v1'
const params=new URLSearchParams(location.search)
const {trial,timed,spring,recover,progressive,unload,defaults:initialSettings,settings}=practiceMode(params)
const lab=progressive&&['1','straight'].includes(params.get('lab'))?bouncePanel(params,tune=>{
  // A tuning change is an input boundary for a delayed key release.
  clock.at(performance.now(),true)
  player.game.nextTune=tune
  updated=true
},auto=>{
  clock.at(performance.now(),true)
  $('auto').checked=auto
  $('auto').oninput()
}):null
const curve=params.get('curve')
const twistTrial=curve==='chart'?ChartTwistTrial:curve==='gentle'?TwistTrial:
  curve==='takeoff'?TakeoffTrial:CoastTrial
const highBounce=progressive&&params.get('lab')==='twist'?twistTrial:PlayableSpring
const Release=lab?LabFlight:spring?highBounce:timed?TimedFlight:trial?FastFlight:ReleaseFlight
const releaseName=progressive?'High bounce':recover?'Previous bounce':unload?'Early lift':spring?'Spring bed':timed?'Pose timing':trial?'Fast trial':'Release'
const modeSettings={hold:{...defaults},release:settings}
let controls=params.get('controls')==='hold'?'hold':'release'
let prefs=modeSettings[controls]
const practiceGame=()=>controls==='hold'?new Flight(prefs,meter,clips):new Release(unload?{...prefs,unload,recover,progressive}:prefs,meter,clips,lab?.tune)
let map=restoreBindings()
try{map=restoreBindings(JSON.parse(localStorage.getItem(name)))}catch{/* Local file storage is optional. */}
const clock=inputClock(advance,()=>!run.example&&!run.board.ended?run.game:null)
const arenas=arenaPicker('trampoline',()=>{
  clock.reset()
  player.game.setSafetyPlatforms(arenas.competing)
  if(run!==player)run.game.setSafetyPlatforms(arenas.competing)
  updated=true
})
let view=0,updated=true,capturing=null,selectedMinutes=0,ready=false
const cameras=[[0,1],[.55,1],[-.55,1],[.49,1.92],[0,.9]]
const physical=new Map(),pointers=new Map()
const maps=[$('play'),$('physics'),$('keys')]
const demos={
  twists:{input:twistRun,seconds:runSeconds,label:'Twist demo'},
  shapes:{input:routine,seconds:16.31,label:'Shape demo'}
}
const bounceDemo={...springDemo,label:'Bounce demo',speed:springDefaults.speed}
const springExample=progressive?strongHeightRun:recover?heightRun:unload?tripleTuck:bounceDemo
const releaseDemos={
  double:doublePikeDemo,
  triple:triplePikeDemo,
  cody:{label:'Cody',input:g=>dropInput(g,dropTrials[0]),seconds:11.2},
  pullover:{label:'Back pullover',input:g=>dropInput(g,dropTrials[1]),seconds:11.2},
  linkedCody:{label:'¾ back to Cody',input:g=>dropInput(g,dropTrials[2]),seconds:11.2},
  twists:timed?timedTwists:trial?fastDemo:{input:releaseTwists,seconds:releaseTwistSeconds,label:'Twist demo'},
  shapes:{input:releaseShapes,seconds:releaseShapeSeconds,label:'Shape demo'},
  layout:{input:releaseInput,seconds:9.35,label:'Straight back'}
}
function createRun(minutes,example=null,board=new Score({minutes,demo:Boolean(example),storage:trial||timed||spring?null:undefined})){
  // A watch run has its own clock, controller, bindings-independent inputs
  // and score. Closing it restores the live session exactly where it paused.
  const Demo=spring&&controls==='release'?PlayableSpring:example?.fast?FastFlight:controls==='hold'?Flight:timed?TimedFlight:ReleaseFlight
  const demoClips=example?.fast||Demo===TimedFlight||Demo===PlayableSpring?clips:undefined
  const game=example?new Demo({...example.settings,speed:example.speed??1},meter,demoClips):practiceGame()
  game.setSafetyPlatforms(arenas.competing)
  example?.warmUp?.(game)
  return {game,board,elapsed:0,started:false,example,awardUntil:0,hold:0}
}
let player=createRun(0),run=player
function clear(keepJump=false){
  const jumpHeld=clearControls(physical,pointers,keepJump)
  if(!run.example)run.game.clearKeys()
  updated=true
  return jumpHeld
}
function updateDemoButton(){
  const demo=spring&&controls==='release'?springExample.label:'Twist demo'
  $('demo').querySelector('span').textContent=run.example?'End demo':demo
  $('demo').setAttribute('aria-label',run.example?'End demo':'Watch '+demo.toLowerCase())
}
function change(next){
  clear()
  run=next
  $('mode').textContent=run.example?.label||'Free play'
  $('controlName').hidden=Boolean(run.example)&&!run.example.fast&&!(run.game instanceof TimedFlight)&&run.example!==bounceDemo
  $('controlName').textContent=run.game.releaseTiming?releaseName:'Hold assist'
  if(run.example===triplePikeDemo)$('controlName').textContent='100% jump · 55% flip'
  updateDemoButton()
  $('scoreTitle').textContent=run.example?'Demo score':'Score'
  $('score').textContent=run.board.score
  $('best').textContent=run.board.best
  $('rate').hidden=!run.example
  $('rate').textContent='1×'
  document.querySelector('.best').hidden=Boolean(run.example)
  clock.reset()
}
function startDemo(which){
  let example=controls==='hold'?demos[which]:releaseDemos[which]
  if(spring&&controls==='release'){
    example=springExample
    if(which==='fullTwist')example=twistDemo(player.game.settings)
    if(which==='seat')example=seatDrop
    if(which==='tripleTuck')example=progressive?strongTripleTuck:{...tripleTuck,settings:{...tripleTuck.settings,recover}}
  }
  change(createRun(0,example))
  closeMenu()
}
function start(minutes){
  player.board.reset({minutes})
  player=createRun(minutes,null,player.board)
  change(player)
  closeMenu()
}
function recenter(retry=false){
  const keepJump=retry&&!run.example&&run.game.phase==='miss'
  if(run.example)change(player)
  if(run.board.ended){start(run.board.minutes);return}
  const jumpHeld=clear(keepJump)
  run.game.reset()
  if(jumpHeld)run.game.press('Space')
  run.board.recenter()
  run.awardUntil=0
  clock.reset()
}
function camera(){view=(view+1)%cameras.length;updated=true}
$('rate').onclick=()=>{
  if(!run.example)return
  const normal=run.example.speed??1
  const rate=run.game.settings.speed===normal?.5:1
  run.game.settings.speed=normal*rate
  $('rate').textContent=rate+'×'
}
$('reset').onclick=()=>recenter()
$('retry').onclick=()=>recenter(true)
$('camera').onclick=camera
$('demo').onclick=()=>run.example?change(player):startDemo('twists')
$('showTwists').onclick=()=>startDemo('twists')
$('showFullTwist').onclick=()=>startDemo('fullTwist')
$('showSeat').onclick=()=>startDemo('seat')
$('showTripleTuck').onclick=()=>startDemo('tripleTuck')
$('showDouble').onclick=()=>startDemo('double')
$('showTriple').onclick=()=>startDemo('triple')
$('showShapes').onclick=()=>startDemo('shapes')
$('showLayout').onclick=()=>startDemo('layout')
$('showCody').onclick=()=>startDemo('cody')
$('showPullover').onclick=()=>startDemo('pullover')
$('showLinkedCody').onclick=()=>startDemo('linkedCody')

// Pause screen. Settings change the live player and leave demo inputs alone.
const controlModes=all('#controlModes button')
for(const b of controlModes)b.onclick=()=>{
  if(controls===b.dataset.controls)return
  controls=b.dataset.controls
  prefs=modeSettings[controls]
  clear()
  player.game=practiceGame()
  player.game.setSafetyPlatforms(arenas.competing)
  player.board.recenter()
  player.awardUntil=0
  clock.reset()
  reflectSettings()
  displayKeys()
}
const stats=['jump','flip','twist']
const maxed=settings=>stats.every(id=>settings[id]===1)
function rememberMax(){
  // Leave the main address clean. Changes there last for this session.
  if(!spring||controls!=='release'||!params.has('feel'))return
  // Keep the athlete choice scoped to this link. Other open practice tabs
  // (and the original unparameterized Spring bed) retain their own settings.
  const url=new URL(location.href)
  if(maxed(prefs))url.searchParams.set('stats','max')
  else url.searchParams.delete('stats')
  if(url.href!==location.href)history.replaceState(history.state,'',url)
}
const sliders=['speed','strictness',...stats]
const assistRanges=Object.fromEntries(stats.map(id=>[id,{min:$(id).min,max:$(id).max}]))
function reflectSettings(){
  const release=controls==='release'
  $('showLayout').hidden=!release||spring
  $('showDrops').hidden=!release||spring
  $('showShapes').hidden=spring&&release
  $('showFullTwist').hidden=!(spring&&release)
  $('showSeat').hidden=!(progressive&&release)
  $('showTripleTuck').hidden=!(recover&&release)
  $('liftHelp').hidden=!(unload&&!recover&&release)
  $('returnHelp').hidden=!(recover&&!progressive&&release)
  $('highHelp').hidden=!(progressive&&release)
  $('compareHeight').parentElement.hidden=progressive
  $('comparePrevious').parentElement.hidden=!progressive
  $('speedHelp').hidden=!(spring&&release)
  $('trialRuns').hidden=!(release&&trial)
  $('maxStats').hidden=!release
  for(const id of Object.keys(prefs)){
    if(sliders.includes(id)){
      if(stats.includes(id))Object.assign($(id),release?{min:'.1',max:'1'}:assistRanges[id])
      $(id).value=prefs[id]
      const percent=id==='strictness'||release&&stats.includes(id)
      $(id).previousElementSibling.value=percent?Math.round(prefs[id]*100)+'%':prefs[id].toFixed(2)+'×'
    }else $(id).checked=prefs[id]
  }
  if(lab&&controls==='release')player.game.recordSettings(prefs)
  Object.assign(player.game.settings,prefs)
  updated=true
}
for(const k of Object.keys(prefs))$(k).oninput=()=>{
  prefs[k]=sliders.includes(k)?+$(k).value:$(k).checked
  if(stats.includes(k))rememberMax()
  reflectSettings()
}
$('maxStats').onclick=()=>{
  Object.assign(prefs,maxStats)
  rememberMax()
  reflectSettings()
}
$('defaults').onclick=()=>{
  Object.assign(prefs,controls==='release'?initialSettings:defaults)
  rememberMax()
  reflectSettings()
}
function chooseMinutes(v){
  selectedMinutes=v
  for(const b of all('[data-minutes]'))b.setAttribute('aria-pressed',String(+b.dataset.minutes===v))
  $('sessionSummary').textContent=v?'The clock starts on your first jump. A new session clears your current score.':
    'No time limit. A new session clears your current score.'
}
for(const b of all('[data-minutes]'))b.onclick=()=>chooseMinutes(+b.dataset.minutes)
$('new').onclick=()=>start(selectedMinutes)
function tab(id){
  setCapture(null)
  for(const section of maps)section.hidden=section.id!==id
  for(const button of all('[data-page]'))button.setAttribute('aria-pressed',String(button.dataset.page===id))
  menu.scrollTop=0
}
function openMenu(){
  if(!ready||menu.open)return
  clear()
  chooseMinutes(player.board.minutes)
  $('title').textContent=run.example?'Demo paused':run.board.ended?'Time’s up':'Paused'
  $('resume').textContent=run.board.ended?'Close':'Resume'
  tab('play')
  menu.showModal()
}
function closeMenu(){
  if(menu.open)menu.close()
  clock.reset()
  updated=true
}
menu.addEventListener('cancel',e=>{e.preventDefault();capturing?setCapture(null):closeMenu()})
menu.addEventListener('close',()=>{setCapture(null);clock.reset()})
for(const b of all('[data-page]'))b.onclick=()=>tab(b.dataset.page)
$('pause').onclick=openMenu
$('resume').onclick=closeMenu

// Remapping is a bijection, including reset and camera. Escape stays reserved.
const prompt='Select a key, then press a letter, number, arrow or Space. Occupied keys swap places.'
function setCapture(action,message=''){
  capturing=action
  $('remapMessage').textContent=message||(action?'Press a key for '+actions[action]+'. Esc cancels.':prompt)
  for(const b of all('[data-edit]')){
    const selected=b.dataset.edit===action
    b.textContent=selected?'Press a key':label(map[b.dataset.edit])
    b.setAttribute('aria-pressed',String(selected))
  }
}
function displayKeys(){
  for(const el of all('[data-bind]')){
    const key=label(map[el.dataset.bind])
    el.textContent=key
    el.classList.toggle('long',key.length>2)
  }
  for(const b of controlModes)b.setAttribute('aria-pressed',String(b.dataset.controls===controls))
  const flipKeys=label(map.ArrowLeft)+' or '+label(map.ArrowRight)
  const release=controls==='release'
  const springMode=spring&&release
  updateDemoButton()
  $('showTwists').textContent=springMode?springExample.label:timed&&release?'Twist timing':trial&&release?'Full twist':'Twists & flips'
  if(recover){
    $('comparePower').href='?start=1&feel=spring&bed=unload&stats=max'
    $('comparePower').textContent='Compare Early lift with max stats ↗'
  }else if(unload){
    $('comparePower').href='?start=1&feel=spring&stats=max'
    $('comparePower').textContent='Compare Spring bed with max stats ↗'
  }
  document.querySelector('#controlModes button[data-controls="release"]').textContent=releaseName
  const compare=spring?'compareSpring':timed?'compareTiming':trial?'compareSpeed':null
  if(compare){
    $(compare).href='?start=1&feel=release'
    $(compare).textContent='Open standard Release in a new tab ↗'
  }
  $('controlName').textContent=release?releaseName:'Hold assist'
  document.title='Tramped · Free Play · '+$('controlName').textContent
  $('controlSummary').textContent=release?
    'Hold '+flipKeys+' to charge. Release on the bed to flip at takeoff or on the way up to start immediately.':
    'Hold '+flipKeys+' through takeoff to flip automatically. Release on the bed for partial power.'
  if((timed||spring)&&release)$('controlSummary').textContent+=' Press the shape as you release the arrow. If the pose finishes before the flip starts, you miss its boost.'
  const shapeHelp=release?
    'As you release, press '+label(map.KeyF)+' for layout, '+label(map.KeyS)+' for tuck or '+label(map.KeyD)+' for pike. When prompted, release the shape to slow the flip and land.':
    'Release and press again for another flip. Hold '+label(map.KeyF)+' through takeoff for a straight flip. Release a tuck or pike to open.'
  const jumpHelp=springMode?'Press '+label(map.Space)+' to start the drop. Keep holding it through contact to build height.':'Hold '+label(map.Space)+' to build height.'
  $('help').textContent=jumpHelp+' '+$('controlSummary').textContent+' '+shapeHelp+
    ' Tap '+label(map.ArrowUp)+' once for a half twist or twice for a full twist. Tuck opens to puck and pike opens to straight before you twist.'
  if((timed||spring)&&release)$('help').textContent+=' Each pose takes 100 ms of game time. Twisting from layout can speed up the flip. Twisting from tuck or pike slows it by 20%.'
  if(trial&&release)$('help').textContent+=' You can also tap '+label(map.ArrowUp)+' twice on the bed to queue a full twist before takeoff.'
  if(trial&&release)$('help').textContent+=' For a double back pike at default power, hold '+label(map.ArrowLeft)+
    ' on the third descent. Hold '+label(map.KeyD)+' and release the arrow as the bed bends. Let go of '+
    label(map.KeyD)+' at the green cue.'
  $('dropHelp').textContent='For a front or back drop, use a short arrow charge and open near horizontal. Hold '+
    label(map.Space)+' to keep bouncing on that side. Charge again to rotate out. Facing right, use '+
    label(map.ArrowLeft)+' and '+label(map.KeyS)+' for a tucked Cody from your stomach (450°) or a back pullover (270°).'
  if(springMode)$('dropHelp').textContent+=' For a seat drop, hold '+label(map.KeyD)+' through an upright landing.'
  $('camera').title='Camera ('+label(map.KeyC)+')'
  $('reset').title='Recenter ('+label(map.KeyR)+')'
}
function saveKeys(next,message){
  map=next
  try{localStorage.setItem(name,JSON.stringify(map))}catch{message+=' Keys apply to this page only.'}
  displayKeys()
  setCapture(null,message)
}
for(const [action,title] of Object.entries(actions)){
  const row=document.createElement('div'),b=document.createElement('button')
  b.dataset.edit=action
  b.setAttribute('aria-label','Assign '+title)
  b.onclick=()=>setCapture(capturing===action?null:action)
  row.append(title,b)
  $('bindings').append(row)
}
$('restoreKeys').onclick=()=>saveKeys({...standard},'Default keys restored.')

// Keyboard and pointer inputs share actions. Releasing one input must not
// cancel a hold from another finger or a physical keyboard.
function press(action,timestamp){
  if(action==='KeyC'){camera();return}
  if(action==='KeyR'){recenter();return}
  if(run.example)change(player)
  clock.at(timestamp,true)
  if(run.board.ended)return
  if(run.game.phase==='miss')recenter(true)
  if(action==='Space')run.jumpArena=arenas.current
  run.game.press(action)
  updated=true
}
function release(action,timestamp){
  if(!action||[...physical.values(),...pointers.values()].includes(action))return
  if(!run.example&&!menu.open&&!arenas.open&&!document.hidden)clock.release(run.game,action,timestamp)
  else run.game.release(action)
  updated=true
}
for(const b of pads){
  b.onpointerdown=e=>{
    if(e.button!==0||menu.open||!ready)return
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    press(b.dataset.key,e.timeStamp)
    pointers.set(e.pointerId,b.dataset.key)
  }
  b.onlostpointercapture=b.onpointerup=b.onpointercancel=e=>{
    const action=pointers.get(e.pointerId)
    pointers.delete(e.pointerId)
    release(action,e.timeStamp)
  }
  b.oncontextmenu=e=>e.preventDefault()
  b.onkeydown=e=>{
    if(e.code==='Enter'&&!e.repeat){
      e.preventDefault()
      press(b.dataset.key,e.timeStamp)
      physical.set(e.code,b.dataset.key)
    }
  }
}
addEventListener('keydown',e=>{
  if(e.metaKey||e.altKey||e.ctrlKey||!ready||arenas.open)return
  if(e.code==='Space'&&e.target.closest?.('.arena-controls'))return
  if(e.code==='Escape'){
    e.preventDefault()
    if(!e.repeat)capturing?setCapture(null):menu.open?closeMenu():openMenu()
    return
  }
  if(menu.open){
    if(!capturing||e.code==='Tab')return
    e.preventDefault()
    if(e.repeat)return
    if(!bindable(e.code)){setCapture(capturing,'Use a letter, number, arrow or Space. Esc cancels.');return}
    const other=lookup(map,e.code)
    const msg=actions[capturing]+' uses '+label(e.code)+'.'+(other&&other!==capturing?' '+actions[other]+' now uses '+label(map[capturing])+'.':'')
    saveKeys(assign(map,capturing,e.code),msg)
    return
  }
  const action=lookup(map,e.code)
  if(!action)return
  e.preventDefault()
  if(e.repeat||physical.has(e.code))return
  press(action,e.timeStamp)
  physical.set(e.code,action)
})
addEventListener('keyup',e=>{
  const action=physical.get(e.code)
  physical.delete(e.code)
  release(action,e.timeStamp)
})
function interrupt(){
  clear()
  clock.reset()
  if(!arenas.open&&run.started&&!run.board.ended)openMenu()
}
addEventListener('blur',interrupt)
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt();clock.reset()})

const degrees=v=>Math.round(Math.abs(v)*360)+'°'
const timeString=v=>Math.floor(v/60)+':'+String(v%60).padStart(2,'0')
function displaySpeeds(s){
  const active=s instanceof SpringFlight
  $('flightSpeeds').hidden=$('simRate').hidden=$('powers').hidden=!active
  if(!active)return
  const peak=s.count&&s.stage==='fall'?s.peak:(s.pendingLanding??s.lastLanding)?.peak
  $('lastPeak').textContent=peak?peak.toFixed(2):'—'
  const values=stats.map(id=>Math.round(100*s.settings[id])+'%')
  $('powers').textContent=maxed(s.settings)?'Max stats · 100%':'J '+values[0]+'  F '+values[1]+'  T '+values[2]
  $('powers').title='Jump '+values[0]+', flip '+values[1]+', twist '+values[2]
  const vertical=Math.round(s.v*100)/100
  $('verticalSpeed').textContent=(vertical<0?'−':vertical>0?'+':'')+Math.abs(vertical).toFixed(2)
  $('takeoffSpeed').textContent=s.takeoffSpeed>0?s.takeoffSpeed.toFixed(2):'—'
  $('simRate').textContent=s.timeScale.toFixed(2)+'×'
}
function display(stats){
  const {game:s,board,elapsed,example,awardUntil}=run
  const bed=s.phase==='bed',idle=s.phase==='ready',miss=s.phase==='miss'
  const result=bed?(s.pendingLanding??s.lastLanding):null
  $('score').textContent=board.score
  $('best').textContent=board.best
  $('clock').textContent=timeString(board.minutes?Math.ceil(board.remaining):Math.floor(elapsed))
  $('jumpNo').textContent=String(Math.max(1,s.count+Number(bed))).padStart(2,'0')
  $('height').textContent=(bed?(-stats.depth).toFixed(2).replace('-','−'):s.h.toFixed(2))
  displaySpeeds(s)
  lab?.display(player.game,example)
  const onBody=(idle||bed)&&s.support!=='feet'
  // Scoring keeps the takeoff facing until touchdown. Show the actual
  // facing as soon as a half twist finishes, including on the descent.
  const right=s.twisting?s.facing==='right':Math.cos(s.yaw)>=0
  $('facing').textContent=onBody?(s.support==='front'?'Front drop':s.support==='seat'?'Seat drop':'Back drop'):
    s.twisting?'Twisting':s.preparing?'Preparing':right?'Facing right':'Facing left'
  $('flipAngle').textContent=degrees(result?.flip??(s.angle-s.startAngle)/(2*Math.PI))
  $('twistAngle').textContent=degrees(result?.twist??s.twist)
  $('flipStat').classList.toggle('active',Boolean(s.spin||s.armed||result?.flip>.5))
  $('twistStat').classList.toggle('active',Boolean(s.twistGoal||result?.twist))
  // Directional charge is relative to the screen. A half turn swaps front
  // and back, so label the next charge from the current landing direction.
  $('leftName').textContent=right?'Back':'Front'
  $('rightName').textContent=right?'Front':'Back'
  const p=s.releaseTiming&&s.hand?s.charge*s.hand:s.armed||s.charge*s.hand
  $('power').style.left=(50-Math.max(0,p)*50)+'%'
  $('power').style.width=Math.abs(p)*50+'%'
  const charge=chargeFeedback(s,map)
  $('chargeTitle').textContent=charge.title
  let message=miss?missFeedback(s.lastLanding,s.notice):s.notice
  const queue=degrees(s.twistGoal)
  if(board.ended)message='Time’s up · '+board.score+' points'
  else if(example?.hint&&!miss)message=example.hint(s,map)
  else if(charge.urgent)message=charge.hint
  else if(!message){
    if(s.preparing)message=s.turns[0].shape==='puck'?'Tuck → puck':
      s.turns[0].entry.hip>55&&s.turns[0].entry.knee<30?'Pike → straight':'Opening to straight'
    else if(s.twisting)message=(s.twistShape==='puck'?'Puck':'Straight')+' · '+queue+' twist'
    else if(s.twistQueued)message=queue+' twist queued'
    else if(idle)message=s instanceof SpringFlight?'Hold '+label(map.Space)+' to drop and bounce':'Hold '+label(map.Space)+' to jump'
    else if(!example)message=charge.hint
  }
  $('stage').classList.toggle('miss',miss||board.ended)
  $('retry').hidden=!miss&&!board.ended
  $('retry').textContent=board.ended?'Play again':'Try again'
  if($('hint').textContent!==message)$('hint').textContent=message
  $('hint').classList.toggle('opening',(s instanceof FastFlight||s instanceof TimedFlight)&&s.openNow&&!board.ended)
  const showAward=board.last?.points>0&&awardUntil>s.total&&!message
  $('award').hidden=!showAward
  if(showAward){
    $('skill').textContent=board.last.label
    $('gain').textContent='+'+board.last.points
    $('chain').textContent=board.chain>1?'×'+board.chain+' linked':''
  }
  for(const b of pads){
    const held=s.keys.has(b.dataset.key)
    b.classList.toggle('held',held)
    b.setAttribute('aria-pressed',String(held))
  }
  canvas.dataset.phase=s.phase
  canvas.dataset.centerX=stats.x.toFixed(5)
  canvas.dataset.centerY=stats.com.toFixed(5)
  canvas.dataset.footX=stats.footX.toFixed(5)
  canvas.dataset.bedX=stats.bedX?.toFixed(5)??''
  canvas.dataset.support=s.support
  canvas.dataset.fall=s.fall?(s.fall.settled?'resting':'falling'):''
  canvas.dataset.controls=s.releaseTiming?'release':'hold'
  canvas.dataset.feel=s instanceof SpringFlight?'spring':s instanceof TimedFlight?'timed':s instanceof FastFlight?'fast':'standard'
  canvas.dataset.bounce=s.count
  canvas.dataset.flipRate=String(s.phase==='air'?s.rotation*180/Math.PI:0)
  canvas.dataset.twist=String(Math.round(s.twist*360))
  canvas.dataset.twistShape=s.twisting?s.twistShape:''
  canvas.dataset.preparing=s.preparing?s.turns[0].shape:''
  canvas.dataset.view=String(view)
}
function advance(seconds){
  const {game:s,board,example}=run
  if(board.ended)return false
  if(s.phase!=='ready'||s.settings.auto||example)run.started=true
  if(!run.started&&!s.hand)return false
  if(example&&s.total>=example.seconds-1e-7){
    run.hold+=seconds
    if(run.hold>.95)change(player)
    return false
  }
  const before=s.count
  advanceSession(run,seconds)
  // A rebound can be passive, or finish in a different arena if the
  // player opened the picker while the bed was compressed.
  if(!example&&s.count>before&&s.powered&&run.jumpArena===arenas.current)arenas.earn()
  return true
}
async function init(){
  reflectSettings()
  displayKeys()
  const world=await stage(canvas,false,arenas)
  function resize(){
    const {width,height}=canvas.getBoundingClientRect()
    const scale=Math.min(devicePixelRatio,2,1760/Math.max(width,height))
    world.resize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)))
    updated=true
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  function frame(now){
    if(!menu.open&&!arenas.open&&!document.hidden){
      const active=clock.at(now)
      if(updated||active){
        display(world.render(run.game,...cameras[view]))
        updated=false
      }
    }
    requestAnimationFrame(frame)
  }
  ready=true
  if(progressive&&controls==='release'&&params.get('demo')==='seat')startDemo('seat')
  frame(performance.now())
}
init().catch(error=>{
  $('hint').textContent='Could not load the gym. Use a browser with WebGL 2.'
  console.error(error)
})
