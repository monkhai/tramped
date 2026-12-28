import '../engine/browser.js'
import {frameLoop} from './frames.js'
import {previewMeter} from './preview-stats.js'
import {attr,flipCharge} from './hud.js'
import {rankedGame} from './ranked/game.js'
import {trampolineSettings} from './ranked/rules.js'
import {arenaPicker} from './arenas/picker.js'
import {stage} from './scene.js'
import {advanceSession,inputClock} from './input-clock.js'
import {clearControls} from './practice-controls.js'
import {createPracticeFlight} from './practice-mode.js'
import {bodyMeter,poses} from './flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'
import {strongHeightRun,seatDrop} from './spring-demo.js'
import {session} from '../transition/session.js'
import {Score,formatDifficulty} from './score.js'
import {actions,lookup,assign,restoreBindings,standard,bindable,label} from './keys.js'

const $=id=>document.getElementById(id)
const all=s=>[...document.querySelectorAll(s)]
const canvas=document.querySelector('canvas'),menu=$('menu'),tally=$('skillTally')
const {start:startFrames,invalidate}=frameLoop(canvas)
const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
const pads=all('[data-key]')
const flipPads=pads.filter(button=>button.dataset.flip)
const name='tramped.controls.v1'
const demoLink=new URLSearchParams(location.search).get('demo')
let map=restoreBindings()
try{map=restoreBindings(JSON.parse(localStorage.getItem(name)))}catch{/* Local file storage is optional. */}
const practiceClock=inputClock(advance,()=>!run.example&&!run.board.ended?run.game:null)
let clock=practiceClock,ranked
const arenas=arenaPicker('trampoline',()=>{
  clock.reset()
  player.game.setSafetyPlatforms(arenas.competing)
  if(run!==player)run.game.setSafetyPlatforms(arenas.competing)
  invalidate()
})
let view=0,capturing=null,selectedMinutes=0,ready=false
const cameras=[[0,1],[.55,1],[-.55,1],[.49,1.92],[0,.9]]
const physical=new Map(),pointers=new Map()
const maps=[$('play'),$('keys')]

