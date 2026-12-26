import {rankedGame} from '../../web/ranked/game.js'
import {arenaPicker} from '../../web/arenas/picker.js'
import {activate,onPress,primaryAction} from '../../web/dmt/action.js'
import {arena} from '../../web/dmt/arena.js'
import {Pass} from '../../web/dmt/pass.js'
import {frame,replay,stepFrame} from '../../web/dmt/replay.js'
import {clamp} from '../../web/dmt/course.js'
import {bodyMeter,poses} from '../../web/flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../../web/input-clock.js'
import {pads,controls} from './pads.mjs'
import {lesson} from './coach.mjs'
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
let game=new Pass({},meter,clips),camera=0,draw=null,review=null
const controller=pads(send)
let dirty=true,previous=null,lastFeedback='',cameraTimer
const practiceClock=inputClock(dt=>game.advance(Math.min(.5,dt)),()=>game)
let clock=practiceClock,ranked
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
const views=['Follow','Side','High']
function reset(){
  controller.clear()
  review=null
  clock.reset()
  lastFeedback=''
  previous=null
  game=new Pass({},meter,clips)
  dirty=true
}
function primary(at){
  if(!draw||review||arenas.open||help.open||game.ended)return
  if(activate(game,clock,at)){
    if(game.phase==='hurdle')arenas.earn()
    haptic('press');dirty=true
  }
}
onPress(document.querySelector('[data-key=Space]'),primary)
function send(key,down,at){
  if(!draw||review||game.ended)return false
  if(down){
    if(arenas.open||help.open||!available(frame(game,false),key))return false
    if(key==='ArrowUp')clock.twist(game,at)
    else{
      clock.at(at,true)
      clock.press(game,key)
    }
    if(!game.keys.has(key))return false
    haptic('press')
  }else if(arenas.open||help.open)game.release(key)
  else clock.release(game,key,at)
  dirty=true
}
function cancel(){
  if(ranked?.active||ranked?.open)return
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
  const events=demo?lesson(meter,clips):game.inputs
  const frames=replay({},meter,events,clips,phoneFrame)
  review={frames,play:true,demo,i:0,speed:1}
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
  const [cue,hint,value,tone='']=guide(s)
  const green=atGreen(s),feedback=s.ended?(done?(s.result.ok?'land':'miss'):''):green?'green':s.hand&&s.canRelease?'flip':''
  if(!review&&lastFeedback!==feedback&&feedback)haptic(feedback)
  lastFeedback=feedback
  text('cue',cue)
  text('hint',s.ready&&ranked?.active?'Do a skill on both the mount and dismount.':hint)
  text('value',s.flight&&!s.hand&&s.duration?Math.max(0,(s.duration-s.t)/game.timeScale).toFixed(1)+' s left':value)
  if(panel.dataset.tone!==tone)panel.dataset.tone=tone
  const mark=running?position(s.x):s.hand?100*s.charge:s.armed?100*Math.abs(s.armed):
    s.ended?100:s.flight?clamp(s.t/s.duration)*100:0
  $('distance').style.width=mark+'%'
  $('cursor').style.left=mark+'%'
  show('zone',running)
  if(running){
    $('zone').style.left=position(s.window.early)+'%'
    $('zone').style.width=position(s.window.late)-position(s.window.early)+'%'
  }
  const action=primaryAction(s)
  const lift=!s.ready&&!s.run&&s.keys.has('Space')&&s.leg!=='Dismount'
  text('action',action??(s.phase==='hurdle'?'Jump':lift?'Lift set':'Lift'))
  icon('actionIcon',s.ready?'run':s.run||s.phase==='hurdle'?'jump':'lift')
  text('leg',(review?(review.demo?'Demo':'Replay')+'  ·  ':'')+stages(s))
  text('metric',s.run?s.vx.toFixed(1)+' m/s':s.ended?s.result.ok?'Zone '+s.result.zone:'Miss':
    s.phase==='bed'?'Contact':s.phase==='hurdle'?'Entry':Math.round(s.roll)+'°'+(s.twist?'   /   '+Math.round(s.twist*360)+'°':''))
  text('method','Pass time   '+(s.total/game.timeScale).toFixed(2)+' s')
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
    attr($('seek'),'aria-valuetext',(s.total/game.timeScale).toFixed(2)+' seconds')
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
    if(e.button!==0||!draw||review||b.getAttribute('aria-disabled')==='true')return
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    controller.down(e.pointerId,b.dataset.key,e.timeStamp)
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
  if(e.ctrlKey||e.altKey||e.metaKey||arenas.open||help.open||!draw)return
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
  if(arenas.open||help.open||document.hidden)return
  let s
  if(review){
    if(!review.play&&!dirty)return
    const last=review.frames.length-1
    const dt=previous===null?0:clamp((now-previous)/1000,0,.5)
    if(review.play)review.i=Math.min(last,review.i+dt*game.timeScale*review.speed/stepFrame)
    if(review.i===last)review.play=false
    s=review.frames[Math.floor(review.i)]
  }else{
    if(!dirty&&(game.phase==='ready'||game.ended&&game.t>=Math.max(2.6,game.landing?.duration??0)))return
    clock.at(now)
    s=phoneFrame(game,false)
  }
  previous=now
  draw(s,camera)
  display(s)
  dirty=false
}
reset()
arena(canvas,game.window,{embedded:true,arenas}).then(renderer=>{
  draw=renderer
  if(url.has('watch'))watch(true)
  if(hosted)ranked=rankedGame('dmt',{
    start(next){ reset();clock=next;return game },
    leave(){ clock=practiceClock;reset() }
  })
  requestAnimationFrame(loop)
}).catch(err=>{
  text('loading','This view needs WebGL 2. Open the review in Safari or Chrome.')
  console.error(err)
})
