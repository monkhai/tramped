import {studio} from '../pose/scene.js'
import {names as shapes,limits} from '../pose/poses.js'
import {makeControls} from '../pose/controls.js'
import {loadDetail} from '../pose/textile.js'
import {validKit} from '../pose/leotard.js'
import card from '../design/concepts/character-card.png'
import {ids,isTakeoff,sample,fps} from './motion.js'
import {holdFrames,holdRange,setHold,setTakeoffAngle} from './takeoff.js'
import {keyFrames,place,remove,move,bake,minLength,retime,retimeFrame,unpack} from './clips.js'
import {loadSession,writeClip} from './session.js'
import {motionView} from './preview.js'
import {shoulderCurve} from './shoulder-curve.js'
import {icon} from './icons.js'

const $=id=>document.getElementById(id)
const press=(button,value)=>button.setAttribute('aria-pressed',String(value))
const pressed=button=>button.getAttribute('aria-pressed')==='true'
const clamp=(x,min,max)=>Math.max(min,Math.min(max,Math.round(x)))
const names={...shapes,takeoff:'Takeoff'}
const name=id=>id.split('-').map(k=>names[k]).join(' → ')
const label=id=>id.split('-').map(k=>'<b>'+icon(k,19)+names[k]+'</b>').join(icon('arrow',16))
const round=value=>Math.round(value*10)/10
const inputs={},choices={},track=$('track')
const curve=shoulderCurve($('curve'))
let timer,scene,state,project,preview,pose,mode=1,clipboard=null,drag=null
let playing=false,animation=0,loop=true,origin=0,firstPlay=true,thumbnails=0,tileCount=0
const id=()=>state.current
const clip=()=>state.clips[id()]
const time=()=>state.times[id()]
const setTime=t=>{state.times[id()]=clamp(t,0,clip().frames)}
const percent=f=>(f/clip().frames*100)+'%'
const buttons=document.querySelectorAll('[data-mode]')
const hint=['','Drag a joint to bend','Drag sideways','Drag left or right to twist']
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
function message(text){
  clearTimeout(timer)
  $('message').textContent=text
  $('message').classList.add('visible')
  timer=setTimeout(()=>$('message').classList.remove('visible'),3300)
}
function chooseMode(n){
  pause()
  mode=n
  for(const b of buttons)press(b,Number(b.dataset.mode)===n)
  for(const item of Object.values(inputs))item.row.hidden=item.mode!==n
  if(isTakeoff(id()))showTakeoff()
  scene?.setMode(n)
  paint()
}
function helpText(){
  const endpoint=time()===0||time()===clip().frames
  $('hint').textContent=pressed($('joints'))?hint[mode]:'Drag to orbit'
  $('explain').textContent=endpoint?'This end pose belongs to this transition. Edits leave Pose Studio unchanged.':
    mode===2?'Rotate paired limbs outward or inward. Each side mirrors the other.':
    mode===3?'Turn both limbs around their length, or rotate a section of the spine.':
    !clip().keys[time()]?'Adjust a joint to add a keyframe here. Nearby frames will follow the change.':
    keyFrames(clip()).length===clip().frames+1?'Every frame has its own pose. Edits affect only this frame.':
    'Adjust a joint here or drag a diamond on the timeline to change its timing.'
}
function status(){
  $('undo').disabled=!state.undo[id()].length
  $('redo').disabled=!state.redo[id()].length
  const dirty=state.dirty(id())
  for(const k of ids)choices[k].classList.toggle('unsaved',state.dirty(k))
  $('status').classList.toggle('dirty',dirty)
  const others=ids.filter(k=>k!==id()&&state.dirty(k)).length
  const place=project?'project':'browser'
  $('status').textContent=dirty?'Unsaved changes':others?others+' other unsaved transition'+(others===1?'':'s'):
    state.saved[id()]?'Saved in this '+place:'Starting motion · Saves to this '+place
}
const takeoffAxes=[
  ['shoulder','Arm lift','180° points overhead. 90° points forward.'],
  ['spread','Arm spread','Use a positive angle for a wider V.'],
  ['shoulderTwist','Arm twist','Rotate the upper arms around their length.']
]
function showTakeoff(){
  const [min,max]=holdRange(clip())
  $('hold').min=min
  $('hold').max=max
  $('hold').value=holdFrames(clip())
  const [joint,label,help]=takeoffAxes[mode-1]
  const field=$('lift')
  field.min=limits[joint][0];field.max=limits[joint][1]
  field.value=round(clip().keys[0][joint])
  field.setAttribute('aria-label',label+' at takeoff in degrees')
  $('liftLabel').textContent=label
  $('liftLabel').parentElement.title='Adjust both arms from takeoff through the sweep. '+help
}
function drawRail(){
  const length=clip().frames
  if(isTakeoff(id()))showTakeoff()
  const panel=$('timeline')
  const width=panel.clientWidth-2*parseFloat(getComputedStyle(panel).paddingLeft)
  tileCount=Math.min(length+1,Math.max(4,Math.min(13,Math.round(width/88))))
  // Keep thumbnail centers, tick labels, the cursor and hit testing aligned.
  track.style.setProperty('--inset',width/(tileCount*2)+'px')
  const spacing=(track.clientWidth||700)/length
  const every=[1,2,3,4,5,10,15,20,30,60].find(n=>n*spacing>=30)||60
  const ticks=document.createDocumentFragment()
  for(let f=0;f<=length;f++){
    const tick=document.createElement('span')
    tick.style.left=percent(f)
    if(f===length||(f%every===0&&(length-f)*spacing>21))tick.textContent=f
    ticks.append(tick)
  }
  $('ticks').replaceChildren(ticks)
  $('keyrail').style.setProperty('--hit',Math.min(22,spacing)+'px')
  $('keyrail').style.setProperty('--dia',Math.min(9,Math.max(2,spacing*.56))+'px')
  $('keyrail').replaceChildren(...keyFrames(clip()).map(f=>{
    const mark=document.createElement('span')
    mark.style.left=percent(f);mark.dataset.key=f
    mark.title='Frame '+f+(f&&f<length?' · Drag to retime':' · End pose')
    return mark
  }))
  track.setAttribute('aria-valuemax',length)
  $('frame').max=length
  $('last').textContent=length
  $('duration').min=minLength(clip())
  $('duration').value=length
  $('seconds').textContent=(length/fps).toFixed(3)+' s · 60 fps'
  const count=keyFrames(clip()).length
  $('summary').textContent=count+' keyframes'
  $('bake').disabled=count===length+1
}
function filmstrip(){
  cancelAnimationFrame(thumbnails)
  thumbnails=requestAnimationFrame(()=>{preview.filmstrip(tileCount);scene?.schedule()})
}
function paint(){
  const f=time(),c=clip()
  pose=sample(c,f)
  const keyed=Object.hasOwn(c.keys,f),end=f===0||f===c.frames
  $('title').textContent='Frame '+f
  $('kind').textContent=end?names[id().split('-')[f===0?0:1]]:isTakeoff(id())&&f<=holdFrames(c)?'Hold':keyed?'Keyframe':'In-between'
  $('kind').classList.toggle('keyed',keyed)
  if(!$('curve').hidden){
    curve.draw(c,f,pose.shoulder,!!drag?.point)
    $('angle').textContent=round(pose.shoulder)+'°'
  }
  $('frame').value=f
  $('cursor').style.left=percent(f)
  track.setAttribute('aria-valuenow',f)
  track.setAttribute('aria-valuetext','Frame '+f+' of '+c.frames)
  for(const dot of $('keyrail').children)dot.classList.toggle('active',+dot.dataset.key===f)
  $('prev').disabled=$('prevKey').disabled=f===0
  $('next').disabled=$('nextKey').disabled=f===c.frames
  $('key').disabled=end
  const kind=end?'diamond':keyed?'remove':'add'
  if($('key').dataset.kind!==kind){
    $('key').dataset.kind=kind
    $('key').innerHTML=icon(kind,15)+(end?'End pose':keyed?'Remove key':'Add keyframe')
  }
  for(const [k,item] of Object.entries(inputs)){
    if(item.mode!==mode)continue
    const v=round(pose[k])
    item.range.value=v
    item.range.style.setProperty('--v',(v-item.range.min)*100/(item.range.max-item.range.min)+'%')
    if(document.activeElement!==item.number)item.number.value=v
  }
  helpText()
  scene?.schedule()
}
function refresh(){
  drawRail();paint();status();filmstrip()
}
function finish(){
  if(state.finish()){drawRail();paint();filmstrip()}
  status()
  scene?.schedule()
}
function change(nextPose){
  pause()
  firstPlay=false
  const keyed=!!clip().keys[time()]
  const full={...nextPose}
  // Solving a drag works in tenths of a degree. Preserve the exact values
  // of unrelated interpolated joints when the pointer moves just one limb.
  for(const k in full)if(round(pose[k])===full[k])full[k]=pose[k]
  state.change(place(clip(),time(),full))
  if(!keyed)drawRail()
  paint()
  $('status').textContent='Unsaved changes';$('status').classList.add('dirty')
}
function stopEdit(){
  pause()
  scene?.stopDrag()
  if(state.editing)finish()
}
function commit(next,f=time()){
  stopEdit()
  state.change(next,f);state.finish()
  firstPlay=false
  refresh()
}
function history(redo){
  stopEdit()
  if(redo)state.redoEdit();else state.undoEdit()
  refresh()
}
function seek(f){
  stopEdit();setTime(f);firstPlay=false;paint()
}
function hop(direction){
  const frames=keyFrames(clip())
  const frame=direction>0?frames.find(f=>f>time()):frames.reverse().find(f=>f<time())
  if(frame!==undefined)seek(frame)
}
function setPlaying(value){
  playing=value
  document.body.classList.toggle('playing',value)
  const action=value?'Pause':'Play'
  $('play').innerHTML=icon(action.toLowerCase(),18)
  $('play').title=action+' (Space)'
  $('play').setAttribute('aria-label',action)
  scene?.schedule()
}
function pause(){
  if(!playing)return
  cancelAnimationFrame(animation)
  setPlaying(false)
  paint()
}
function tick(now){
  if(!playing)return
  const duration=clip().frames
  const speed=+$('speed').value
  const t=Math.max(0,(now-origin)*fps*speed/1000)
  const next=Math.min(duration,Math.floor(t))
  if(next!==time()){setTime(next);paint()}
  if(t>=duration&&!loop){pause();return}
  if(t>=duration+speed*fps*.32){
    // Brief holds let the viewer see both endpoint shapes between loops.
    origin=now+175;setTime(0);paint()
  }
  animation=requestAnimationFrame(tick)
}
function play(){
  if(playing){pause();return}
  stopEdit()
  if(firstPlay||time()===clip().frames)setTime(0)
  firstPlay=false
  origin=performance.now()-time()/fps*1000/+$('speed').value
  setPlaying(true);paint()
  animation=requestAnimationFrame(tick)
}
function toggleKey(){
  if($('key').disabled)return
  const f=time()
  commit(clip().keys[f]?remove(clip(),f):place(clip(),f,pose))
}
function closeMenu(){
  $('choices').hidden=true;$('choose').setAttribute('aria-expanded','false')
}
function switchTo(k){
  stopEdit()
  closeMenu()
  state.choose(k)
  firstPlay=true
  $('current').innerHTML=label(k)
  $('choose').setAttribute('aria-label','Choose transition, '+name(k))
  const takeoff=isTakeoff(k),target=k.split('-')[1]
  $('takeoff').hidden=!takeoff
  $('explain').hidden=takeoff
  const arms=inputs.shoulder.row.parentNode
  if(takeoff)$('controls').prepend(arms)
  else $('controls').append(arms)
  $('controls').scrollTop=0
  const reverse=takeoff?target+'-straight':k.split('-').reverse().join('-')
  $('reverse').hidden=!ids.includes(reverse)
  if(!$('reverse').hidden){
    $('reverse').title='Switch to '+name(reverse)
    $('reverse').setAttribute('aria-label',$('reverse').title)
    $('reverse').onclick=()=>switchTo(reverse)
  }
  for(const other of ids)press(choices[other],other===k)
  historyUrl(k)
  refresh()
  scene?.fit()
}
function historyUrl(k){
  try{window.history.replaceState(null,'','#'+k)}catch{}
}
function setupTakeoff(){
  const lift=$('lift'),hold=$('hold')
  for(const field of [lift,hold]){
    field.onfocus=()=>{pause();field.select()}
    field.onkeydown=e=>{
      if(e.key==='Escape')showTakeoff()
      if(['Enter','Escape'].includes(e.key))field.blur()
    }
    field.onchange=()=>{
      const v=field.valueAsNumber
      if(!Number.isFinite(v)||v<+field.min||v>+field.max||field===hold&&!Number.isInteger(v)){
        message('Use '+field.min+' to '+field.max+(field===lift?' degrees.':' whole frames.'))
        drawRail()
        return
      }
      if(field===lift)commit(setTakeoffAngle(clip(),takeoffAxes[mode-1][0],round(v)),0)
      else commit(setHold(clip(),v),v)
    }
  }
}
function setupTimeline(){
  $('prev').onclick=()=>seek(time()-1)
  $('next').onclick=()=>seek(time()+1)
  $('prevKey').onclick=()=>hop(-1)
  $('nextKey').onclick=()=>hop(1)
  $('play').onclick=play
  $('speed').onchange=()=>{if(playing)origin=performance.now()-time()/fps*1000/+$('speed').value}
  $('loop').onclick=()=>{loop=!loop;press($('loop'),loop)}
  $('frame').onchange=()=>{
    const v=$('frame').valueAsNumber
    seek(Number.isFinite(v)?v:time())
  }
  $('duration').onchange=()=>{
    const length=$('duration').valueAsNumber
    const next=retime(clip(),length)
    if(next===clip()&&length!==clip().frames)message('Use '+minLength(clip())+' to 180 frames so every key has a place.')
    commit(next,retimeFrame(clip(),next,time()))
  }
  for(const field of [$('frame'),$('duration')]){
    field.onfocus=()=>{pause();field.select()}
    field.onkeydown=e=>{
      if(e.key==='Escape')field.value=field===$('frame')?time():clip().frames
      if(['Enter','Escape'].includes(e.key))field.blur()
    }
  }
  $('key').onclick=toggleKey
  $('showCurve').onclick=()=>{
    stopEdit()
    const show=$('curve').hidden
    press($('showCurve'),show)
    $('curve').hidden=!show
    $('strip').hidden=show
    $('timeline').classList.toggle('graph',show)
    refresh()
  }
  $('copy').onclick=()=>{pause();clipboard={...pose};$('paste').disabled=false;message('Copied the pose at frame '+time()+'.')}
  $('paste').onclick=()=>{if(clipboard)commit(place(clip(),time(),clipboard))}
  $('bake').onclick=()=>{
    commit(bake(clip()))
    message('Each frame is now independent. Undo to return to smooth in-betweens.')
  }
  const frameAt=e=>{
    const rect=track.getBoundingClientRect()
    return clamp((e.clientX-rect.left)*clip().frames/rect.width,0,clip().frames)
  }
  track.onpointerdown=e=>{
    if(e.button!==0||drag)return
    stopEdit()
    const point=e.target===$('curve')?curve.hit(e):null
    const f=point?.f??(e.target.dataset.key!==undefined?+e.target.dataset.key:null)
    seek(f??frameAt(e))
    track.setPointerCapture(e.pointerId)
    const keys=keyFrames(clip()),i=keys.indexOf(f)
    drag={pointer:e.pointerId,key:i>0&&i<keys.length-1?f:null,clip:clip(),min:keys[i-1]+1,max:keys[i+1]-1,start:e.clientX,point,y:e.clientY}
  }
  track.onpointermove=e=>{
    if(!drag||drag.pointer!==e.pointerId)return
    if(drag.point){
      const shoulder=curve.angle(drag.point.value,e.clientY-drag.y)
      if(shoulder!==pose.shoulder)change({...pose,shoulder})
    }else if(drag.key===null){
      const f=frameAt(e)
      if(f!==time()){setTime(f);paint()}
    }else{
      const wanted=drag.key+(e.clientX-drag.start)*clip().frames/track.clientWidth
      const f=clamp(wanted,drag.min,drag.max)
      if(f===time())return
      state.change(move(drag.clip,drag.key,f),f)
      drawRail();paint()
    }
  }
  track.onlostpointercapture=track.onpointerup=track.onpointercancel=e=>{
    if(!drag||drag.pointer!==e.pointerId)return
    drag=null;finish()
  }
  new ResizeObserver(()=>{drawRail();paint();filmstrip()}).observe($('timeline'))
}
async function save(){
  if($('save').disabled)return
  stopEdit()
  const target=clip()
  $('save').disabled=true
  try{
    await writeClip(target,project)
    state.markSaved(target)
    status()
    message(name(target.id)+' saved '+(project?'in the project.':'in this browser.'))
  }catch{message('Could not save. Use Export to keep a backup.')}
  finally{$('save').disabled=false}
}
function files(){
  $('save').onclick=save
  $('export').onclick=()=>{
    stopEdit()
    const blob=new Blob([JSON.stringify(state.exportAll(),null,2)+'\n'],{type:'application/json'})
    const a=document.createElement('a')
    a.download='tramped-transitions.json';a.href=URL.createObjectURL(blob);a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  }
  $('import').onclick=()=>{stopEdit();$('file').click()}
  $('file').onchange=async()=>{
    const file=$('file').files[0]
    if(!file)return
    try{
      if(file.size>3000000)throw new Error()
      const clips=unpack(JSON.parse(await file.text()))
      if(!clips)throw new Error()
      stopEdit()
      state.importClips(clips);switchTo(id())
      message('Imported. Save each transition you want to keep. Undo works separately for each one.')
    }catch{message('Choose a valid Tramped transition or an exported transition set.')}
    finally{$('file').value=''}
  }
  window.addEventListener('beforeunload',e=>{
    if(ids.some(state.dirty)){e.preventDefault();e.returnValue=''}
  })
}
function keyboard(e){
  if($('shortcuts').open||e.target.type==='number'||e.target.tagName==='SELECT'||e.altKey)return
  const k=e.key.toLowerCase(),command=e.metaKey||e.ctrlKey
  if(!command&&e.target.type==='range'&&['arrowleft','arrowright','arrowup','arrowdown','home','end'].includes(k))return
  if(command){
    if(k==='z')history(e.shiftKey)
    else if(k==='s')save()
    else if(k==='c')$('copy').click()
    else if(k==='v'&&clipboard)$('paste').click()
    else return
  }else if(k==='arrowleft'||k==='arrowright'){
    const direction=k==='arrowright'?1:-1
    if(e.shiftKey)hop(direction);else seek(time()+direction)
  }else if(k==='home'||k==='end')seek(k==='home'?0:clip().frames)
  else if(k==='escape')closeMenu()
  else if(k===' '){if(!e.repeat)play()}
  else if(k==='delete'||k==='backspace'){if(clip().keys[time()])toggleKey()}
  else if(['j','f','k','l','g','?'].includes(k)){
    if(!e.repeat)$({j:'joints',f:'fit',k:'key',l:'loop',g:'ghost','?':'help'}[k]).click()
  }else return
  e.preventDefault()
}
async function start(){
  ;({state,project}=await loadSession())
  if(!project&&location.protocol==='http:')message('Project unavailable. Saves will stay in this browser.')
  const hash=location.hash.slice(1)
  if(ids.includes(hash))state.choose(hash)
  pose=sample(clip(),time())
  for(const takeoff of [true,false]){
    const group=document.createElement('small')
    group.textContent=takeoff?'From the trampoline':'In flight'
    $('choices').append(group)
    for(const k of ids.filter(k=>isTakeoff(k)===takeoff)){
      const b=document.createElement('button')
      b.innerHTML=label(k)+'<span></span>'
      b.setAttribute('aria-label',name(k))
      b.onclick=()=>switchTo(k)
      $('choices').append(b);choices[k]=b
    }
  }
  $('choose').onclick=()=>{
    if(!$('choices').hidden){closeMenu();return}
    pause()
    for(const k of ids)choices[k].querySelector('span').textContent=state.clips[k].frames+' f'
    $('choices').hidden=false;$('choose').setAttribute('aria-expanded','true')
  }
  document.addEventListener('pointerdown',e=>{if(!$('picker').contains(e.target))closeMenu()})
  $('undo').onclick=()=>history(false)
  $('redo').onclick=()=>history(true)
  $('reset').onclick=()=>{
    commit(state.defaults[id()],0)
    message('Starting motion restored. Undo to go back.')
  }
  $('help').onclick=()=>{pause();$('shortcuts').showModal()}
  $('dismiss').onclick=()=>$('shortcuts').close()
  const highlight=key=>{for(const [k,v] of Object.entries(inputs))v.row.classList.toggle('active',k===key)}
  const callbacks={getPose:()=>pose,change,finish,highlight,message,chooseMode}
  makeControls({...callbacks,inputs,getScene:()=>scene,container:$('controls'),begin:pause})
  for(const b of buttons)b.onclick=()=>chooseMode(+b.dataset.mode)
  preview=motionView({clip,time,pause,busy:()=>playing||state.editing||!!drag,ghost:$('ghosts'),strip:$('strip')})
  try{
    scene=studio({...callbacks,motion:preview})
    loadDetail(card,()=>{filmstrip();scene.schedule()})
    try{
      const kit=JSON.parse(localStorage.getItem('tramped.kit.v1'))
      if(validKit(kit))scene.dress(kit)
    }catch{}
  }catch(error){$('failure').hidden=false;console.error(error)}
  $('joints').addEventListener('click',()=>{pause();helpText()})
  $('ghost').onclick=()=>{
    pause()
    const enabled=!pressed($('ghost'))
    press($('ghost'),enabled);preview.setGhost(enabled)
    $('ghostHint').hidden=!enabled
    scene?.schedule()
  }
  setupTimeline();setupTakeoff();files();switchTo(id())
  window.addEventListener('hashchange',()=>{
    const next=location.hash.slice(1)
    if(ids.includes(next)&&next!==id())switchTo(next)
  })
  window.addEventListener('keydown',keyboard)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
}
start()