function createRun(minutes,example=null,board=new Score({minutes,demo:Boolean(example),storage:null})){
  // The demo uses its own controller and score so the live session can resume.
  const game=example?new PlayableSpring({...example.settings,speed:example.speed},meter,clips):
    createPracticeFlight(meter,clips)
  game.setSafetyPlatforms(arenas.competing)
  example?.warmUp?.(game)
  return {game,board,elapsed:0,started:false,example,hold:0}
}
let player=createRun(0),run=player,displayedSkills=null
function clear(keepJump=false){
  const jumpHeld=clearControls(physical,pointers,keepJump)
  if(!run.example)run.game.clearKeys()
  invalidate()
  return jumpHeld
}
function change(next){
  clear()
  run=next
  const demo=Boolean(run.example)
  const action=demo?'End demo':'Watch height run'
  $('demo').setAttribute('aria-label',action)
  $('demo').title=action
  $('demo').querySelector('use').setAttribute('href',demo?'#stop-icon':'#play-icon')
  $('playback').hidden=!demo
  $('mode').textContent=run.example?.label??''
  $('rate').textContent='1×'
  $('rate').setAttribute('aria-pressed','false')
  $('timer').hidden=!run.board.minutes
  clock.reset()
}
function startDemo(example){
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
  if(ranked?.active)return ranked.abort('Attempt ended')
  const keepJump=retry&&!run.example&&run.game.phase==='miss'
  if(run.example)change(player)
  if(run.board.ended){start(run.board.minutes);return}
  const jumpHeld=clear(keepJump)
  run.game.reset()
  if(jumpHeld)run.game.press('Space')
  run.board.recenter()
  clock.reset()
}
function camera(){view=(view+1)%cameras.length;invalidate()}
$('rate').onclick=()=>{
  if(!run.example)return
  const normal=run.example.speed
  const rate=run.game.settings.speed===normal?.5:1
  run.game.settings.speed=normal*rate
  $('rate').textContent=rate+'×'
  $('rate').setAttribute('aria-pressed',String(rate===.5))
}
$('reset').onclick=()=>recenter()
$('retry').onclick=()=>recenter(true)
$('camera').onclick=camera
$('demo').onclick=()=>run.example?change(player):startDemo(strongHeightRun)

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
  $(id).scrollTop=0
}
function openMenu(){
  if(!ready||menu.open||ranked?.active||ranked?.open)return
  clear()
  chooseMinutes(player.board.minutes)
  const {score,best}=run.board
  $('sessionScore').hidden=Boolean(run.example)||(!score&&!best)
  $('sessionScore').textContent='Difficulty '+formatDifficulty(score)+' · Best '+formatDifficulty(best)
  $('title').textContent=run.example?'Demo paused':run.board.ended?'Time’s up':'Paused'
  $('resume').textContent=run.board.ended?'Close':'Resume'
  menu.showModal()
  tab('play')
  const history=$('pausedSkillTally')
  showSkills(history,run.board.skillHistory)
  history.scrollTop=history.scrollHeight
}
function closeMenu(){
  if(menu.open)menu.close()
  clock.reset()
  invalidate()
}
menu.addEventListener('cancel',e=>{e.preventDefault();capturing?setCapture(null):closeMenu()})
menu.addEventListener('close',()=>{setCapture(null);clock.reset();invalidate()})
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
  const flipKeys=label(map.ArrowLeft)+' or '+label(map.ArrowRight)
  $('help').textContent='Press '+label(map.Space)+' to start the drop. Keep holding it through contact to build height. '+
    'Hold '+flipKeys+' to charge. Release on the bed to flip at takeoff or on the way up to start immediately. '+
    'As you release, press '+label(map.KeyF)+' for layout, '+label(map.KeyS)+' for tuck or '+label(map.KeyD)+' for pike. '+
    'If the pose finishes before the flip starts, you miss its boost. Release the shape before landing to slow the flip. '+
    'Tap '+label(map.ArrowUp)+' for a half twist, or hold Shift and tap it for a quarter twist. Rapid taps spin faster and draw the arms in. Hold '+label(map.KeyA)+' to flip or twist in puck. Release it during a twist to straighten. Tuck and pike open to straight before you twist. '+
    'Each pose takes 100 ms of game time. Twisting from layout can speed up the flip. Twisting from tuck or pike slows it by 20%.'
  $('dropHelp').textContent='For a front or back drop, use a short arrow charge and open near horizontal. Hold '+
    label(map.Space)+' to keep bouncing on that side. Charge again to rotate out. Facing right, use '+
    label(map.ArrowLeft)+' and '+label(map.KeyS)+' for a tucked Cody from your stomach (450°) or a back pullover (270°). '+
    'For a seat drop, hold '+label(map.KeyD)+' through an upright landing.'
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
function press(action,timestamp,twist){
  if(ranked?.active&&action==='KeyA')return
  if(action==='KeyC'){camera();return}
  if(action==='KeyR'){recenter();return}
  if(run.example)change(player)
  if(action==='ArrowUp'&&!run.board.ended&&run.game.canStartTwist){
    clock.twist(run.game,timestamp,twist)
    invalidate()
    return
  }
  clock.at(timestamp,true)
  if(run.board.ended)return
  if(run.game.phase==='miss')recenter(true)
  if(action==='Space')run.jumpArena=arenas.current
  if(ranked?.active)clock.press(run.game,action)
  else run.game.press(action,twist)
  invalidate()
}
function release(action,timestamp){
  if(!action||[...physical.values(),...pointers.values()].includes(action))return
  if(!run.example&&!menu.open&&!arenas.open&&!document.hidden)clock.release(run.game,action,timestamp)
  else run.game.release(action)
  invalidate()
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
  press(action,e.timeStamp,action==='ArrowUp'&&e.shiftKey?.25:undefined)
  physical.set(e.code,action)
})
addEventListener('keyup',e=>{
  const action=physical.get(e.code)
  physical.delete(e.code)
  release(action,e.timeStamp)
})
function interrupt(){
  if(ranked?.active||ranked?.open)return
  clear()
  clock.reset()
  if(!arenas.open&&run.started&&!run.board.ended)openMenu()
}
addEventListener('blur',interrupt)
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt();else invalidate();clock.reset()})

