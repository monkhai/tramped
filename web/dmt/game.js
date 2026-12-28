import {renderBudget} from '../film/render-budget.js'
import {cameraZoom} from '../film/zoom.js'
import {sideMode,frontMode} from './camera.js'
import {rankedGame} from '../ranked/game.js'
import {dmtSettings} from '../ranked/rules.js'
import {arenaPicker} from '../arenas/picker.js'
import {gameLighting} from '../visuals/game-light.js'
import {arena} from './arena.js'
import {livePass,picture as worldsPicture} from './presentation.js'
import {bedPreview,dipReading} from './bed-preview.js'
import {runSaver} from './save-run.js'
import {gymSound} from './sound.js'
import {clamp,start} from './course.js'
import {bodyMeter,commands,poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../input-clock.js'
import {frame,replay,replayIndex,stepFrame} from './replay.js'
import {sampleReplay} from '../film/replay.js'
import {pictureOnly} from '../film/picture.js'
import {liveSample} from '../film/live-sample.js'
import {RankedPass} from '../film/ranked-pass.js'
import {activate,activeKey,onPress,primaryAction} from './action.js'
import {completedSkills} from './skills.js'
import {pads} from './pads.js'

const $=id=>document.getElementById(id)
const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value}
const visible=(id,on)=>{if($(id).hidden===!!on)$(id).hidden=!on}
const current=(id,on)=>$(id).setAttribute('aria-pressed',String(on))
const meter=bodyMeter(),sound=gymSound(),clips=session(poses,__CLIPS__).clips
const simKeys=new Set(commands)
const shortcuts=new Set(['KeyA','KeyH','KeyC','KeyR','KeyP','KeyV','Escape','Slash'])
const buttons=[...document.querySelectorAll('.pads button')]
const keyboard=new Set()
const controller=pads(send,()=>game.trial)
const bed=bedPreview(meter,clips,frame,frames=>{
  reset()
  if(frames)startReplay(frames,true,true)
},()=>{clock.reset();previous=null;dirty=true},true)
let actionHeld=false
const initialBed=bed.settings,initialRoutine=bed.routine
let game=livePass(initialBed,meter,clips),review=null,camera=0,dirty=true,previous=null,ready=false
let render,pausedInputs
const mountFrames=[]
// Warm up the renderer with the example for the selected bed and routine.
const previewVersion=game.settings.rotationVersion
const preview=replay({...game.settings,routine:initialRoutine},meter,null,clips)
cameraZoom(document.querySelector('canvas'),'dmt',()=>{dirty=true})
const budget=renderBudget($('reduceGPU'),()=>{dirty=true})
const arenas=arenaPicker('dmt',()=>{clock.reset();previous=null;dirty=true},{onOpen:cancelInputs})
// The two hosted routes share a bundle. Pick the same layout as Home
// so a phone still gets its native share sheet for saved runs.
const layout=matchMedia('(pointer: coarse)').matches?'touch':'desktop'
const pressed=runSaver(layout,()=>review?.demo?null:game,()=>arenas.current.id,()=>({
  athlete:arenas.athlete,mountFrames,inputs:$('guide').open?pausedInputs:game.inputs
}))
const live=liveSample()
// Worlds already captures the previous tick for its own contact interpolation.
const practiceClock=inputClock(elapsed=>game.advance(Math.min(.5,elapsed),game.worlds?undefined:live.beforeStep),()=>game)
let clock=practiceClock,ranked
const replayKeys=buttons.map(b=>{
  const key=b.querySelector('kbd').cloneNode(true)
  key.dataset.replayKey=b.dataset.key
  $('replayKeys').append(key)
  return key
})
function showTrialControls(){
  const trial=!!game.trial
  visible('puck',trial)
  for(const key of replayKeys)if(key.dataset.replayKey==='KeyA')key.hidden=!trial
  for(const part of document.querySelectorAll('#guide [data-trial]'))part.hidden=!trial
  for(const part of document.querySelectorAll('#guide [data-original]'))part.hidden=trial
}
showTrialControls()
function describe(s){
  switch(s.reason){
    case 'Runway ended':case 'Hurdle too late':return 'Tap Jump earlier, inside the green stripe.'
    case 'Hurdle too early':return 'Keep running until you reach the green stripe.'
    case 'Twist unfinished':return 'Start the twist sooner or tap ↑ fewer times.'
    case 'Lost balance':return 'Your feet touched down, but the landing carried you beyond reach.'
    case 'No room to step':return 'Your next step would have gone beyond the edge of the mat.'
    case 'Feet first':return 'Open your shape before contact and land feet first.'
    case 'Beyond the mat':case 'Short of the mat':return 'Your angle on the flat bed changes your travel.'
    case 'Missed the flat bed':return 'Open earlier and check the angle of your feet.'
    case 'Release the shape before landing':return game.trial?'Release all shape keys before touchdown.':'Let go of S, D or F before touchdown.'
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
let shownSteps
function showSkills(steps){
  if(steps===shownSteps)return
  shownSteps=steps
  const list=$('skillTally')
  const rows=completedSkills(steps).reverse().map(label=>{
    const row=document.createElement('li')
    const name=document.createElement('strong')
    name.className='skill-name'
    name.textContent=label
    row.append(name)
    return row
  })
  list.replaceChildren(...rows)
  list.hidden=!rows.length
}
function display(s){
  const done=s.ended&&s.t>(s.result.readyAt??.31)
  const view=review?'replay':s.ready?'ready':done?'result':'live'
  if(document.body.dataset.view!==view)document.body.dataset.view=view
  visible('loader',false)
  visible('result',view==='result')
  visible('runup',s.run&&!review)
  visible('progress',!!review)
  visible('transport',!!review)
  showSkills(s.steps)
  const action=primaryAction(s)
  text('action',view==='result'?'Run':action??(s.phase==='hurdle'?'Jump':'Lift'))
  $('primary').setAttribute('aria-label',$('action').textContent)
  $('primary').setAttribute('aria-disabled',String(!!review||!action&&view!=='result'))
  const power=s.ended?0:s.hand?s.hand*s.charge:s.armed
  for(const b of buttons){
    const key=b.dataset.key,held=activeKey(s,key)||(key==='Space'&&!review&&actionHeld)
    b.classList.toggle('held',held)
    b.setAttribute('aria-pressed',String(held))
    if(key!=='Space')b.setAttribute('aria-disabled',String(!!review||s.ready||s.ended))
    if(b.dataset.flip){
      const charge=Math.max(0,power*Number(b.dataset.flip))
      b.style.setProperty('--charge',charge*100+'%')
      b.classList.toggle('full-charge',charge>=1)
    }
  }
  if(s.run&&!review){
    // Zoom the last few metres into a wider timing band.
    const position=x=>100*(1-Math.sqrt(clamp((-x-2.7)/(-start-2.7))))
    $('green').style.left=position(s.window.early)+'%'
    $('green').style.width=position(s.window.late)-position(s.window.early)+'%'
    $('runner').style.left=position(s.x)+'%'
  }
  if(view==='result'){
    text('label',s.result.ok?'Zone '+s.result.zone:s.leg||'Run-up')
    text('verdict',s.result.message)
    visible('recovery',!!s.result.count)
    if(s.result.count)text('recovery',recovery(s.result))
    text('detail',s.result.ok?'':describe(s))
  }
  if(review){
    const part=s.run||s.ready?'Run-up':s.stage==='hurdle'?'Hurdle':s.ended?'Landing':s.leg
    const info=s.run?s.vx.toFixed(1)+' m/s':s.ended?landingInfo(s,done):s.flight?
      Math.round(s.roll)+'°  ·  '+Number(s.twist.toFixed(2))+' twist':s.stage==='hurdle'?'Entry':'Bed contact'
    const dip=review.dip&&dipReading(s)
    text('leg',dip?dip.action:part)
    text('metrics',dip?dip.motion+'  ·  '+dip.time:info)
    const i=Math.floor(review.i)
    $('seek').value=i
    text('play',review.play?'Ⅱ':'▶')
    $('play').setAttribute('aria-label',review.play?'Pause replay':'Play replay')
    text('speed',review.speed+'×')
    text('source',review.dip?'Watch dip':review.demo?'Example':'Your pass')
    text('time',(s.total/game.timeScale).toFixed(3)+' s · Frame '+i)
    for(const b of replayKeys)b.classList.toggle('active',activeKey(s,b.dataset.replayKey))
  }
}
function cancelInputs(){
  controller.clear()
  keyboard.clear()
  actionHeld=false
  // Canceling a charge is different from releasing it into a flip. The
  // live stream has no way to erase a held control on just one side.
  if(ranked?.active)return ranked.abort('Touch interrupted. Start a new pass.')
  if(!review){
    game.clearKeys()
    if(game.phase==='run')game.press('Space')
  }
  dirty=true
}
function reset(){
  controller.clear()
  keyboard.clear()
  actionHeld=false
  clearReplay()
  mountFrames.length=0
  pausedInputs=undefined
  game=clock===practiceClock?livePass(bed.settings,meter,clips):new RankedPass(dmtSettings,meter,clips)
  showTrialControls()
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
const views=[['Side',sideMode],['Follow',0],['High',2],['Front',frontMode]]
function switchCamera(){
  camera=(camera+1)%views.length
  const [view]=views[camera]
  text('replayCamera',view)
  $('camera').setAttribute('aria-label','Change camera, current view '+view)
  dirty=true
}
function showReplay(demo){
  if(!ready||!demo&&!game.ended)return
  cancelInputs()
  const routine=bed.routine
  const reuse=demo&&game.settings.flatBed===initialBed.flatBed&&
    game.settings.rotationVersion===previewVersion&&routine===initialRoutine
  const frames=reuse?preview:replay({...game.settings,routine},meter,demo?null:game.inputs,clips)
  startReplay(frames,demo)
}
function startReplay(frames,demo,dip=false){
  review={frames,play:true,i:0,speed:dip ? .25 : 1,demo,dip}
  startReplayClock()
  visible('saveReplay',!demo)
  $('seek').max=frames.length-1
  previous=null
  clock.reset()
  dirty=true
}
// The cold WebGL draw and the first layout of the transport can take
// longer than many video frames. Present frame zero, then allow the canvas
// and controls to settle before using the next rAF interval as elapsed time.
function startReplayClock(){
  review.opening=4
  $('transport').setAttribute('aria-busy','true')
}
function clearReplay(){
  review=null
  $('transport').removeAttribute('aria-busy')
}
function endReplay(){
  clearReplay()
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
  if(review.play&&review.i===0)startReplayClock()
  dirty=true
}
function guide(){
  if($('guide').open)return $('guide').close()
  // Keep the immutable history from just before Pause cancels held controls.
  pausedInputs=game.inputs
  visible('savePaused',!review?.demo&&pausedInputs.length>0)
  cancelInputs()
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
  if(!ready||review||arenas.open||$('guide').open)return
  if(game.ended){if(ranked?.active)return;reset()}
  if(pressed('Space',activate(game,clock,time))){
    if(game.phase==='hurdle')arenas.earn()
    dirty=true
  }
}
function send(key,down,at,twist){
  if(!ready||review||game.ended)return false
  if(down){
    if(game.phase==='ready'||game.keys.has(key)||arenas.open||$('guide').open)return false
    if(ranked?.active){
      if(key==='ArrowUp')clock.twist(game,at,twist)
      else{clock.at(at,true);clock.press(game,key)}
      if(!game.keys.has(key))return false
    }else if(!pressed(key,clock.press(game,key,at,null,twist)))return false
  }else if(arenas.open||$('guide').open)game.release(key)
  else clock.release(game,key,at)
  dirty=true
}
const primaryButton=$('primary')
onPress(primaryButton,time=>{
  primary(time)
  actionHeld=true
  dirty=true
})
for(const event of ['pointerup','pointercancel','lostpointercapture'])
  primaryButton.addEventListener(event,()=>{actionHeld=false;dirty=true})
primaryButton.addEventListener('click',e=>{
  if(e.detail===0){actionHeld=false;dirty=true}
})
for(const b of buttons){
  const key=b.dataset.key
  if(key==='Space')continue
  b.onpointerdown=e=>{
    if(e.button!==0||b.getAttribute('aria-disabled')==='true')return
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    controller.down(e.pointerId,key,e.timeStamp)
  }
  b.onpointermove=e=>{
    if(!controller.owns(e.pointerId))return
    const next=document.elementFromPoint(e.clientX,e.clientY)?.closest('.pads button')
    if(next)controller.slide(e.pointerId,next.dataset.key,e.timeStamp)
  }
  b.onpointerup=e=>controller.up(e.pointerId,e.timeStamp)
  b.onlostpointercapture=b.onpointercancel=e=>{
    if(controller.owns(e.pointerId))cancelInputs()
  }
  b.onclick=e=>{
    if(e.detail||b.getAttribute('aria-disabled')==='true')return
    if(game.keys.has(key)){
      if(controller.owns('assist:'+key))controller.up('assist:'+key,e.timeStamp)
      return
    }
    controller.down('assist:'+key,key,e.timeStamp)
    if(key==='ArrowUp')controller.up('assist:'+key,e.timeStamp)
  }
}
bind('camera',switchCamera)
bind('sound',switchSound)
bind('replayCamera',switchCamera)
bind('help',guide)
bind('resume',guide)
bind('watch',()=>review?endReplay():showReplay(true))
bind('again',reset)
bind('retry',reset)
bind('review',()=>showReplay(false))
bind('play',toggle)
bind('previous',()=>seek(Math.floor(review.i)-1))
bind('next',()=>seek(Math.floor(review.i)+1))
bind('closeReplay',endReplay)
bind('speed',()=>{review.speed=review.speed===1?.5:review.speed===.5?.25:1;dirty=true})
$('seek').addEventListener('input',e=>seek(+e.currentTarget.value))
$('guide').addEventListener('close',()=>{clock.reset();previous=null;dirty=true})
addEventListener('keydown',e=>{
  if(bed.open||e.target.tagName==='SELECT'||arenas.open||e.code==='Space'&&e.target.closest?.('.arena-controls'))return
  const key=e.code
  if(!ready||e.ctrlKey||e.metaKey||e.altKey||!simKeys.has(key)&&!shortcuts.has(key))return
  if($('guide').open){
    if(!e.repeat&&(key==='KeyH'||key==='Slash'||key==='Escape'))guide()
    return
  }
  if(key==='Space'&&e.target.tagName==='BUTTON'&&e.target!==primaryButton)return
  e.preventDefault()
  if(review&&['ArrowLeft','ArrowRight'].includes(key))return seek(Math.floor(review.i)+(key==='ArrowLeft'?-1:1))
  if(e.repeat)return
  if(key==='KeyR')return reset()
  if(key==='KeyC')return switchCamera()
  if(key==='KeyA'&&!game.trial)return switchSound()
  if(key==='KeyH'||key==='Slash'||key==='Escape'&&!review)return guide()
  if(review){
    if(key==='Space')toggle()
    if(key==='Escape'||key==='KeyP')endReplay()
    return
  }
  if(key==='KeyV'&&game.phase==='ready')return showReplay(true)
  if(key==='KeyP'&&game.ended)return showReplay(false)
  if(!simKeys.has(key))return
  if(key==='Space'){
    primary(e.timeStamp)
    actionHeld=true
    dirty=true
    return
  }
  if(send(key,true,e.timeStamp,key==='ArrowUp'&&e.shiftKey?.25:undefined)!==false)keyboard.add(key)
})
addEventListener('keyup',e=>{
  if(e.code==='Space'){actionHeld=false;dirty=true}
  else if(keyboard.delete(e.code))send(e.code,false,e.timeStamp)
})
addEventListener('blur',()=>{
  if($('guide').open||ranked?.active||ranked?.open)return
  if(game.phase==='run'&&!review)reset()
  else cancelInputs()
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
let density=devicePixelRatio
function settled(){
  return game.fall?game.fall.settled||game.t>2.6:game.landing&&game.t>=game.landing.duration
}
function loop(now){
  requestAnimationFrame(loop)
  if(density!==devicePixelRatio){
    density=devicePixelRatio
    dirty=true
  }
  if(arenas.open||bed.open||$('guide').open||document.hidden||(ranked?.waiting&&!dirty))return
  if(review?.opening){
    previous=now
    if(--review.opening===0)$('transport').removeAttribute('aria-busy')
    if(!dirty)return
  }
  const dt=previous===null?0:clamp((now-previous)/1000,0,.5)
  previous=now
  let s
  if(review){
    if(!review.play&&!dirty)return
    const end=review.frames.length-1
    if(review.play)review.i=replayIndex(review,dt,game.timeScale)
    if(review.i===end)review.play=false
    s=review.frames[Math.floor(review.i)]
  }else{
    if(!dirty&&(game.phase==='ready'||settled()))return
    if(!ranked?.waiting)clock.at(now)
    s=frame(game,false)
  }
  sound.update(s,!review||review.play)
  if(!budget.due(now,dirty||(review?!review.play:settled())))return
  // Interpolate only the picture. Frame stepping, score, controls and
  // sound keep the exact tick recorded by the original pass.
  const picture=s.worlds?worldsPicture(game,s,review):
    review?(review.play?sampleReplay(review.frames,review.i):s):
    clock===practiceClock?live.sample(s,game):
      game.picture(s,ranked.waiting?null:clock.pictureFraction(now),dirty)
  if(!picture)return
  render(picture,views[camera][1],review?.dip,review?null:mountFrames,{
    source:review?.frames??game,
    time:review?(picture===s?Math.floor(review.i):review.i)*stepFrame:picture.total,
    speed:review?(review.play?review.speed*game.timeScale:0):game.timeScale
  })
  display(s)
  dirty=false
  ranked?.painted()
}
gameLighting(arenas.athlete,{entry:arenas.current}).then(look=>
  arena(document.querySelector('canvas'),game.window,{embedded:true,arenas,look,preview,budget})
).then(draw=>{
  render=draw
  ready=true
  ranked=rankedGame('dmt',{
    start(next){clock=next;reset();return game},
    leave(){clock=practiceClock;reset()}
  })
  pictureOnly(document.querySelector('canvas'),ranked,()=>{dirty=true})
  if(!ranked?.pending){
    if(new URLSearchParams(location.search).has('watch'))showReplay(true)
    else bed.start?.()
  }
  if(review)loop(performance.now())
  else requestAnimationFrame(loop)
}).catch(error=>{
  text('loader',/WebGL context/i.test(error?.message)?
    'Could not start WebGL 2. Check hardware acceleration.':'Could not load the gym. Reload to try again.')
  console.error(error)
})
