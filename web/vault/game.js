import {arenaPicker} from '../arenas/picker.js'
import {bodyMeter,poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../input-clock.js'
import {label,lookup,restoreBindings} from '../keys.js'
import {pads} from '../dmt/pads.js'
import {gymSound} from '../dmt/sound.js'
import {clamp} from '../dmt/course.js'
import {arena} from './arena.js'
import {entries,entryFor,flightsFor} from './course.js'
import {Vault,controls} from './pass.js'
import {frame,preview,replay,fromBoard,advanceReplay,skill,stage,impact,instruction} from './replay.js'
import {action,band,position,guide,feedback,instructions} from './feedback.js'

const $=id=>document.getElementById(id)
const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value}
const show=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const buttons=[...document.querySelectorAll('.pads button')]
const fingers=pads(send,controls),keyboard=new Map()
const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
const sound=gymSound(impact)
const clock=inputClock(elapsed=>game.advance(Math.min(.5,elapsed)),()=>game)
const arenas=arenaPicker('vault',refresh,{onOpen:releaseKeys})
const query=new URLSearchParams(location.search)
let game,draw,review,example,camera=0,dirty=true,lastTime=null,earned=false
let waiting=false,practiceTick=0

// Use the player's Trampoline bindings, including the labels in the
// examples and the timing hints. Replay transport has its own shortcuts.
let map=restoreBindings()
try{map=restoreBindings(JSON.parse(localStorage.getItem('tramped.controls.v1')))}catch{/* Offline. */}
const keyName=key=>label(map[key])
for(const k of document.querySelectorAll('[data-bind]')){
  k.textContent=keyName(k.dataset.bind)
  k.classList.toggle('long',k.textContent.length>2)
}
$('camera').title='Change camera ('+keyName('KeyC')+')'
$('reset').title='Reset ('+keyName('KeyR')+')'
$('band').style.left=band[0]+'%'
$('band').style.width=band[1]-band[0]+'%'
for(const round of [false,true]){
  const group=document.createElement('optgroup')
  group.label=round?'Round-off onto board':'Forward onto board'
  for(const e of entries)if(!!e.round===round)group.append(new Option(e.name,e.id))
  $('entry').append(group)
}
$('entry').value=entryFor(query.get('entry')).id
function configure(id){
  const entry=entryFor($('entry').value)
  const choices=flightsFor(entry)
  $('flight').replaceChildren(...choices.map(f=>new Option(f.name,f.id)))
  const flight=choices.find(f=>f.id===id)??choices[0]
  $('flight').value=flight.id
  example={entry,flight}
  if($('library').open){
    const url=new URL(location.href)
    url.searchParams.set('entry',entry.id)
    url.searchParams.set('flight',flight.id)
    try{history.replaceState(history.state,'',url)}catch{/* Downloaded game. */}
  }
  const {route,recipe}=instructions(example)
  text('route',route)
  text('recipe',recipe)
  refresh()
}
function refresh(){
  dirty=true
  clock.reset()
  lastTime=null
}
function reset(practice=null){
  fingers.clear()
  keyboard.clear()
  review=null
  waiting=earned=!!practice
  game=practice??new Vault({athlete:arenas.athlete},meter,clips)
  practiceTick=game.tick
  refresh()
}
$('entry').onchange=()=>configure($('flight').value)
$('flight').onchange=()=>configure($('flight').value)
configure(query.get('flight')??'double-pike')
reset()

