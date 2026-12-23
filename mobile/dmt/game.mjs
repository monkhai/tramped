import {arenaPicker} from '../../web/arenas/picker.js'
import {activate,onPress,primaryAction} from '../../web/dmt/action.js'
import {arena} from '../../web/dmt/arena.js'
import {LivePass,picture} from '../../web/dmt/presentation.js'
import {frame,replay,replayIndex} from '../../web/dmt/replay.js'
import {clamp} from '../../web/dmt/course.js'
import {bodyMeter,poses} from '../../web/flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../../web/input-clock.js'
import {pads,controls} from './pads.mjs'
import {lesson} from './coach.mjs'
import {bedPreview,dipReading} from '../../web/dmt/bed-preview.js'
import {runSaver} from '../../web/dmt/save-run.js'
import {available,position,guide,stages,atGreen,details} from './feedback.mjs'

const $=id=>document.getElementById(id)
const text=(id,v)=>{if($(id).textContent!==v)$(id).textContent=v}
const attr=(el,key,v)=>{if(el.getAttribute(key)!==String(v))el.setAttribute(key,v)}
const select=(btn,on)=>attr(btn,'aria-pressed',on)
const show=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const icon=(id,name)=>attr($(id),'href','#'+name)
const buttons=[...document.querySelectorAll('[data-key]')]
const help=$('helpSheet'),canvas=document.querySelector('canvas')
const panel=document.querySelector('.readout')
const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
const url=new URLSearchParams(location.search)
const bed=bedPreview(meter,clips,phoneFrame,frames=>{
  reset()
  if(frames)startReplay(frames,true,true)
},()=>{clock.reset();previous=null;dirty=true})
let game=new LivePass(bed.settings,meter,clips),camera=0,draw=null,review=null
const controller=pads(send)
let dirty=true,previous=null,lastFeedback='',cameraTimer
const clock=inputClock(dt=>game.advance(Math.min(.5,dt)),()=>game)
const hosted=!!document.querySelector('.games-link')
if(!hosted)document.body.classList.add('offline')
const arenas=arenaPicker('dmt',()=>{
  dirty=true;clock.reset();previous=null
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
  game=new LivePass(bed.settings,meter,clips)
  dirty=true
}
function primary(at){
  if(!draw||review||arenas.open||help.open||game.ended)return
  if(pressed('Space',activate(game,clock,at))){
    if(game.phase==='hurdle')arenas.earn()
    haptic('press');dirty=true
  }
}
onPress(document.querySelector('[data-key=Space]'),primary)
const allowed=(g,key)=>available(frame(g,false),key)
function send(key,down,at){
  if(!draw||review||game.ended)return false
  if(down){
    if(arenas.open||help.open)return false
    if(!pressed(key,clock.press(game,key,at,allowed)))return false
    haptic('press')
  }else if(arenas.open||help.open)game.release(key)
  else clock.release(game,key,at)
  dirty=true
}
function cancel(){
  controller.clear()
  if(review)review.play=false
  else if(game.phase==='run')reset()
  else if(!game.ended)game.clearKeys()
  previous=null
  dirty=true
  clock.reset()
}
// The phone shows a countdown without changing the desktop replay format.
function phoneFrame(g,copy=true){
  const snapshot=frame(g,copy)
  if(snapshot.flight)snapshot.duration=g.duration
  return snapshot
}
function watch(demo){
  if(!draw||!demo&&!game.ended)return
  controller.clear()
  const events=!demo?game.inputs:!bed.routine||bed.routine==='lesson'?lesson(meter,clips,game.settings):null
  const frames=replay({...game.settings,routine:bed.routine},meter,events,clips,phoneFrame)
  startReplay(frames,demo)
}
function startReplay(frames,demo,dip=false){
  review={frames,play:true,demo,i:0,speed:dip ? .25 : 1,dip}
  show('saveReplay',!demo)
  $('seek').max=frames.length-1
  previous=null
  dirty=true
  clock.reset()
}
function playback(){
  if(!review)return
  if(review.i===review.frames.length-1)review.i=0
  review.play=!review.play
  previous=null
  dirty=true
}
function leave(){
  if(!review)return
  review=null
  previous=null
  dirty=true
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
  dirty=true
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
      text('details',details(s))
    }
  }
  const running=s.run||s.ready
  text('leftFlip',s.reversed?'Front':'Back')
  text('rightFlip',s.reversed?'Back':'Front')
  const [cue,hint,value,tone='']=guide(s)
  const green=atGreen(s),feedback=s.ended?(done?(s.result.ok?'land':'miss'):''):green?'green':s.hand&&s.canRelease?'flip':''
  if(!review&&lastFeedback!==feedback&&feedback)haptic(feedback)
  lastFeedback=feedback
  const dip=review?.dip&&dipReading(s)
  text('cue',dip?dip.action:cue)
  text('hint',dip?'Game time · Drag the replay bar to scrub.':hint)
  text('value',dip?dip.time:s.flight&&!s.hand&&s.duration?Math.max(0,(s.duration-s.t)/game.timeScale).toFixed(1)+' s left':value)
  if(panel.dataset.tone!==tone)panel.dataset.tone=tone
  const mark=running?position(s.x):s.hand?100*s.charge:s.armed?100*Math.abs(s.armed):
    s.ended?100:s.flight?clamp(s.t/s.duration)*100:0
  const percent=dip&&dip.progress!=null?clamp(dip.progress)*100:mark
  $('distance').style.width=percent+'%'
  $('cursor').style.left=percent+'%'
  const kick=!dip&&s.kick
  show('zone',running||!!kick)
  if(running){
    $('zone').style.left=position(s.window.early)+'%'
    $('zone').style.width=position(s.window.late)-position(s.window.early)+'%'
  }else if(kick){
    $('zone').style.left=100*kick.start+'%'
    $('zone').style.width=100*(kick.end-kick.start)+'%'
  }
  const action=primaryAction(s)
  const lift=!s.ready&&!s.run&&s.keys.has('Space')&&s.leg!=='Dismount'
  text('action',action??(s.phase==='hurdle'?'Jump':lift?'Lift set':'Lift'))
  icon('actionIcon',s.ready?'run':s.run||s.phase==='hurdle'?'jump':'lift')
  text('leg',(review?(review.demo?'Demo':'Replay')+'  ·  ':'')+stages(s))
  text('metric',dip?dip.motion:s.run?s.vx.toFixed(1)+' m/s':s.ended?s.result.ok?'Zone '+s.result.zone:'Miss':
    s.phase==='bed'?'Contact':s.phase==='hurdle'?'Entry':Math.round(s.roll)+'°'+(s.twist?'   /   '+Math.round(s.twist*360)+'°':''))
  const elapsed=(s.total/game.timeScale).toFixed(2)
  text('method','Pass time   '+elapsed+' s')
  for(const button of buttons){
    const key=button.dataset.key,isMain=key==='Space'
    const held=!s.ended&&(isMain?lift:s.keys.has(key))
    select(button,held)
    attr(button,'aria-disabled',!!review||(isMain?!action:!held&&!available(s,key)))
    attr(button,'data-charged',held&&s.canRelease&&!!s.hand&&key.startsWith('Arrow')&&key!=='ArrowUp')
    if(key==='Space')attr(button,'data-go',green)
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
  dirty=true
})
$('seek').addEventListener('input',e=>{
  if(!review)return
  review.play=false
  review.i=Number(e.currentTarget.value)
  dirty=true
})
bind('view',switchCamera)
for(const id of ['restart','again'])bind(id,()=>reset())
bind('guide',()=>{help.showModal();clock.reset();previous=null})
for(const id of ['dismiss','understood'])bind(id,()=>help.close())
help.onclose=()=>{dirty=true;clock.reset();previous=null}
addEventListener('keydown',e=>{
  if(e.target.tagName==='SELECT')return
  if(e.ctrlKey||e.altKey||e.metaKey||arenas.open||help.open||bed.open||!draw)return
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
  if(controls.includes(e.code))controller.down(e.code,e.code,e.timeStamp)
})
addEventListener('keyup',e=>controller.up(e.code,e.timeStamp))
addEventListener('blur',cancel)
document.addEventListener('visibilitychange',cancel)
new ResizeObserver(()=>{dirty=true}).observe(canvas)
function loop(now){
  requestAnimationFrame(loop)
  if(arenas.open||help.open||bed.open||document.hidden)return
  let s
  if(review){
    if(!review.play&&!dirty)return
    const last=review.frames.length-1
    const dt=previous===null?0:clamp((now-previous)/1000,0,.5)
    if(review.play)review.i=replayIndex(review,dt,game.timeScale)
    if(review.i===last)review.play=false
    s=review.frames[Math.floor(review.i)]
  }else{
    if(!dirty&&(game.phase==='ready'||game.ended&&game.t>=Math.max(2.6,game.landing?.duration??0)))return
    clock.at(now)
    s=phoneFrame(game,false)
  }
  previous=now
  draw(picture(game,s,review),camera,review?.dip)
  display(s)
  dirty=false
}
reset()
arena(canvas,game.window,{embedded:true,arenas}).then(renderer=>{
  draw=renderer
  if(url.has('watch'))watch(true)
  else bed.start?.()
  requestAnimationFrame(loop)
}).catch(err=>{
  text('loading','This view needs WebGL 2. Open the review in Safari or Chrome.')
  console.error(err)
})
