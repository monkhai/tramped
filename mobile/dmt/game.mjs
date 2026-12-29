import '../../engine/browser.js'
import {frameLoop} from '../../web/frames.js'
import {previewMeter} from '../../web/preview-stats.js'
import {attr} from '../../web/hud.js'
import {arenaPicker} from '../../web/arenas/picker.js'
import {activate,activeKey,chargeLabel,onPress,primaryAction} from '../../web/dmt/action.js'
import {arena} from '../../web/dmt/arena.js'
import {LivePass,picture} from '../../web/dmt/presentation.js'
import {frame,replay,replayIndex} from '../../web/dmt/replay.js'
import {clamp} from '../../web/dmt/course.js'
import {bodyMeter,poses} from '../../web/flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../../web/input-clock.js'
import {pads,controls} from '../../web/dmt/pads.js'
import {lesson} from './coach.mjs'
import {examplePicker,dipReading,stroke} from '../../web/dmt/examples.js'
import {runSaver} from '../../web/dmt/save-run.js'
import {passDetails} from '../../web/dmt/routines.js'
import {passSkills} from '../../web/dmt/skills.js'
import {available,stages} from './feedback.mjs'

const $=id=>document.getElementById(id)
const text=(id,v)=>{if($(id).textContent!==v)$(id).textContent=v}
const select=(btn,on)=>attr(btn,'aria-pressed',on)
const show=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const icon=(id,name)=>attr($(id),'href','#'+name)
const buttons=[...document.querySelectorAll('[data-key]')]
const help=$('helpSheet'),canvas=document.querySelector('canvas')
const perf=__PREVIEW_STATS__&&previewMeter(canvas)
const {start:startFrames,invalidate}=frameLoop(canvas)
const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
const url=new URLSearchParams(location.search)
const routine=examplePicker()
let game=new LivePass({},meter,clips),camera=0,draw=null,review=null
const controller=pads(send)
let previous=null,lastFeedback='',cameraTimer
const clock=inputClock(dt=>game.advance(Math.min(.5,dt)),()=>game)
const hosted=!!document.querySelector('.games-link')
if(!hosted)document.body.classList.add('offline')
const arenas=arenaPicker('dmt',()=>{
  invalidate();clock.reset();previous=null
},{
  links:hosted,
  storage:globalThis.trampedArenaStorage,
  onOpen(){
    controller.clear()
    if(review)review.play=false
    else {
      game.clearKeys()
      if(game.phase==='run')game.press('Space')
    }
  }
})
const haptic=kind=>window.webkit?.messageHandlers?.feedback?.postMessage(kind)
const pressed=runSaver('touch',()=>review?.demo?null:game,()=>arenas.current.id)
const views=['Follow','Side','High']
function reset(){
  controller.clear()
  review=null
  clock.reset()
  lastFeedback=''
  previous=null
  game=new LivePass({},meter,clips)
  invalidate()
}
function primary(at){
  if(!draw||review||arenas.open||help.open||game.ended)return
  if(pressed('Space',activate(game,clock,at))){
    if(game.phase==='hurdle')arenas.earn()
    haptic('press');invalidate()
  }
}
onPress(document.querySelector('[data-key=Space]'),primary)
const allowed=(g,key)=>available(frame(g,false),key)
function send(key,down,at,twist){
  if(!draw||review||game.ended)return false
  if(down){
    if(arenas.open||help.open)return false
    if(!pressed(key,clock.press(game,key,at,allowed,twist)))return false
    haptic('press')
  }else if(arenas.open||help.open)game.release(key)
  else clock.release(game,key,at)
  invalidate()
}
function cancel(){
  controller.clear()
  if(review)review.play=false
  else if(game.phase==='run')reset()
  else if(!game.ended)game.clearKeys()
  previous=null
  invalidate()
  clock.reset()
}
function watch(demo){
  if(!draw||!demo&&!game.ended)return
  controller.clear()
  const events=!demo?game.inputs:routine.value==='lesson'?lesson(meter,clips,game.settings):null
  const frames=replay({...game.settings,routine:routine.value},meter,events,clips)
  if(demo&&routine.value==='contact')startReplay(frames.slice(stroke(frames).start),true,true)
  else startReplay(frames,demo)
}
function startReplay(frames,demo,dip=false){
  review={frames,play:true,opening:true,demo,i:0,speed:dip ? .25 : 1,dip}
  show('saveReplay',!demo)
  $('seek').max=frames.length-1
  previous=null
  invalidate()
  clock.reset()
}
function playback(){
  if(!review)return
  if(review.i===review.frames.length-1)review.i=0
  review.play=!review.play
  review.opening=review.play&&review.i===0
  previous=null
  invalidate()
}
function leave(){
  if(!review)return
  review=null
  previous=null
  invalidate()
  clock.reset()
}
function switchCamera(){
  camera=(camera+1)%3
  text('lens',views[camera])
  attr($('view'),'aria-label','Camera, '+views[camera])
  text('cameraName',views[camera])
  show('cameraName',true)
  clearTimeout(cameraTimer)
  cameraTimer=setTimeout(()=>show('cameraName',false),1000)
  invalidate()
}

