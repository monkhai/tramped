import {atTime,simulate} from './solve.js'
import {clamp} from './motion.js'
import {chart,metrics} from './chart.js'
import {viewer} from './view.js'
import {summary,evidence} from './details.js'
import {choices,ranges,arrivals,arrival,limits,minHold,settings,labels,pretty,comparison,preset,comparisonUrl,experiments,description,csv} from './experiments.js'

const el=id=>document.getElementById(id)
const all=selector=>[...document.querySelectorAll(selector)]
const state=comparison(location.href,Object.keys(metrics))
const runs=[]
const play=el('play'), seek=el('seek'), measure=el('measure')
const render=viewer(el('stage'),el('actors'),el('readings'),el('motion'))
const draw=chart(el('curves'),seek,el('pointer'),el('values'))
let mark,playing=false,lastTime,playback,update
const fields=all('[data-field]')
for(const field of fields){
  const k=field.dataset.field
  const label=field.textContent
  if(choices[k]){
    const select=document.createElement('select')
    for(const value of choices[k]){
      select.add(new Option(pretty(k,value),value))
    }
    field.replaceChildren(document.createElement('label'))
    field.firstChild.append(label,select)
  }else{
    const [min,max,step]=ranges[k]
    const id=field.closest('details').id+'-'+k
    field.innerHTML=`<label for="${id}">${label}<output></output></label>
      <input type="range" id="${id}" min="${min}" max="${max}" step="${step}">`
  }
  field.querySelector('input,select').addEventListener('input',e=>{
    const next={...state.pair[1],[k]:e.target.value}
    if(k==='arms'&&next.arms!=='rest'&&next.middle==='hold')next.middle='straight'
    state.pair[1]=settings(next)
    stop()
    sync()
    // Coalesce drag events and always simulate the last requested pose.
    cancelAnimationFrame(update)
    update=requestAnimationFrame(()=>refresh(false))
  })
}
for(const [key,{name,incoming,lean}] of Object.entries(arrivals)){
  const b=document.createElement('button')
  b.type='button'
  b.dataset.entry=key
  b.textContent=name
  b.onclick=()=>{
    stop()
    state.pair[1]=settings({...state.pair[1],incoming,lean})
    sync()
    refresh(false)
  }
  el('arrivals').append(b)
}
for(const [id,{title:label}] of Object.entries(experiments)){
  const button=document.createElement('button')
  button.dataset.id=id
  button.textContent=label
  button.onclick=()=>loadPair(id)
  el('examples').append(button)
}
for(const item of all('details')){
  item.ontoggle=()=>{
    if(item.open)for(const other of all('details'))if(item!==other)other.open=false
  }
}
for(const [key,[name]] of Object.entries(metrics))measure.add(new Option(name,key))
measure.onchange=()=>{
  state.plot=measure.value
  if(state.plot==='torsoRate')state.view='side'
  sync()
  redraw()
}

function sync(){
  const [a,b]=state.pair
  for(const button of all('[data-entry]'))
    button.setAttribute('aria-pressed',arrival(b.incoming)===button.dataset.entry)
  for(const field of fields){
    const k=field.dataset.field
    field.classList.toggle('changed',a[k]!==b[k])
    const input=field.querySelector('input,select')
    if(k==='hold')input.min=minHold(b.arms)
    if(k==='incoming'||k==='lean'){
      const [lo,hi]=limits(k,b.incoming)
      input.min=lo
      input.max=hi
    }
    input.value=b[k]
    if(field.querySelector('output'))field.querySelector('output').value=pretty(k,b[k])
    field.hidden=(b.middle==='hold'&&['change','last','hold','sweep'].includes(k))
      ||(k==='sweep'&&b.arms==='rest')||(k==='hold'&&b.arms==='rest'&&b.last==='hold')
  }
  const message=b.arms==='rest'?'Arms follow the pose. Choose Tilt to move one arm up and the other down.':
    b.arms==='wrap'?'After the sweep both arms pull in, then spread again. The hold includes 840 ms of arm movement.':
    'One arm rises as the other drops. The sweep and return take 300 ms of the hold.'
  el('arm-note').textContent=b.middle==='hold'?'Select a middle pose for the arm movement.':message
  measure.value=state.plot
  el('zoom').setAttribute('aria-pressed',String(state.zoom))
  for(const k of ['id','view','speed'])for(const button of all('button[data-'+k+']'))
    button.setAttribute('aria-pressed',String(state[k])===button.dataset[k])
  const diff=Object.keys(b).filter(k=>a[k]!==b[k])
  el('changes').textContent=diff.length?diff.slice(0,2).map(k=>labels[k]+' · '+pretty(k,a[k])+' → '+pretty(k,b[k])).join('  /  ')+
    (diff.length>2?'  +'+(diff.length-2)+' more':''):'A and B match. Change a setting to compare.'
  el('pin').disabled=!diff.length
}