const timeString=v=>Math.floor(v/60)+':'+String(v%60).padStart(2,'0')
function showSkills(list,skills){
  const rows=skills.map(({number,label,difficulty})=>{
    const row=document.createElement('li')
    const index=document.createElement('span')
    index.className='skill-number'
    index.textContent=number
    const skill=document.createElement('strong')
    skill.className='skill-name'
    skill.textContent=label
    const value=document.createElement('b')
    value.className='skill-difficulty'
    value.textContent=formatDifficulty(difficulty)
    row.append(index,skill,value)
    return row
  })
  list.replaceChildren(...rows)
  list.hidden=rows.length===0
}
function showTime(board){
  if(board.minutes){
    const time=timeString(Math.ceil(board.remaining))
    if($('clock').textContent!==time)$('clock').textContent=time
  }
}
function showCharge(power){
  for(const button of flipPads)flipCharge(button,power)
}
function display(stats){
  const {game:s,board}=run
  const miss=s.phase==='miss'
  showTime(board)
  showCharge(miss||board.ended?0:s.hand?s.charge*s.hand:s.armed)
  const retry=$('retry'),label=board.ended?'Play again':'Try again'
  if(retry.hidden!==(!miss&&!board.ended))retry.hidden=!miss&&!board.ended
  if(retry.textContent!==label)retry.textContent=label
  const message=board.ended?'Time’s up · Difficulty '+formatDifficulty(board.score):miss?'Missed landing':''
  if($('gameStatus').textContent!==message)$('gameStatus').textContent=message
  if(board.recentSkills!==displayedSkills){
    displayedSkills=board.recentSkills
    showSkills(tally,displayedSkills)
  }
  for(const b of pads){
    const held=s.keys.has(b.dataset.key)
    b.classList.toggle('held',held)
    attr(b,'aria-pressed',held)
  }
  attr(canvas,'data-phase',s.phase)
  attr(canvas,'data-center-x',stats.x.toFixed(5))
  attr(canvas,'data-center-y',stats.com.toFixed(5))
  attr(canvas,'data-foot-x',stats.footX.toFixed(5))
  attr(canvas,'data-bed-x',stats.bedX?.toFixed(5)??'')
  attr(canvas,'data-support',s.support)
  attr(canvas,'data-fall',s.fall?(s.fall.settled?'resting':'falling'):'')
  attr(canvas,'data-bounce',s.count)
  attr(canvas,'data-flip-rate',s.phase==='air'?s.rotation*180/Math.PI:0)
  attr(canvas,'data-twist',Math.round(s.twist*360))
  attr(canvas,'data-twist-shape',s.twisting?s.twistShape:'')
  attr(canvas,'data-preparing',s.preparing?s.turns[0].shape:'')
  attr(canvas,'data-view',view)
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
  const before=s.count,resting=s.fall?.settled
  advanceSession(run,seconds)
  // Before takeoff the arrow can charge, but the standing pose and camera
  // stay still. Input and resize still request a fresh frame.
  if(!run.started){
    showCharge(s.hand?s.charge*s.hand:s.armed)
    return false
  }
  // Draw the last moving frame once. A timed session still counts down
  // while the athlete rests, and input, resize and arena changes invalidate it.
  if(resting&&!board.ended){
    showTime(board)
    return false
  }
  // A rebound can be passive, or finish in a different arena if the
  // player opened the picker while the bed was compressed.
  if(!example&&s.count>before&&s.powered&&run.jumpArena===arenas.current)arenas.earn()
  return true
}
async function init(){
  displayKeys()
  const world=await stage(canvas,false,arenas)
  const perf=__PREVIEW_STATS__&&previewMeter(canvas)
  canvas.dataset.controls='release'
  canvas.dataset.feel='spring'
  let ratio
  function resize(){
    const {width,height}=canvas.getBoundingClientRect()
    ratio=devicePixelRatio
    const scale=Math.min(ratio,2,1760/Math.max(width,height))
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale))
    if(canvas.width===w&&canvas.height===h)return false
    world.resize(w,h)
    return true
  }
  new ResizeObserver(()=>{if(resize())invalidate()}).observe(canvas)
  resize()
  function frame(now,updated){
    if(!menu.open&&!arenas.open&&!document.hidden){
      if(__PREVIEW_STATS__)perf?.start()
      // Draw a still first frame under the blur without starting the clock.
      const active=!ranked?.waiting&&clock.at(now)
      if(updated||active){
        if(updated&&ratio!==devicePixelRatio)resize()
        if(__PREVIEW_STATS__)perf?.draw()
        display(world.render(run.game,...cameras[view]))
        if(__PREVIEW_STATS__)perf?.end()
        ranked?.painted()
      }
      if(ranked?.waiting)return
      if(ranked?.active)return clock.running
      const {game,board}=run
      if(board.ended)return
      if(game.fall?.settled&&!run.example)return !!board.minutes
      return !!(run.example||run.started||game.hand||game.settings.auto||game.phase!=='ready')
    }
  }
  $('loader').hidden=true
  ready=true
  ranked=rankedGame('trampoline',{
    invalidate,
    start(next){
      closeMenu()
      const game=new PlayableSpring(trampolineSettings,meter,clips)
      change({game,board:new Score({storage:null}),elapsed:0,started:false,example:null,hold:0})
      clock=next
      return game
    },
    progress(attempt){
      run.board.recentSkills=attempt.landings.map(({label,difficulty},i)=>({
        number:i+1,label,difficulty:difficulty/10
      }))
      invalidate()
    },
    leave(){
      clock=practiceClock
      change(player)
    }
  })
  if(demoLink==='seat'&&!ranked?.pending)startDemo(seatDrop)
  startFrames(frame,performance.now())
}
init().catch(error=>{
  $('loader').hidden=true
  $('gameStatus').textContent='Could not load the gym. WebGL 2 required.'
  console.error(error)
})
