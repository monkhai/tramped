import {arenaPicker} from '../arenas/picker.js'
import {bodyMeter,poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../input-clock.js'
import {onPress} from '../dmt/action.js'
import {pads} from '../dmt/pads.js'
import {gymSound} from '../dmt/sound.js'
import {clamp} from '../dmt/course.js'
import {arena} from './arena.js'
import {entries,entryFor,flightsFor,nextTurn} from './course.js'
import {Vault,controls} from './pass.js'
import {frame,preview,replay,skill,stage,impact,twistText,instruction} from './replay.js'

const $=id=>document.getElementById(id)
const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value}
const show=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const main=document.querySelector('main'),label=$('action').querySelector('span')
const shapes=[...document.querySelectorAll('#shapes button')]
const fingers=pads(send),keyboard=new Set()
const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
const sound=gymSound(impact)
const clock=inputClock(elapsed=>game.advance(Math.min(.5,elapsed)))
const arenas=arenaPicker('vault',refresh,{onOpen:releaseKeys})
const query=new URLSearchParams(location.search)
let game,draw,review,example,owner=null,camera=0,dirty=true,lastTime=null,earned=false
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
  const board=entry.round?'Round-off':'Forward'
  const turns=entries.filter(e=>e.round===entry.round).indexOf(entry)
  text('route',[board,turns?'Turn × '+turns:'',flight.name].filter(Boolean).join(' → '))
  const power=flight.charge==null?'Hold Hurdle in the first green band. Release it in the second.':
    flight.charge===0?'Tap Hurdle, then tap again at the block without charging.':
    'Tap Hurdle, then charge to '+Math.round(flight.charge*100)+'% at the block.'
  const shape=flight.fold?' With your other hand, hold '+flight.fold+' before the block. Release it in the last band.':' Stay straight.'
  text('recipe',power+shape+(entry.kas?' Tap twice for the full twist.':''))
  refresh()
}
function refresh(){
  dirty=true
  clock.reset()
  lastTime=null
}
function reset(){
  fingers.clear()
  keyboard.clear()
  owner=null
  review=null
  earned=false
  game=new Vault({athlete:arenas.athlete},meter,clips)
  refresh()
}
$('entry').onchange=()=>configure($('flight').value)
$('flight').onchange=()=>configure($('flight').value)
configure(query.get('flight')??'double-pike')
reset()