function paint(){
  const samples=runs.map(r=>atTime(r,state.time))
  mark(samples,state.time)
  el('time').value=(state.time<0?'−':'')+Math.abs(state.time/1000).toFixed(3)+' s'
  render(runs,samples,state.time,state.view,state.plot==='torsoRate')
}
function redraw(){
  mark=draw(runs,state.plot,state.zoom)
  state.time=clamp(state.time,+seek.min,+seek.max)
  const note=el('note')
  if(!note.classList.contains('warn')){
    note.textContent=state.plot==='torsoRate'?'The line joins hips and shoulders. Its speed is measured from the side. Gaps mean the line points toward the camera.':
      state.zoom?'Bed zoom shows the last contact and the first 150 ms of flight.':
      'Time is relative to toe-off. Drag the chart to inspect a moment.'
  }
  paint()
}
function refresh(both=true){
  cancelAnimationFrame(update)
  update=null
  if(both)runs[0]=simulate(state.pair[0])
  runs[1]=simulate(state.pair[1])
  all('.label').forEach((node,i)=>node.textContent=description(state.pair[i]))
  const b=runs[1]
  const ms=Math.round(b.launch.t*1000)
  const start=b.o.close-ms
  el('toe').value='Toe-off at '+ms+' ms · Rise '+b.peak.toFixed(2)+' m. First shape starts '+
    (start?Math.abs(start)+' ms '+(start<0?'before':'after'):'at')+' toe-off.'
  const offAxis=runs.some(r=>r.frames.some(f=>Math.abs(f.tilt)>55))
  const moves=b.o.arms!=='rest'||b.o.last!=='hold'
  const finish=b.o.change+b.o.duration+(moves?b.o.hold:0)+(b.o.last!=='hold'?b.o.duration:0)
  const short=b.o.middle!=='hold'&&finish>b.end.ms
  el('note').classList.toggle('warn',offAxis||short)
  if(offAxis||short)el('note').textContent=offAxis?'Large tilt can mix the flip and twist readings. Check the 3D view.':
    'B reaches the bed before the movement finishes.'
  redraw()
}
function loadPair(id){
  stop()
  const {time,group,plot}=experiments[id]
  Object.assign(state,{id,time,plot,pair:preset(id),zoom:false})
  el(group).open=true
  sync()
  refresh()
}
function stop(){
  playing=false
  cancelAnimationFrame(playback)
  play.setAttribute('aria-pressed','false')
  play.setAttribute('aria-label','Play')
}
function animate(now){
  if(!playing)return
  state.time=Math.min(+seek.max,state.time+(now-lastTime)*state.speed)
  lastTime=now
  paint()
  if(state.time>=+seek.max)stop()
  else playback=requestAnimationFrame(animate)
}
function toggle(){
  if(playing)return stop()
  if(state.time>=+seek.max)state.time=+seek.min
  play.setAttribute('aria-pressed','true')
  play.setAttribute('aria-label','Pause')
  playing=true
  lastTime=performance.now()
  playback=requestAnimationFrame(animate)
}
function jump(ms){
  stop()
  state.time=clamp(ms,+seek.min,+seek.max)
  paint()
}
seek.oninput=()=>jump(+seek.value)
play.onclick=toggle
el('begin').onclick=()=>jump(+seek.min)
el('zoom').onclick=()=>{
  stop()
  state.zoom=!state.zoom
  if(state.zoom&&state.time>150)state.time=0
  sync()
  refresh()
}
el('zero').onclick=()=>jump(0)
el('pin').onclick=()=>{
  stop()
  state.pair[0]={...state.pair[1]}
  sync()
  refresh()
}
el('reset').onclick=()=>loadPair(state.id)
for(const b of all('[data-view]'))b.onclick=()=>{state.view=b.dataset.view;sync();paint()}
for(const b of all('[data-speed]'))b.onclick=()=>{state.speed=+b.dataset.speed;sync()}
document.addEventListener('keydown',e=>{
  if(el('dialog').open || e.altKey || e.metaKey || e.ctrlKey)return
  if(e.code==='Space'&&!e.target.closest('button,summary,select')){
    e.preventDefault()
    if(!e.repeat)toggle()
  }
  if(e.target.matches('input,select,button'))return
  if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
    e.preventDefault()
    jump(state.time+(e.code==='ArrowLeft'?-5:5))
  }
})
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
function show(heading,html){
  stop()
  el('dialog-title').textContent=heading
  el('body').innerHTML=html
  el('body').scrollTop=0
  el('dialog').showModal()
}
el('close').onclick=()=>el('dialog').close()
el('evidence').onclick=()=>{
  show('Data & method',evidence())
  el('fit').onclick=()=>{el('dialog').close();loadPair('depth')}
}
el('summary').onclick=()=>{
  if(update!=null)refresh(false)
  show('Compare results',summary(runs))
}
el('save').onclick=()=>{
  if(update!=null)refresh(false)
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([csv(runs)],{type:'text/csv'}))
  link.download='rotation-'+state.id+'.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
let timer
el('copy').onclick=async()=>{
  const url=comparisonUrl(location.href,state)
  try{
    await navigator.clipboard.writeText(url)
    clearTimeout(timer)
    el('status').textContent='Comparison link copied'
    timer=setTimeout(()=>el('status').textContent='',2200)
  }catch{
    show('Copy comparison link','<p>Copy this link to restore both trials.</p><input id="url" readonly>')
    el('url').value=url
    el('url').select()
  }
}
function restore(){
  stop()
  if(el('dialog').open)el('dialog').close()
  el(experiments[state.id].group).open=true
  sync()
  refresh()
}
window.addEventListener('hashchange',()=>{
  Object.assign(state,comparison(location.href,Object.keys(metrics)))
  restore()
})
restore()
const observer=new ResizeObserver(redraw)
observer.observe(el('stage'))
observer.observe(el('chart'))