function display(s){
  const done=s.ended&&s.t>=(s.result.readyAt??.32)
  const view=review?(review.demo?'demo':'replay'):s.ready?'ready':done?'result':'live'
  const body=document.body
  if(body.dataset.view!==view){
    body.dataset.view=view
    show('loading',false)
    show('result',view==='result')
    show('badge',!!review||view==='live')
    show('setup',s.ready&&!review)
    show('attempt',!s.ready&&!review)
    show('transport',!!review)
    if(view==='result'){
      text('outcome',s.result.message)
      text('place',s.result.ok?'Zone '+s.result.zone+'   /   Mount':'Try again   /   '+(s.leg||'Run-up'))
      text('details',s.result.ok?passSkills(s.steps):passDetails(s,true))
    }
  }
  text('leftFlip',s.reversed?'Front':'Back')
  text('rightFlip',s.reversed?'Back':'Front')
  const feedback=done?(s.result.ok?'land':'miss'):''
  if(!review&&lastFeedback!==feedback&&feedback)haptic(feedback)
  lastFeedback=feedback
  const dip=review?.dip&&dipReading(s)
  text('leftCharge',chargeLabel(s,'ArrowLeft'))
  text('rightCharge',chargeLabel(s,'ArrowRight'))
  const action=primaryAction(s)
  text('action',action??(s.phase==='hurdle'?'Jump':'Auto'))
  icon('actionIcon',s.ready?'run':s.run||s.phase==='hurdle'?'jump':'lift')
  text('leg',(review?(review.demo?'Demo':'Replay')+'  ·  ':'')+(dip?dip.action:stages(s)))
  text('metric',dip?dip.motion+' · '+dip.time:s.run?s.vx.toFixed(1)+' m/s':s.ended?s.result.ok?'Zone '+s.result.zone:'Miss':
    s.phase==='bed'?'Contact':s.phase==='hurdle'?'Entry':Math.round(s.roll)+'°'+(s.twist?'   /   '+Math.round(s.twist*360)+'°':''))
  const elapsed=(s.total/game.timeScale).toFixed(2)
  text('method','Pass time   '+elapsed+' s')
  for(const button of buttons){
    const key=button.dataset.key,isMain=key==='Space'
    const held=activeKey(s,key)
    select(button,held)
    attr(button,'aria-disabled',!!review||(isMain?!action:!held&&!available(s,key)))
  }
  if(review){
    $('seek').value=Math.floor(review.i)
    icon('toggleIcon',review.play?'pause':'play')
    attr($('playback'),'aria-label',review.play?'Pause':'Play')
    text('speed',review.speed===1?'1×':review.speed===.5?'½×':'¼×')
    attr($('seek'),'aria-valuetext',elapsed+' seconds')
  }
}

