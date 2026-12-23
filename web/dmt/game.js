import {arenaPicker} from '../arenas/picker.js'
import {arena} from './arena.js'
import {LivePass,picture} from './presentation.js'
import {gymSound} from './sound.js'
import {clamp,start} from './course.js'
import {bodyMeter,commands,poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../input-clock.js'
import {frame,replay,replayIndex} from './replay.js'
import {skillName} from './routines.js'
import {activate,onPress,primaryAction} from './action.js'
import {bedPreview,dipReading} from './bed-preview.js'
import {runSaver} from './save-run.js'

const $=id=>document.getElementById(id)
const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value}
const visible=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const current=(id,on)=>$(id).setAttribute('aria-pressed',String(on))
const meter=bodyMeter(),sound=gymSound(),clips=session(poses,__CLIPS__).clips
const simKeys=new Set(commands)
const shortcuts=new Set(['KeyA','KeyH','KeyC','KeyR','KeyP','KeyV','Escape','Slash'])
const badges=[...document.querySelectorAll('#live kbd')]
const bed=bedPreview(meter,clips,frame,frames=>{
  reset()
  if(frames)startReplay(frames,true,true)
},()=>{clock.reset();previous=null;dirty=true})
let game=new LivePass(bed.settings,meter,clips),review=null,camera=0,dirty=true,previous=null,ready=false
let render
const arenas=arenaPicker('dmt',()=>{clock.reset();previous=null;dirty=true})
const pressed=runSaver('desktop',()=>review?.demo?null:game,()=>arenas.current.id)
const clock=inputClock(elapsed=>game.advance(Math.min(.5,elapsed)),()=>game)
const replayKeys=badges.map(b=>{
  const key=b.cloneNode(true)
  $('replayKeys').append(key)
  return key
})
const shapeKey={tuck:'S',pike:'D',straight:'F'}
const count=v=>Number(v.toFixed(1))
function describe(s){
  if(s.result.ok)return s.steps.filter(a=>a.leg!=='Entry').map(k=>skillName(k)).join('  /  ')
  switch(s.reason){
    case 'Runway ended':case 'Hurdle too late':return 'Tap Jump earlier, inside the green stripe.'
    case 'Hurdle too early':return 'Keep running until you reach the green stripe.'
    case 'Twist unfinished':return 'Start the twist sooner or tap ↑ fewer times.'
    case 'Lost balance':return 'Your feet touched down, but the landing carried you beyond reach.'
    case 'No room to step':return 'Your next step would have gone beyond the edge of the mat.'
    case 'Feet first':return 'Open your shape before contact and land feet first.'
    case 'Beyond the mat':case 'Short of the mat':return 'Your angle on the flat bed changes your travel.'
    case 'Missed the flat bed':return 'Open earlier and check the angle of your feet.'
    case 'Release the shape before landing':return 'Let go of S, D or F before touchdown.'
    default:return s.reason||'Land with both feet on the bed.'
  }
}
function horizontal(x,label){return x<0?'← '+label:label+' →'}
const distanceText=x=>horizontal(x,Math.round(Math.abs(x)*100)+' cm')
function landingInfo(s,done){
  if(done)return s.result.message
  if(!s.arrival)return 'Contact'
  if(s.footfalls)return 'Step '+s.footfalls+'  ·  '+distanceText(s.stepTravel)
  if(!review)return 'Contact'
  const {vx,v}=s.arrival
  return horizontal(vx,Math.abs(vx).toFixed(1)+' m/s')+'  ·  '+Math.abs(v).toFixed(1)+' m/s ↓'
}
function recovery({travel,tilt,spin}){
  const distance=distanceText(travel)
  const angle=Math.round(Math.abs(tilt))
  if(!angle||Math.abs(spin)<.01)return distance
  return distance+'  ·  '+angle+'° '+(spin*tilt>0?'past':'short of')+' upright'
}
function cue(s){
  if(s.quad&&s.halfOut===3)return 'Hold S for 4×  ·  ↑ for 3× ½ out'
  if(s.kick&&s.halfOut)return s.halfOut+'× pike · Tap ↑ and release D'
  if(s.halfOut)return '↑ Half out · '+s.halfOut+'× '+s.shape
  if(s.entryTwist&&s.shape)return 'Hold '+shapeKey[s.shape]+' through the twist'
  if(s.turning&&s.shape)return 'Release '+shapeKey[s.shape]+' to stay open'
  if(s.open&&s.quad)return '4× tuck · Release S to kick out'
  if(s.open&&s.shape)return 'Release '+shapeKey[s.shape]+' to open'
  if(s.reminder&&!s.hand&&!s.flipped&&!s.armed)return s.reminder
  if(s.queued)return (s.queued===1?'½ twist':s.queued/2+' twist')+' set · hold your shape'
  if(s.worlds&&s.armed&&s.settingUp)return 'Flip set · hold your shape through takeoff'
  if(s.worlds&&s.armed&&s.shape)return 'Hold '+shapeKey[s.shape]+' through takeoff'
  if(s.armed)return 'Flip queued · hold S, D or F'
  if(s.hand&&s.canRelease)return 'Release '+(s.hand>0?'←':'→')+' to flip'
  if(s.worlds&&s.stage==='hurdle'&&s.hand&&!s.shape)return 'Keep charging · hold D for pike'
  if(s.stage==='hurdle')return s.hand?'Keep charging until bed contact':'Hold ← or → to charge'
  if(s.worlds&&s.hand&&s.flight&&s.leg==='Mount'&&!s.keys.has('Space'))return 'Keep charging · tap Lift'
  if(s.hand)return 'Hold the arrow until bed contact'
  if(s.notice)return s.notice
  if(s.stage==='compression'||s.stage==='rebound'){
    if(s.leg!=='Mount'&&!s.powered&&s.v<0)return 'Tap Lift for power'
    return 'Release an arrow to flip'
  }
  if(s.flight&&s.stage==='fall'&&s.leg!=='Dismount'&&!s.shape){
    if(s.worlds&&s.turning&&s.reversed&&s.keys.has('Space'))return 'Hold → for the back flip'
    return s.keys.has('Space')?'Hold ← or → for the next flip':'Tap Lift to power the next bounce'
  }
  if(s.worlds&&s.flipped&&s.shape){
    const hold='Hold '+shapeKey[s.shape]
    if(s.quad)return hold+' for 4× tuck'
    if(s.leg!=='Dismount'&&!s.keys.has('Space'))return hold+'  ·  tap Lift for the flat bed'
    return hold+' until the cue'
  }
  if(s.flipped&&s.shape)return 'Release the shape to slow down'
  if(s.flipped)return s.stage==='fall'?'Land feet first':'S tuck   ·   D pike   ·   F straight'
  return s.stage==='fall'?'Land feet first':'Charge ← or → and release before the peak'
}
function live(s){
  visible('runup',s.run)
  visible('air',!s.run)
  const direction=s.armed||s.charge*s.hand
  const kick=s.kick
  visible('kick',!!kick)
  visible('arrows',!kick)
  text('gauge',kick?'Kick out in green':'Flip charge')
  const ready=kick?s.open:s.canRelease||s.armed
  const state=ready?'ready':'loading'
  if($('flip').dataset.state!==state)$('flip').dataset.state=state
  if(kick){
    text('chargeValue',Math.round(s.roll)+'°')
    $('target').style.left=100*kick.start+'%'
    $('target').style.width=100*(kick.end-kick.start)+'%'
    $('marker').style.left=100*kick.cursor+'%'
  }else{
    text('chargeValue',s.armed&&!s.worlds?'Set':Math.round(Math.abs(direction)*100)+'%')
    $('fill').style.width=Math.abs(direction)*50+'%'
    $('fill').style.left=(50-Math.max(direction,0)*50)+'%'
  }
  for(const b of badges)b.classList.toggle('active',s.keys.has(b.dataset.key))
  if(s.run){
    const now=s.x>=s.window.early&&s.x<=s.window.late
    const prompt=s.worlds&&!s.spotter&&!s.hand?'Hold → for a flip · Jump in green':'Tap Jump in the green'
    text('runCue',now?'Jump now':s.x>s.window.late?'Late jump':prompt)
    $('runCue').classList.toggle('urgent',now)
    text('distance',(-s.x).toFixed(1)+' m')
    // Zoom the last few metres into a wider, more readable timing bar.
    const position=x=>100*(1-Math.sqrt(clamp((-x-2.7)/(-start-2.7))))
    $('green').style.left=position(s.window.early)+'%'
    $('green').style.width=position(s.window.late)-position(s.window.early)+'%'
    $('runner').style.left=position(s.x)+'%'
    return
  }
  text('advice',cue(s))
  $('advice').classList.toggle('urgent',!!s.halfOut||!!s.open||!!(s.hand&&s.canRelease))
  $('air').classList.toggle('half',!!s.halfOut)
}
function display(s){
  const done=s.ended&&s.t>(s.result.readyAt??.31)
  const view=review?'replay':s.ready?'ready':done?'result':'live'
  if(document.body.dataset.view!==view)document.body.dataset.view=view
  visible('load',false)
  visible('intro',view==='ready')
  visible('result',view==='result')
  visible('live',view==='live'&&!s.ended)
  visible('progress',view==='live'||view==='replay')
  visible('transport',!!review)
  const action=primaryAction(s)
  visible('action',!!action&&!review)
  if(action){
    text('action',action)
    $('action').classList.toggle('go',s.run&&s.x>=s.window.early&&s.x<=s.window.late)
  }
  if(view==='ready')return
  if(view==='result'){
    $('result').dataset.ok=s.result.ok
    text('label',s.result.ok?'Zone '+s.result.zone+'  /  Mount pass':s.leg||'Run-up')
    text('verdict',s.result.message)
    visible('recovery',!!s.result.count)
    if(s.result.count)text('recovery',recovery(s.result))
    text('detail',describe(s))
    return
  }
  const part=s.run||s.ready?'Run-up':s.stage==='hurdle'?'Hurdle':s.ended?'Landing':s.leg
  const info=s.run?s.vx.toFixed(1)+' m/s':s.ended?landingInfo(s,done):s.flight?
    Math.round(s.roll)+'°  ·  '+count(s.twist)+' twist':s.stage==='hurdle'?'Entry':'Bed contact'
  const dip=review?.dip&&dipReading(s)
  text('stage',dip?dip.action:part)
  text('metrics',dip?dip.motion+'  ·  '+dip.time:info)
  if(review){
    const i=Math.floor(review.i)
    $('seek').value=i
    text('play',review.play?'Ⅱ':'▶')
    $('play').setAttribute('aria-label',review.play?'Pause replay':'Play replay')
    text('speed',review.speed+'×')
    text('source',review.dip?'Flat bed':review.demo?'Example':'Your pass')
    text('time',review.dip?'Game time · Frame '+i:(s.total/game.timeScale).toFixed(3)+' s · Frame '+i)
    for(const b of replayKeys)b.classList.toggle('active',s.keys.has(b.dataset.key))
  }else if(!s.ended)live(s)
}
function reset(){
  review=null
  game=new LivePass(bed.settings,meter,clips)
  clock.reset()
  dirty=true
  previous=null
}
function switchSound(){
  try{current('sound',sound.toggle())}
  catch{
    // Audio is optional even in a browser with a restricted audio context.
    $('sound').disabled=true
    $('sound').title='Audio unavailable'
  }
}
const views=['Follow','Side','High']
function switchCamera(){
  camera=(camera+1)%views.length
  const view=views[camera]
  text('view',view)
  text('replayCamera',view)
  $('camera').setAttribute('aria-label','Change camera, current view '+view)
  dirty=true
}
function showReplay(demo){
  if(!ready||!demo&&!game.ended)return
  const frames=replay({...game.settings,routine:bed.routine},meter,demo?null:game.inputs,clips)
  startReplay(frames,demo)
}
function startReplay(frames,demo,dip=false){
  review={frames,play:true,i:0,speed:dip ? .25 : 1,demo,dip}
  visible('saveReplay',!demo)
  $('seek').max=frames.length-1
  previous=null
  clock.reset()
  dirty=true
}
function endReplay(){
  review=null
  dirty=true
  clock.reset()
}
function seek(i){
  if(!review)return
  review.play=false
  review.i=clamp(Math.round(i),0,review.frames.length-1)
  dirty=true
}
function toggle(){
  if(review.i>=review.frames.length-1)review.i=0
  review.play=!review.play
  dirty=true
}
function guide(){
  if($('guide').open)return $('guide').close()
  $('guide').showModal()
  clock.reset()
}
function bind(id,fn){
  $(id).addEventListener('click',e=>{
    e.currentTarget.blur()
    if(ready)fn()
  })
}
function primary(time){
  if(!ready||review||$('guide').open)return
  if(game.ended)reset()
  if(pressed('Space',activate(game,clock,time))){
    if(game.phase==='hurdle')arenas.earn()
    dirty=true
  }
}
onPress($('action'),primary)
bind('camera',switchCamera)
bind('sound',switchSound)
bind('replayCamera',switchCamera)
bind('help',guide)
bind('dismiss',guide)
bind('watch',()=>showReplay(true))
bind('again',()=>reset())
bind('review',()=>showReplay(false))
bind('play',toggle)
bind('previous',()=>seek(Math.floor(review.i)-1))
bind('next',()=>seek(Math.floor(review.i)+1))
bind('closeReplay',endReplay)
bind('speed',()=>{review.speed=review.speed===1?.5:review.speed===.5?.25:1;dirty=true})
$('seek').addEventListener('input',e=>seek(+e.currentTarget.value))
$('guide').addEventListener('close',()=>{clock.reset();previous=null;dirty=true})
addEventListener('keydown',e=>{
  if(e.target.tagName==='SELECT')return
  if(arenas.open||e.code==='Space'&&e.target.closest?.('.arena-controls'))return
  const key=e.code
  if(!ready||bed.open||e.ctrlKey||e.metaKey||e.altKey||!simKeys.has(key)&&!shortcuts.has(key))return
  if($('guide').open){
    if(!e.repeat&&(key==='KeyH'||key==='Slash'))guide()
    return
  }
  if(key==='Space'&&e.target.tagName==='BUTTON'&&e.target!==$('action'))return
  e.preventDefault()
  if(review&&['ArrowLeft','ArrowRight'].includes(key))return seek(Math.floor(review.i)+(key==='ArrowLeft'?-1:1))
  if(e.repeat)return
  if(key==='KeyR')return reset()
  if(key==='KeyC')return switchCamera()
  if(key==='KeyA')return switchSound()
  if(key==='KeyH'||key==='Slash')return guide()
  if(review){
    if(key==='Space')toggle()
    if(key==='Escape'||key==='KeyP')endReplay()
    return
  }
  if(key==='KeyV'&&game.phase==='ready')return showReplay(true)
  if(key==='KeyP'&&game.ended)return showReplay(false)
  if(!simKeys.has(key))return
  if(key==='Space')return primary(e.timeStamp)
  pressed(key,clock.press(game,key,e.timeStamp))
  dirty=true
})
addEventListener('keyup',e=>{
  if(!ready||review||e.code==='Space'||!simKeys.has(e.code))return
  // A help overlay freezes simulation time. Apply any releases during the
  // pause at exactly that frozen tick, keeping all other fingers held.
  if(arenas.open||$('guide').open)return game.release(e.code)
  clock.release(game,e.code,e.timeStamp)
  dirty=true
})
addEventListener('blur',()=>{
  if(!review)game.clearKeys()
  if(game.phase==='run')reset()
  if(review)review.play=false
  previous=null
  dirty=true
  clock.reset()
})
document.addEventListener('visibilitychange',()=>{
  previous=null
  clock.reset()
  dirty=true
})
addEventListener('resize',()=>{dirty=true})
function loop(now){
  requestAnimationFrame(loop)
  if(arenas.open||$('guide').open||bed.open||document.hidden)return
  const dt=previous===null?0:clamp((now-previous)/1000,0,.5)
  previous=now
  let s
  if(review){
    if(!review.play&&!dirty)return
    const end=review.frames.length-1
    const was=Math.floor(review.i)
    if(review.play)review.i=replayIndex(review,dt,game.timeScale)
    if(review.i===end)review.play=false
    if(!game.worlds&&was===Math.floor(review.i)&&!dirty&&review.play)return
    s=review.frames[Math.floor(review.i)]
  }else{
    const settled=game.fall?game.fall.settled||game.t>2.6:game.landing&&game.t>=game.landing.duration
    if(!dirty&&(game.phase==='ready'||settled))return
    clock.at(now)
    s=frame(game,false)
  }
  sound.update(s,!review||review.play)
  render(picture(game,s,review),camera,review?.dip)
  display(s)
  dirty=false
}
arena(document.querySelector('canvas'),game.window,{arenas}).then(draw=>{
  render=draw
  ready=true
  bed.start?.()
  requestAnimationFrame(loop)
}).catch(error=>{
  text('load','Could not start 3D. Reload with WebGL 2 enabled.')
  console.error(error)
})