// Expand the final part of each approach. Use the same mapping for
// both edges of the target and the moving marker.
function gauge(error,early,late,scale){
  const position=t=>100*clamp(.74+Math.sign(t)*.208*Math.log1p(Math.abs(t)/scale))
  const left=position(early)
  $('band').style.left=left+'%'
  $('band').style.width=position(late)-left+'%'
  $('marker').style.left=position(error)+'%'
  return error>=early&&error<=late
}
function live(s){
  const air=s.phase==='air',approach=s.approaching,space=s.keys.includes('Space')
  const charging=s.timing?.action==='Block'
  let go=false,cue=stage[s.phase],action='',metric=s.airY.toFixed(2)+' m'
  if(s.timing){
    go=gauge(s.timing.error,-.069,.069,.092)
    if(approach){
      metric=s.vx.toFixed(1)+' m/s'
      action='Hurdle'
      cue=go?'Hold now':s.timing.error>0?'Late hurdle':'Hold Hurdle in green'
    }else{
      metric=Math.round(100*s.charge)+'%'
      action=!space?'Charge':go?'Release':'Block'
      cue=s.timing.error>.069?'Late block':!space?'Hold for power':go?'Release now':'Release Block in green'
    }
  }else if(air){
    action='½ twist'
    const flips=Math.max(0,-s.angle/(2*Math.PI)-1-Number(!!s.entry.round))
    metric=flips.toFixed(1)+' flips'
    if(s.opening!=null){
      go=gauge(-s.opening,-.015,.015,.032)
      cue='Release '+s.held+(go||s.opening<0?' now':' in green')
    }else{
      cue=s.notice||(s.goal?twistText(s.goal):s.held==='straight'?'Layout':'Hold a shape or twist')
    }
  }else if(s.outcome){
    metric=s.outcome.message
  }else if(s.block!=null){
    cue=s.block<.12?'Missed block':'Block'
    metric=Math.round(100*s.charge)+'%'
  }
  $('metric').classList.toggle('power',charging||!air&&!s.outcome&&s.block!=null)
  show('gauge',!!s.timing||s.opening!=null)
  show('approach',approach)
  show('shapes',!approach)
  if(approach){
    $('round').disabled=!s.canRound
    $('round').setAttribute('aria-pressed',!!s.entry.round)
    $('forward').setAttribute('aria-pressed',!s.entry.round)
    $('turn').setAttribute('aria-pressed',!!s.entry.on)
    $('turn').title='Next mount · '+nextTurn(s.entry).name
  }else{
    for(const button of shapes){
      const held=s.keys.includes(button.dataset.key)
      button.setAttribute('aria-pressed',held)
      button.classList.toggle('go',go&&air&&button.dataset.key===(s.held==='pike'?'KeyD':'KeyS'))
      button.disabled=!!s.outcome
    }
  }
  $('action').disabled=!action
  $('action').classList.toggle('charging',charging&&space)
  $('action').style.setProperty('--power',100*s.charge+'%')
  $('action').classList.toggle('go',go&&!air)
  $('cue').classList.toggle('now',go)
  const caption=action||stage[s.phase]
  if(label.textContent!==caption)label.textContent=caption
  text('mount',s.entry.name)
  text('cue',cue)
  text('metric',metric)
}
function display(s){
  const view=review?'replay':s.phase==='ready'?'ready':s.done?'result':'live'
  if(document.body.dataset.view!==view){
    document.body.dataset.view=view
    show('setup',view==='ready')
    show('live',view==='live')
    show('review',view==='replay')
    show('action',!review)
    show('result',view==='result')
    show('reset',view==='live')
    $('action').disabled=false
    $('action').classList.remove('go','charging')
    label.textContent=view==='ready'?'Run':'Retry'
    if(view==='result'){
      const {outcome,result}=game
      text('outcome',outcome.message)
      $('outcome').classList.toggle('win',outcome.ok)
      text('detail',outcome.hint||skill(game))
      text('stats',result?Math.round(game.charge*100)+'% power  ·  '+result.duration.toFixed(2)+' s in flight  ·  '+result.peak.toFixed(2)+' m peak':'')
    }
  }
  if(review){
    const mark=review.marks.findLast(e=>e.tick<=s.tick)
    const input=instruction(s,mark)
    text('stage',s.done?s.outcome.message:input||stage[s.phase])
    $('stage').classList.toggle('tap',!!input&&!s.done)
    text('sample',s.total.toFixed(3)+' s  ·  '+(s.phase==='run'?s.vx.toFixed(1)+' m/s':s.airY.toFixed(2)+' m'))
    $('seek').value=s.tick
    text('play',review.playing?'Pause':s.done?'Again':'Play')
  }else if(view==='live'){
    live(s)
    if(!earned&&s.phase==='air'){
      earned=true
      arenas.earn()
    }
  }
}
function watch(demo){
  if(review||!demo&&!game.done||demo&&game.phase!=='ready')return
  if(demo)$('library').close()
  review={...replay(game,demo?example:null),index:0,playing:true}
  $('seek').max=review.frames.length-1
  $('marks').replaceChildren(...review.marks.map(e=>{
    const tick=document.createElement('i')
    tick.style.left=100*e.tick/Math.max(1,review.frames.length-1)+'%'
    return tick
  }))
  text('skill',skill(review.game))
  text('source',demo?'Example':'Replay')
  text('exit',demo?'Practice':'Results')
  refresh()
}
function seek(index){
  review.index=clamp(Math.round(index),0,review.frames.length-1)
  review.playing=false
  refresh()
}
function play(){
  if(review.index>=review.frames.length-1)review.index=0
  review.playing=!review.playing
  refresh()
}
function exit(){review=null;refresh()}
function lens(){
  camera=(camera+1)%3
  const name=['Follow','Side','High'][camera]
  text('view',name)
  $('camera').setAttribute('aria-label','Change camera, current view '+name)
  dirty=true
}
function help(){
  releaseKeys()
  $('guide').showModal()
}
function examples(){
  if(review||game.phase!=='ready')return
  releaseKeys()
  $('library').showModal()
}
function audio(){$('sound').setAttribute('aria-pressed',sound.toggle())}
const clicks={camera:lens,help,examples,sound:audio,reset,change:reset,watch:()=>watch(true),replay:()=>watch(false),
  exit,play,prev:()=>seek(review.index-1),next:()=>seek(review.index+1)}
