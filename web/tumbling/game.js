import {arenaPicker} from '../arenas/picker.js'
import {arena} from './arena.js'
import {Pass,controls,windowX} from './pass.js'
import {bodyMeter} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {clamp} from '../dmt/course.js'
import {seconds,pace,start} from './motion.js'
import {labels,snaps,onTime} from './connection.js'
import {frame,example,compareApproach} from './replay.js'
import {audio} from './sound.js'

const $=id=>document.getElementById(id)
const set=(node,value)=>{if(node.textContent!==value)node.textContent=value}
const text=(id,value)=>set($(id),value)
const visible=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const pressed=(id,on)=>$(id).setAttribute('aria-pressed',String(on))
const meter=bodyMeter(),sound=audio()
const keys=[...document.querySelectorAll('#keys button')]
const slots=Array.from({length:8},(_,i)=>{
  const li=document.createElement('li')
  li.dataset.num=String(i+1)
  $('slots').append(li)
  return li
})
const cameraNames=['Follow','Side','High']
const shortcuts=['KeyA','KeyH','KeyC','KeyR','KeyM','KeyP','KeyV','KeyT','Escape','Slash']
const held=new Map()
let game=new Pass('hold',meter),review=null,record=[],camera=0,render
let dirty=true,previous=null
const capture=s=>record[s.tick]=frame(s)
const arenas=arenaPicker('tumbling',()=>{clock.reset();previous=null;dirty=true})
const clock=inputClock(elapsed=>game.advance(Math.min(.5,elapsed),capture))
const percent=v=>100*clamp(v)+'%'
const nameOf=s=>s.phase==='run'?'Run-up':s.phase==='hurdle'?'Hurdle':
  s.phase==='landed'?'Landing':s.phase==='miss'?'Stopped':
  s.phase==='salto'&&s.shape==='twist'?'Twist':s.phase==='salto'&&s.shape==='puck'?'Puck':labels[s.type]