function bind(id,fn){
  $(id).addEventListener('click',e=>{
    e.currentTarget.blur()
    if(draw)fn()
  })
}
for(const b of buttons){
  if(b.dataset.key==='Space')continue
  b.addEventListener('pointerdown',e=>{
    // The last drawn frame can still show a disabled twist pad when
    // this tap is already on the bed. Validate at the event time in send.
    if(e.button!==0||!draw||review)return
    e.preventDefault()
    controller.down(e.pointerId,b.dataset.key,e.timeStamp)
    if(controller.owns(e.pointerId))b.setPointerCapture(e.pointerId)
  })
  b.addEventListener('pointermove',e=>{
    if(!controller.owns(e.pointerId))return
    const next=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-key]')
    if(next)controller.slide(e.pointerId,next.dataset.key,e.timeStamp)
  })
  b.addEventListener('pointerup',e=>controller.up(e.pointerId,e.timeStamp))
  for(const event of ['lostpointercapture','pointercancel'])b.addEventListener(event,e=>{
    if(controller.owns(e.pointerId))cancel()
  })
  // Keyboard and assistive-technology clicks have no pointer stream.
  b.addEventListener('click',e=>{
    if(e.detail||review||b.getAttribute('aria-disabled')==='true')return
    const key=b.dataset.key
    if(key==='ArrowUp'){controller.down('assist',key,e.timeStamp);controller.up('assist',e.timeStamp)}
    else send(key,!game.keys.has(key),e.timeStamp)
  })
}
bind('watch',()=>watch(true))
bind('review',()=>watch(false))
bind('playback',playback)
bind('exit',leave)
bind('speed',()=>{
  if(!review)return
  review.speed=review.speed===1?.5:review.speed===.5?.25:1
  invalidate()
})
$('seek').addEventListener('input',e=>{
  if(!review)return
  review.play=false
  review.i=Number(e.currentTarget.value)
  invalidate()
})
bind('view',switchCamera)
for(const id of ['restart','again'])bind(id,()=>reset())
bind('guide',()=>{help.showModal();clock.reset();previous=null})
for(const id of ['dismiss','understood'])bind(id,()=>help.close())
help.onclose=()=>{invalidate();clock.reset();previous=null}
addEventListener('keydown',e=>{
  if(e.target.tagName==='SELECT')return
  if(e.target.tagName==='SELECT'||e.ctrlKey||e.altKey||e.metaKey||arenas.open||help.open||!draw)return
  if(e.code==='Space'&&e.target.tagName==='BUTTON')return
  if(!controls.includes(e.code)&&!['Space','KeyC','KeyR','KeyV','Escape'].includes(e.code))return
  e.preventDefault()
  if(e.repeat)return
  if(e.code==='KeyC')return switchCamera()
  if(e.code==='KeyR')return reset()
  if(review){
    if(e.code==='Space')playback()
    if(e.code==='Escape')leave()
    return
  }
  if(e.code==='KeyV'&&game.phase==='ready')return watch(true)
  if(e.code==='Space')return primary(e.timeStamp)
  if(controls.includes(e.code))controller.down(e.code,e.code,e.timeStamp,e.code==='ArrowUp'&&e.shiftKey?.25:undefined)
})
addEventListener('keyup',e=>controller.up(e.code,e.timeStamp))
addEventListener('blur',cancel)
document.addEventListener('visibilitychange',cancel)
new ResizeObserver(invalidate).observe(canvas)
function loop(now,dirty){
  if(arenas.open||help.open||document.hidden)return
  if(__PREVIEW_STATS__)perf?.start()
  let s
  if(review){
    if(!review.play&&!dirty)return
    // WebKit can spend hundreds of milliseconds presenting the first
    // picture and controls. Start timing on the following display callback
    // so that setup time never advances the recorded run-up.
    if(review.opening&&previous!==null){
      review.opening=false
      previous=now
      if(!dirty)return review.play
    }
    const last=review.frames.length-1
    const dt=previous===null?0:clamp((now-previous)/1000,0,.5)
    if(review.play)review.i=replayIndex(review,dt,game.timeScale)
    if(review.i===last)review.play=false
    s=review.frames[Math.floor(review.i)]
  }else{
    if(!dirty&&(game.phase==='ready'||game.ended&&game.t>=Math.max(2.6,game.landing?.duration??0)))return
    clock.at(now)
    s=frame(game,false)
  }
  previous=now
  if(__PREVIEW_STATS__)perf?.draw()
  draw(picture(game,s,review),camera,review?.dip)
  display(s)
  if(__PREVIEW_STATS__)perf?.end()
  return review?review.play:game.phase!=='ready'
}
reset()
arena(canvas,game.window,{embedded:true,arenas}).then(renderer=>{
  draw=renderer
  if(url.has('watch')||routine.value==='contact')watch(true)
  startFrames(loop)
}).catch(err=>{
  text('loading','This view needs WebGL 2. Open the review in Safari or Chrome.')
  console.error(err)
})