function enabled(s,key){
  if(s.done)return key==='Space'
  if(review||s.outcome)return false
  if(s.phase==='ready')return key==='Space'
  if(key==='Space')return s.approaching||s.canLift
  if(key==='ArrowLeft')return s.hand===1||s.canBack
  if(key==='ArrowRight')return s.hand===-1||s.canFront
  return true
}
function deck(s,go,mark){
  text('action',action(s))
  text('turn',s.phase==='ready'||s.done||s.canTurn?'Turn':'Twist')
  for(const button of buttons){
    const key=button.dataset.key
    // A demo tap can last less than one rendered frame. Flash it
    // briefly on the same button used in live practice.
    const flash=mark?.key===key&&mark.down&&s.tick-mark.tick<20
    const held=!s.outcome&&(s.keys.includes(key)||!!flash)
    button.classList.toggle('held',held)
    button.classList.toggle('go',key===go)
    button.setAttribute('aria-pressed',String(held))
    button.setAttribute('aria-disabled',String(!enabled(s,key)))
    if(button.dataset.flip){
      const charge=Number(button.dataset.flip)===s.hand&&!s.outcome?s.charge:0
      button.style.setProperty('--charge',charge*100+'%')
      button.classList.toggle('full-charge',charge>=1)
    }
  }
}
function display(s){
  const view=review?'replay':s.phase==='ready'?'ready':s.done?'result':'live'
  if(document.body.dataset.view!==view){
    document.body.dataset.view=view
    show('loader',false)
    show('start',view==='ready')
    show('live',view==='live')
    show('review',view==='replay')
    show('result',view==='result')
    $('examples').disabled=view==='live'||!!review
    $('showExamples').hidden=$('examples').disabled
    if(view==='result'){
      const {outcome,result}=game
      text('outcome',outcome.message)
      $('outcome').classList.toggle('win',outcome.ok)
      text('detail',skill(game))
      show('practice',practiceTick>0)
      const repeat=game.boardQuality!=null&&game.charge>0
      show('fromBoard',repeat)
      text('retry',repeat?'Full run':'Try again')
      const hint=feedback(game)
      text('feedback',hint)
      text('stats',result&&!hint?result.duration.toFixed(2)+' s in flight  ·  '+result.peak.toFixed(2)+' m peak':'')
    }
  }
  const power=!s.outcome&&s.phase!=='air'&&s.charge>0?' · '+Math.round(100*s.charge)+'%':''
  let highlight,mark
  if(review){
    text('source',review.source+power)
    mark=review.marks.findLast(e=>e.tick<=s.tick)
    let input=instruction(s,mark)
    if(s.done)highlight='Space'
    else if(review.demo){
      const [cue,next]=guide(s,keyName)
      const edge=review.marks.find(e=>e.tick>s.tick)
      if(next&&edge?.key===next){
        highlight=next
        input=cue
      }
    }
    text('instruction',s.done?s.outcome.message:input||stage[s.phase])
    $('instruction').classList.toggle('tap',!!input&&!s.done)
    const seconds=$('speed').value==='real'?s.total:review.times[s.tick]
    text('sample',seconds.toFixed(3)+' s  ·  '+(s.phase==='run'?s.vx.toFixed(1)+' m/s':s.airY.toFixed(2)+' m'))
    $('seek').value=s.tick
    text('play',review.playing?'Pause':s.done?'Again':'Play')
  }else if(view==='live'){
    const [cue,go]=waiting?['Tap Lift or hold a shape','Space']:guide(s,keyName)
    highlight=go
    text('mount',s.entry.name)
    text('power',power)
    text('cue',cue)
    $('cue').classList.toggle('now',!!go)
    show('gauge',s.approaching)
    if(s.approaching)$('marker').style.left=position(s.jumpError)+'%'
    if(!earned&&s.phase==='air'){
      earned=true
      arenas.earn()
    }
  }
  deck(s,highlight,mark)
}
function watch(demo){
  if(review||demo&&game.phase!=='ready'&&!game.done||!demo&&!game.done)return
  if(demo)$('library').close()
  const start=demo?0:practiceTick
  const source=demo?'Example':practiceTick?'Flight replay':'Replay'
  review={...replay(game,demo?example:null),index:start,start,playing:true,demo,source}
  $('seek').max=review.frames.length-1
  $('marks').replaceChildren(...review.marks.map(e=>{
    const tick=document.createElement('i')
    tick.style.left=100*e.tick/Math.max(1,review.frames.length-1)+'%'
    return tick
  }))
  text('skill',skill(review.game))
  refresh()
}
function seek(index){
  review.index=clamp(Math.round(index),0,review.frames.length-1)
  review.playing=false
  refresh()
}
function stepReplay(delta){seek(Math.floor(review.index)+delta)}
const watched=()=>review&&review.index>=review.frames.length-1
function play(){
  if(watched())review.index=review.start
  review.playing=!review.playing
  refresh()
}
function exit(){review=null;refresh()}
function lens(){
  camera=(camera+1)%3
  const name=['Follow','Side','High'][camera]
  $('camera').setAttribute('aria-label','Change camera, current view '+name)
  dirty=true
}
function help(){
  releaseKeys()
  $('guide').showModal()
}
function examples(){
  if(review||game.phase!=='ready'&&!game.done)return
  releaseKeys()
  $('library').showModal()
}
function audio(){
  try{$('sound').setAttribute('aria-pressed',sound.toggle())}
  catch{$('sound').disabled=true}
}
function retry(){
  reset()
  game.press('Space')
  game.release('Space')
}
function repeatFlight(){
  if(review)return
  const practice=fromBoard(game)
  if(practice)reset(practice)
}
const clicks={camera:lens,help,examples,sound:audio,reset,retry,watch:()=>watch(true),replay:()=>watch(false),
  fromBoard:repeatFlight,
  showExamples:()=>{$('guide').close();examples()},
  exit,play,prev:()=>stepReplay(-1),next:()=>stepReplay(1)}