const short={roundoff:'RO',flic:'FL',whip:'W',straight:'L',pike:'P',tuck:'T'}
function sequence(s){
  text('current',nameOf(s))
  const handSkill=s.type==='roundoff'||s.type==='flic'
  const phase=s.support==='hands'?'Hand support':s.phase==='punch'?'Rebound':
    s.phase==='link'&&handSkill&&s.t>.635*s.duration?'Snapdown':
    s.phase==='salto'&&s.count<8&&s.next?'Transition':''
  const reading=review&&phase?phase:Math.max(0,s.vx).toFixed(1)+' m/s'
  text('counter',s.count+' / 8  ·  '+reading)
  for(let i=0;i<8;i++){
    const node=slots[i],past=s.history[i],current=i+1===s.count,queued=i===Math.max(1,s.count)
    const type=past?.type??(current?s.type:queued?s.next:null)
    const label=past?.name??labels[type]??String(i+1)
    set(node,label)
    const state=past?'done':current?'active':type?'next':'empty'
    if(node.dataset.state!==state)node.dataset.state=state
    const drive=onTime(past?.snap)?'yes':'no'
    if(node.dataset.drive!==drive)node.dataset.drive=drive
    const symbol=short[type]??String(i+1)
    if(node.dataset.short!==symbol)node.dataset.short=symbol
  }
}
function gauge(advice,reading,value,left,right,hit){
  text('advice',advice)
  text('reading',reading)
  $('needle').style.left=percent(value)
  $('zone').style.left=percent(left)
  $('zone').style.width=percent(right-left)
  visible('hit',hit!=null)
  if(hit!=null)$('hit').style.left=percent(hit)
  $('panel').dataset.hot=value>=left&&value<=right?'yes':'no'
}
function coach(s){
  const run=s.phase==='run'
  const tap=s.mode==='tap'
  const snap=s.type==='roundoff'||s.type==='flic'
  text('spaceLabel',run?'Run':snap?'Snap':'Drive')
  keys[2].hidden=tap&&!run
  for(const k of keys)k.classList.toggle('on',s.keys.includes(k.dataset.key))
  const choice=s.next?'Next · '+labels[s.next]:'Choose next'
  if(run){
    const fraction=x=>(x-start)/(-start)
    const cue=s.x<windowX.early?'Release Space in the green':'Release now'
    return gauge(cue,(-s.x).toFixed(1)+' m to track',fraction(s.x),fraction(windowX.early),fraction(windowX.late))
  }
  if(s.phase==='hurdle'){
    return gauge(tap?'Tap ← or → before landing':'Hold ← for flic or → for whip',choice,0,.70,.97)
  }
  if(s.cue){
    const ideal=s.t+s.cue.delay
    const cue=s.cue.delay<=.113?'Release to open':'Hold for '+s.cue.turns+'× '+labels[s.cue.shape].toLowerCase()
    return gauge(cue,'Open in green',s.t/s.duration,clamp((ideal-.022)/s.duration),clamp((ideal+.019)/s.duration))
  }
  if(s.count===8){
    const air=s.t/s.duration
    return gauge(s.halves?'Finish the twist':air<.53?'↑ to twist':'Prepare to land',
      Math.round(-s.angle*180/Math.PI)+'°  ·  '+s.halves/2+' twist',air,.81,1)
  }
  const duration=s.phase==='punch'?s.history.at(-1).duration:s.duration
  const scale=time=>1-time/duration
  const a=snaps.ideal+snaps.radius*.5,b=snaps.ideal-snaps.radius*.5
  let cue
  if(s.count===7)cue='Finish · Arrow for layout or hold S / D'
  else if(!s.next)cue=tap?'Tap your next skill in green':'Hold ← or → to connect'
  else if(s.phase==='salto'&&s.remaining>.25)cue='↑ for a half twist · Two taps for a full'
  else cue=tap?'Tap once per connection':'Tap Space in green for extra drive'
  if(s.press!=null)cue=(onTime(s.quality)?'Strong':s.press>snaps.ideal?'Early':'Late')+(snap?' snap':' drive')
  else if(s.phase==='punch')cue='Rebound'
  gauge(cue,choice,scale(s.remaining),scale(a),scale(b),s.press==null?null:scale(s.press))
}
function result(s){
  const n=s.history.length
  const strong=s.history.filter(h=>onTime(h.snap)).length
  text('label',n+' / 8 skills  ·  '+(s.mode==='hold'?'Hold':'Tap'))
  text('verdict',s.outcome.message)
  $('result').dataset.ok=s.outcome.ok?'yes':'no'
  const mat=s.history.at(-1)?.plant
  text('details',s.outcome.hint||(mat.toFixed(1)+' m  ·  '+strong+' of 7 on time'))
  visible('review',!review)
  visible('again',!review)
  visible('compare',!review&&!!game.releaseTick)
  text('compareLabel',s.mode==='hold'?'Try Tap with this run-up':'Try Hold with this run-up')
}
function display(s){
  const ready=s.phase==='ready',finished=!!s.outcome&&(s.done||s.t>(s.outcome.ok?.48:.32))
  document.body.dataset.view=review?'replay':ready?'ready':finished?'result':'live'
  visible('load',false)
  visible('intro',ready&&!review)
  visible('live',!ready&&(!finished||!!s.count))
  visible('progress',!ready)
  visible('panel',!finished&&!s.outcome)
  visible('reset',!ready&&!finished&&!review)
  visible('result',finished)
  visible('transport',!!review)
  if(!ready)sequence(s)
  if(!ready&&!s.outcome)coach(s)
  if(finished)result(s)
  if(review){
    $('timeline').value=Math.floor(review.i)
    text('time',(s.total/pace).toFixed(2)+' s')
    text('play',review.play?'Pause':'Play')
    text('speed',review.speed+'×')
  }
}
function compare(){
  if(review)return
  const start=compareApproach(game)
  if(start)reset(start.game.mode,start)
}
function reset(mode=game.mode,start=null){
  game=start?.game??new Pass(mode,meter)
  review=null
  previous=null
  held.clear()
  record=start?.frames??[]
  dirty=true
  clock.reset()
  text('direction',mode==='hold'?'Hold':'Tap')
  text('modeHint',mode==='hold'?'Hold an arrow to repeat a skill.':'Tap once for each new skill.')
  pressed('hold',mode==='hold')
  pressed('tap',mode==='tap')
}
function changeView(){
  camera=(camera+1)%cameraNames.length
  text('view',cameraNames[camera])
  dirty=true
}
function startReplay(demo){
  if(!demo&&!game.outcome)return
  if(!demo&&!game.done){
    // A quick replay click during the recovery still includes the
    // complete landing. No inputs are accepted once a result exists.
    while(!game.done){game.step();capture(game)}
  }
  const frames=demo?example(game.mode,meter).frames:record
  if(!frames.length)return
  $('timeline').max=frames.length-1
  review={frames,i:0,play:true,speed:1,demo}
  dirty=true
  previous=null
}
function seek(value){
  review.play=false
  review.i=clamp(value,0,review.frames.length-1)
  dirty=true
}
function toggle(){
  if(review.i===review.frames.length-1)review.i=0
  review.play=!review.play
  dirty=true
}
function exitReplay(){
  review=null
  clock.reset()
  previous=null
  dirty=true
}
function guide(){
  if($('guide').open)$('guide').close()
  else $('guide').showModal()
  dirty=true
  clock.reset()
  previous=null
}
const toggleAudio=()=>pressed('sound',sound.toggle())
$('hold').onclick=()=>reset('hold')
$('tap').onclick=()=>reset('tap')
$('camera').onclick=changeView
$('sound').onclick=toggleAudio
$('help').onclick=$('close').onclick=guide
$('guide').onclose=()=>{clock.reset();previous=null;dirty=true}
$('reset').onclick=$('again').onclick=()=>reset()
$('watch').onclick=()=>startReplay(true)
$('review').onclick=()=>startReplay(false)
$('compare').onclick=compare
$('exit').onclick=exitReplay
$('play').onclick=toggle
$('timeline').oninput=e=>seek(Number(e.target.value))
$('speed').onclick=()=>{
  review.speed=review.speed===1?.5:review.speed===.5?.25:1
  dirty=true
}
function apply(key,down,time){
  if(!render||review)return
  if(game.outcome&&key==='Space'&&down)reset()
  if(!arenas.open&&!$('guide').open)clock.at(time,true)
  game.input(key,down)
  capture(game)
  dirty=true
}
for(const el of document.querySelectorAll('[data-key]')){
  el.addEventListener('pointerdown',e=>{
    if(e.button||review||!render)return
    e.preventDefault()
    const k=el.dataset.key
    document.documentElement.setPointerCapture(e.pointerId)
    apply(k,true,e.timeStamp)
    held.set(e.pointerId,k)
  })
}
function releasePointer(e){
  const key=held.get(e.pointerId)
  if(!key)return
  held.delete(e.pointerId)
  if(!Array.from(held.values()).includes(key))apply(key,false,e.timeStamp)
}
addEventListener('pointerup',releasePointer)
addEventListener('pointercancel',releasePointer)
addEventListener('lostpointercapture',releasePointer)
addEventListener('keydown',e=>{
  if(arenas.open||e.code==='Space'&&e.target.closest?.('.arena-controls'))return
  const k=e.code
  if(!render||e.metaKey||e.ctrlKey||e.altKey||(!controls.includes(k)&&!shortcuts.includes(k)))return
  if($('guide').open){
    if(!e.repeat&&(k==='KeyH'||k==='Slash'))guide()
    return
  }
  e.preventDefault()
  if(e.repeat)return
  if(k==='KeyR')return reset()
  if(k==='KeyH'||k==='Slash')return guide()
  if(k==='KeyA')return toggleAudio()
  if(k==='KeyC')return changeView()
  if(k==='KeyM')return reset(game.mode==='hold'?'tap':'hold')
  if(review){
    if(k==='Space')toggle()
    if(k==='ArrowLeft'||k==='ArrowRight')seek(Math.round(review.i)+(k==='ArrowLeft'?-1:1))
    if(k==='Escape'||k==='KeyP')exitReplay()
    return
  }
  if(k==='KeyV'&&(game.phase==='ready'||game.outcome))return startReplay(true)
  if(k==='KeyP'&&game.outcome)return startReplay(false)
  if(k==='KeyT')return compare()
  if(k==='Escape')return reset()
  if(controls.includes(k))apply(k,true,e.timeStamp)
})
addEventListener('keyup',e=>{
  if(controls.includes(e.code))apply(e.code,false,e.timeStamp)
})
addEventListener('blur',()=>{
  if(review)review.play=false
  else if(game.phase==='run')reset()
  else for(const key of game.keys)game.input(key,false)
  held.clear()
  clock.reset()
  previous=null
  dirty=true
})
document.addEventListener('visibilitychange',()=>{previous=null;clock.reset();dirty=true})
addEventListener('resize',()=>{dirty=true})
function loop(now){
  requestAnimationFrame(loop)
  if(arenas.open||$('guide').open||document.hidden)return
  const dt=previous==null?0:clamp((now-previous)/1000,0,.5)
  previous=now
  let s
  if(review){
    if(!review.play&&!dirty)return
    const end=review.frames.length-1,old=Math.floor(review.i)
    if(review.play)review.i=Math.min(end,review.i+dt*pace*review.speed/seconds)
    if(review.i===end)review.play=false
    if(old===Math.floor(review.i)&&review.play&&!dirty)return
    s=review.frames[Math.floor(review.i)]
  }else{
    if(!dirty&&(game.phase==='ready'||game.done))return
    clock.at(now)
    s=record[game.tick]??frame(game)
  }
  sound.update(s,!review||review.play)
  render(s,camera)
  display(s)
  dirty=false
}
arena(document.querySelector('canvas'),arenas).then(draw=>{
  render=draw
  requestAnimationFrame(loop)
}).catch(error=>{
  text('load','Could not start 3D. Reload with WebGL 2 enabled.')
  console.error(error)
})