for(const [id,fn] of Object.entries(clicks)){
  $(id).onclick=()=>{$(id).blur();fn()}
}
$('seek').oninput=e=>seek(Number(e.target.value))
$('guide').onclose=$('library').onclose=refresh
const paused=()=>!draw||document.hidden||arenas.open||$('guide').open||$('library').open
function send(key,down,time,cancel=false){
  if(review||paused()||!game)return false
  if(down&&game.done&&key==='Space')reset()
  clock.at(time,true)
  dirty=true
  return game.input(key,down,cancel)
}
for(const button of document.querySelectorAll('#approach button')){
  onPress(button,time=>{
    const key=button.dataset.key
    if(send(key,true,time))send(key,false,time)
  })
}
// Preserve the charging finger when the other thumb slides from tuck
// into pike. A lost pointer must never commit a block.
for(const button of shapes){
  const key=button.dataset.key
  button.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    fingers.down(e.pointerId,key,e.timeStamp)
  }
  button.onpointermove=e=>{
    if(!fingers.owns(e.pointerId))return
    const next=document.elementFromPoint(e.clientX,e.clientY)?.closest('#shapes button')
    if(next)fingers.slide(e.pointerId,next.dataset.key,e.timeStamp)
  }
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>fingers.up(e.pointerId,e.timeStamp)
  button.onclick=e=>{
    if(e.detail)return
    const id='assist:'+key
    if(fingers.owns(id))fingers.up(id,e.timeStamp)
    else fingers.down(id,key,e.timeStamp)
  }
}
const primary=$('action')
primary.onpointerdown=e=>{
  if(owner!==null||e.button!==0)return
  e.preventDefault()
  if(!send('Space',true,e.timeStamp))return
  owner=e.pointerId
  primary.setPointerCapture(owner)
}
primary.onpointerup=primary.onpointercancel=primary.onlostpointercapture=e=>{
  if(owner!==e.pointerId)return
  owner=null
  send('Space',false,e.timeStamp,e.type!=='pointerup')
}
primary.onclick=e=>{
  if(e.detail)return
  if(game.keys.has('Space'))send('Space',false,e.timeStamp)
  else if(send('Space',true,e.timeStamp)&&game.timing?.action!=='Block')send('Space',false,e.timeStamp)
  primary.blur()
}
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||!draw||arenas.open||$('library').open)return
  const k=e.code
  if($('guide').open){
    if(k==='KeyH')$('guide').close()
    return
  }
  if(e.target.matches('select')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','Enter'].includes(k))return
  if(k==='Space'&&e.target.matches('button')&&e.target!==primary)return
  const shortcut={KeyA:audio,KeyC:lens,KeyH:help,KeyR:reset,KeyV:examples,KeyP:()=>watch(false)}
  if(review)Object.assign(shortcut,{Escape:exit,Space:play,
    ArrowLeft:()=>seek(review.index-1),ArrowRight:()=>seek(review.index+1)})
  if(shortcut[k]){
    e.preventDefault()
    if(!e.repeat||k==='ArrowLeft'||k==='ArrowRight')shortcut[k]()
  }else if(!review&&controls.includes(k)){
    e.preventDefault()
    if(!e.repeat&&send(k,true,e.timeStamp))keyboard.add(k)
  }
})
window.addEventListener('keyup',e=>{
  if(keyboard.delete(e.code))send(e.code,false,e.timeStamp)
})
function releaseKeys(){
  owner=null
  fingers.clear()
  keyboard.clear()
  for(const k of game.keys)game.input(k,false,true)
  refresh()
}
window.addEventListener('blur',releaseKeys)
document.addEventListener('visibilitychange',releaseKeys)
window.addEventListener('resize',()=>{dirty=true})
function render(time){
  if(!paused()&&(dirty||(review?review.playing:!game.done&&game.phase!=='ready'))){
    let s
    if(review){
      if(review.playing&&lastTime!=null){
        const last=review.frames.length-1
        review.index=Math.min(last,review.index+Math.min(time-lastTime,500)*Number($('speed').value)/1000/game.stepSize)
        if(review.index===last)review.playing=false
      }
      lastTime=time
      s=review.frames[Math.floor(review.index)]
    }else{
      clock.at(time)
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
  show('load',false)
  main.hidden=false
  requestAnimationFrame(render)
}).catch(error=>{
  text('load','Could not load the gym. Enable WebGL and reload to try again.')
  console.error(error)
})