for(const [id,fn] of Object.entries(clicks)){
  $(id).onclick=()=>{$(id).blur();fn()}
}
$('seek').oninput=e=>seek(Number(e.target.value))
$('speed').onchange=()=>{$('speed').blur();dirty=true}
$('guide').onclose=$('library').onclose=refresh
const paused=()=>!draw||document.hidden||arenas.open||$('guide').open||$('library').open
function send(key,down,time,amount=.5){
  if(paused()||!game)return false
  if(down&&key==='Space'&&(watched()||!review&&game.done))reset()
  if(review)return false
  if(waiting){
    if(!down||key==='ArrowLeft'||key==='ArrowRight')return false
    waiting=false
    clock.reset()
  }
  dirty=true
  if(!down)clock.release(game,key,time)
  else if(key==='ArrowUp'&&game.canStartTwist)clock.twist(game,time,amount)
  else{
    clock.at(time,true)
    return game.press(key,amount)
  }
  return game.keys.has(key)===down
}
// Keep an arrow charged while the other thumb slides between shapes.
// Pointer cancellation must not masquerade as an intentional release.
for(const button of buttons){
  const key=button.dataset.key
  button.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    fingers.down(e.pointerId,key,e.timeStamp)
  }
  button.onpointermove=e=>{
    if(!fingers.owns(e.pointerId))return
    const next=document.elementFromPoint(e.clientX,e.clientY)?.closest('.pads button')
    if(next)fingers.slide(e.pointerId,next.dataset.key,e.timeStamp)
  }
  button.onpointerup=e=>fingers.up(e.pointerId,e.timeStamp)
  button.onpointercancel=button.onlostpointercapture=e=>{
    if(fingers.owns(e.pointerId))releaseKeys()
  }
  button.onclick=e=>{
    if(e.detail)return
    const id='assist:'+key
    if(fingers.owns(id))fingers.up(id,e.timeStamp)
    else{
      fingers.down(id,key,e.timeStamp)
      if(key==='Space'||key==='ArrowUp')fingers.up(id,e.timeStamp)
    }
    button.blur()
  }
}
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||!draw||arenas.open||$('library').open)return
  const code=e.code
  if($('guide').open){
    if(!e.repeat&&(code==='KeyH'||code==='Slash'))$('guide').close()
    return
  }
  if(e.target.matches('select')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','Enter'].includes(code))return
  if(code==='Space'&&e.target.matches('button')&&e.target!==$('primary'))return
  const key=lookup(map,code)
  const shortcuts={KeyC:lens,KeyR:reset}
  const extra={KeyM:audio,KeyH:help,Slash:help,Escape:help,KeyV:examples,KeyP:review?exit:()=>watch(false),KeyB:repeatFlight}
  const playback=review&&{Escape:exit,Space:watched()?retry:play,ArrowLeft:()=>stepReplay(-1),ArrowRight:()=>stepReplay(1)}
  const command=playback?.[code]||(key?shortcuts[key]:extra[code])
  if(command){
    e.preventDefault()
    if(!e.repeat||review&&(code==='ArrowLeft'||code==='ArrowRight'))command()
  }else if((!review||watched())&&controls.includes(key)){
    e.preventDefault()
    if(!e.repeat&&send(key,true,e.timeStamp,e.shiftKey?.25:.5))keyboard.set(code,key)
  }
})
window.addEventListener('keyup',e=>{
  const key=keyboard.get(e.code)
  if(keyboard.delete(e.code))send(key,false,e.timeStamp)
})
function releaseKeys(){
  fingers.clear()
  keyboard.clear()
  game.clearKeys()
  refresh()
}
window.addEventListener('blur',releaseKeys)
document.addEventListener('visibilitychange',releaseKeys)
window.addEventListener('resize',()=>{dirty=true})
function render(time){
  if(!paused()&&(dirty||(review?review.playing:!waiting&&!game.done&&game.phase!=='ready'))){
    let s
    if(review){
      if(review.playing&&lastTime!=null){
        const last=review.frames.length-1
        review.index=advanceReplay(review,Math.min(time-lastTime,500)/1000,$('speed').value)
        if(review.index===last)review.playing=false
      }
      lastTime=time
      s=review.frames[Math.floor(review.index)]
    }else{
      if(!waiting)clock.at(time)
      s=game.phase==='ready'?preview(game):frame(game)
    }
    sound.update(s,!review||review.playing)
    display(s)
    draw(s,camera)
    dirty=false
  }
  requestAnimationFrame(render)
}
arena(document.querySelector('canvas'),arenas,game.tableHeight).then(renderFrame=>{
  draw=renderFrame
  requestAnimationFrame(render)
}).catch(error=>{
  text('loader','Could not load the gym. Enable WebGL and reload to try again.')
  console.error(error)
})
