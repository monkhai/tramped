import {arenaPicker} from '../arenas/picker.js'
import {bodyMeter,poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../input-clock.js'
import {onPress} from '../dmt/action.js'
import {gymSound} from '../dmt/sound.js'
import {clamp} from '../dmt/course.js'
import {arena} from './arena.js'
import {entries,entryFor,flightsFor,turnOn,backward} from './course.js'
import {Vault,controls} from './pass.js'
import {frame,preview,replay,skill,stage,impact,twistText} from './replay.js'

const $=id=>document.getElementById(id)
const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value}
const show=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const main=document.querySelector('main'),label=$('action').querySelector('span')
const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
const sound=gymSound(impact)
const clock=inputClock(elapsed=>game.advance(Math.min(.5,elapsed)))
const arenas=arenaPicker('vault',refresh,{onOpen:releaseKeys})
const query=new URLSearchParams(location.search)
let game,draw,review,camera=0,dirty=true,lastTime=null,earned=false
for(const round of [false,true]){
  const group=document.createElement('optgroup')
  group.label=round?'Round-off onto board':'Forward onto board'
  for(const e of entries)if(!!e.round===round)group.append(new Option(e.name,e.id))
  $('entry').append(group)
}
$('entry').value=entryFor(query.get('entry')).id
function configure(flight){
  const e=entryFor($('entry').value)
  const choices=flightsFor(e)
  $('flight').replaceChildren(...choices.map(f=>new Option(f.name,f.id)))
  if(choices.some(f=>f.id===flight))$('flight').value=flight
  reset()
}
function refresh(){
  dirty=true
  clock.reset()
  lastTime=null
}
function reset(){
  review=null
  earned=false
  const entry=$('entry').value,flight=$('flight').value
  game=new Vault({entry,flight,athlete:arenas.athlete},meter,clips)
  const url=new URL(location.href)
  for(const [key,value,defaultValue] of [['entry',entry,'yurchenko'],['flight',flight,'layout']]){
    if(value===defaultValue)url.searchParams.delete(key)
    else url.searchParams.set(key,value)
  }
  if(url.href!==location.href){
    try{history.replaceState(history.state,'',url)}catch{/* Downloaded game. */}
  }
  const e=game.entry
  const board=e.round?'Round-off':'Forward hurdle'
  const finish=game.salto?(backward(e)?'Back ':'Front ')+game.flight.name.toLowerCase()+
    (e.kas?' with full twist':''):game.flight.name
  text('route',[board,turnOn(e),finish].join(' → '))
  text('intro',game.flight.fold?'Tap Hurdle, Block and Open in the green.':'Tap Hurdle and Block in the green.')
  refresh()
}
$('entry').onchange=()=>configure($('flight').value)
$('flight').onchange=reset
configure(query.get('flight'))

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
  const air=s.phase==='air'
  const manual=s.keys.includes('KeyS')||s.keys.includes('KeyD')
  const opening=s.opening!=null
  const action=s.primary
  let go=false,cue=stage[s.phase]
  let metric=s.phase==='run'?s.vx.toFixed(1)+' m/s':s.airY.toFixed(2)+' m'
  if(s.timing){
    go=gauge(s.timing.error,-.069,.069,.092)
    cue=go?action+' now':s.timing.error>0?'Late '+action.toLowerCase():'Tap in the green'
  }else if(air){
    if(opening){
      const double=s.flight.flips===2
      const late=double?(s.held==='pike'?.015:.033):.054
      go=gauge(-s.opening,-.015,late,.032)
      cue=manual?'Release '+(s.held==='pike'?'D':'S'):go||s.opening<0?'Open now':'Open in the green'
    }else{
      cue=s.notice||(s.goal?twistText(s.goal):s.flight.name)
    }
  }
  if(s.outcome){
    cue=stage[s.phase]
    metric=s.outcome.message
  }
  show('gauge',!!s.timing||opening)
  show('twist',air&&action==='Open')
  $('action').disabled=!action
  $('action').classList.toggle('go',go)
  label.textContent=action||cue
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
    $('action').classList.remove('go')
    label.textContent=view==='ready'?'Run':'Retry'
    if(view==='result'){
      const {outcome,result}=game
      text('outcome',outcome.message)
      $('outcome').classList.toggle('win',outcome.ok)
      text('detail',outcome.hint||skill(game))
      text('stats',result?result.duration.toFixed(2)+' s in flight  ·  '+result.peak.toFixed(2)+' m peak':'')
    }
  }
  if(review){
    const mark=review.marks.findLast(e=>e.tick<=s.tick)
    const flash=mark&&s.tick-mark.tick<32
    const move=mark?.action==='½ twist'&&s.goal?twistText(s.goal):mark?.action
    text('stage',flash?move:s.done?s.outcome.message:stage[s.phase])
    $('stage').classList.toggle('tap',!!flash)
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
  review={...replay(game,demo),index:0,playing:true}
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
  refresh()
  $('guide').showModal()
}
function audio(){$('sound').setAttribute('aria-pressed',sound.toggle())}
const clicks={camera:lens,help,sound:audio,reset,change:reset,watch:()=>watch(true),replay:()=>watch(false),
  exit,play,prev:()=>seek(review.index-1),next:()=>seek(review.index+1)}
for(const [id,fn] of Object.entries(clicks)){
  $(id).onclick=()=>{$(id).blur();fn()}
}
$('seek').oninput=e=>seek(Number(e.target.value))
$('guide').onclose=refresh
const paused=()=>!draw||document.hidden||arenas.open||$('guide').open
function tap(key,time){
  if(paused()||review)return
  if(game.done&&key==='Space')reset()
  clock.at(time,true)
  game.input(key)
  game.input(key,false)
  dirty=true
}
onPress($('action'),time=>tap('Space',time))
onPress($('twist'),time=>tap('ArrowUp',time))
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||!draw||arenas.open)return
  const k=e.code
  if($('guide').open){
    if(k==='KeyH')$('guide').close()
    return
  }
  if(e.target.matches('select')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','Enter'].includes(k))return
  if(k==='Space'&&e.target.matches('button'))return
  const shortcut={KeyA:audio,KeyC:lens,KeyH:help,KeyR:reset,KeyV:()=>watch(true),KeyP:()=>watch(false)}
  if(review)Object.assign(shortcut,{Escape:exit,Space:play,
    ArrowLeft:()=>seek(review.index-1),ArrowRight:()=>seek(review.index+1)})
  if(shortcut[k]){
    e.preventDefault()
    if(!e.repeat||k==='ArrowLeft'||k==='ArrowRight')shortcut[k]()
  }else if(!review&&controls.includes(k)){
    e.preventDefault()
    if(e.repeat)return
    if(k==='Space'||k==='ArrowUp')return tap(k,e.timeStamp)
    clock.at(e.timeStamp,true)
    game.input(k)
  }
})
window.addEventListener('keyup',e=>{
  if(!game.keys.has(e.code))return
  if(!paused()&&!review)clock.at(e.timeStamp,true)
  game.input(e.code,false)
})
function releaseKeys(){
  for(const k of game.keys)game.input(k,false)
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
