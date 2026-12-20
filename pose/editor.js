import {icon} from './icons.js'
import {makeControls} from './controls.js'
import {wardrobe} from './model.js'
import {initial, limits, valid, names, readDraft} from './poses.js'
import {studio} from './scene.js'

const $=id=>document.getElementById(id)
document.querySelectorAll('i[data-icon]').forEach(i=>i.innerHTML=icon(i.dataset.icon))
let mode=1, review
const modeText = [
  '',
  'Positive back angles round the spine. Negative angles arch it.',
  'Paired limbs move apart or together. The spine bends to either side.',
  'Rotate around each bone. Left and right limbs turn in opposite directions.'
]
function chooseMode(n){
  mode=n
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.mode===n))
  $('explain').textContent=modeText[n]
  $('dragHint').textContent=n===3?'Drag a dot left or right to twist':n===2?'Drag a dot to move sideways':'Drag a joint to pose'
  for(const ctl of Object.values(inputs))ctl.row.hidden=ctl.mode!==n
  scene?.setMode(n)
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>chooseMode(+b.dataset.mode))
const model=structuredClone(initial), saved={}, undo={}, redo={}
const inputs={}, tabs={}
let current='tuck', scene, timer, pending, project=false, ready=false
const equal=(a,b)=>Object.keys(limits).every(k=>a[k]===b[k])
const getPose=()=>model[current]
const changed=id=>!equal(model[id],saved[id]||initial[id])
function message(text) {
  clearTimeout(timer)
  $('message').textContent=text
  $('message').classList.add('visible')
  timer=setTimeout(()=>$('message').classList.remove('visible'),3300)
}
function highlight(id) {
  for(const [k,ctl] of Object.entries(inputs))ctl.row.classList.toggle('active',k===id)
}
function status(){
  $('undo').disabled=!undo[current].length
  $('redo').disabled=!redo[current].length
  for(const id in tabs)tabs[id].classList.toggle('unsaved',changed(id))
  $('status').textContent=changed(current)?'Unsaved changes':saved[current]?
    (project?'Saved in this project':'Saved in this browser'):(project?'Saves to the project folder':'Saves in this browser')
}
function paint(){
  $('title').textContent=names[current]
  for(const id in tabs)tabs[id].setAttribute('aria-pressed',id===current&&!review?.active())
  for(const [k,ctl] of Object.entries(inputs)){
    const v=getPose()[k], [lo,hi]=limits[k]
    ctl.range.value=v
    ctl.range.style.setProperty('--v',(v-lo)*100/(hi-lo)+'%')
    if(document.activeElement!==ctl.number)ctl.number.value=v
  }
  status()
  scene?.schedule()
}
function change(pose){
  if(!pending)pending={...getPose()}
  model[current]={...pose}
  paint()
}
function finish(){
  if(pending&&!equal(pending,getPose())){
    undo[current].push(pending)
    if(undo[current].length>100)undo[current].shift()
    redo[current].length=0
  }
  pending=null
  status()
}
function historyStep(from,to) {
  scene?.stopDrag()
  finish()
  if(!from[current].length)return
  to[current].push(getPose())
  model[current]=from[current].pop()
  paint()
}
function select(id) {
  review?.close()
  scene?.stopDrag()
  finish()
  current=id
  paint()
  scene?.fit()
}
for(const [k,name] of Object.entries(names)){
  const b=document.createElement('button')
  b.innerHTML=icon(k,20)+name
  b.onclick=()=>select(k)
  $('tabs').append(b)
  tabs[k]=b
  undo[k]=[];redo[k]=[]
}
makeControls({container:$('controls'),inputs,getPose,change,finish,getScene:()=>scene})
$('undo').onclick=()=>historyStep(undo,redo)
$('redo').onclick=()=>historyStep(redo,undo)
$('reset').onclick=()=>{change(initial[current]);finish();scene?.fit();message('Starting '+names[current].toLowerCase()+' restored. Undo to go back.')}
const storageKey=id=>'tramped.pose.v1.'+id
const draft=location.hash.startsWith('#poses?')?readDraft(location.hash.slice(7)):null
async function load(){
  if(location.protocol==='http:'&&location.hostname==='127.0.0.1'){
    try{
      const res=await fetch('/api/poses')
      if(!res.ok)throw new Error()
      const poses=await res.json()
      for(const id of Object.keys(names))if(valid(poses[id]))saved[id]=poses[id]
      project=true
    }catch{message('Project offline. Save will use this browser.')}
  }
  if(!project){
    for(const id of Object.keys(names)){
      try{
        const data=JSON.parse(localStorage.getItem(storageKey(id)))
        if(valid(data))saved[id]=data
      }catch{}
    }
  }
  const canPreview=draft&&current==='tuck'&&!pending&&!changedSinceStart(draft.id)
  for(const id in saved)if(!changedSinceStart(id))model[id]={...saved[id]}
  ready=true
  if(canPreview){
    select(draft.id)
    change(draft.pose)
    finish()
    message('Draft loaded. Undo to compare with your previous pose.')
  }
  paint()
  scene?.fit()
}
function changedSinceStart(id){return !equal(initial[id],model[id])}
async function save(){
  if(!ready||$('save').disabled)return
  finish()
  const id=current,pose={...getPose()}
  $('save').disabled=true
  try{
    const body=JSON.stringify(pose)
    if(project){
      const res=await fetch('/api/poses/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body})
      if(!res.ok)throw new Error()
    }else localStorage.setItem(storageKey(id),body)
    saved[id]=pose
    if(draft?.id===id)history.replaceState(null,'','#poses')
    message(names[id]+(project?' saved to design/poses/'+id+'.json':' saved in this browser'))
    status()
  }catch{message('Save failed. Use Export to keep a copy of your poses.')}
  finally{$('save').disabled=false}
}
$('save').onclick=save
$('export').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,units:'degrees',poses:model},null,2)+'\n'],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url;a.download='tramped-poses.json';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}
$('import').onclick=()=>$('file').click()
$('file').onchange=async()=>{
  const file=$('file').files[0]
  if(!file)return
  const originalId=current
  try{
    if(file.size>32000)throw new Error()
    const data=JSON.parse(await file.text())
    const single=valid(data)
    const next=single?{[originalId]:data}:data.poses
    const list=single?[originalId]:Object.keys(names)
    if(!single&&(data.version!==1||!list.every(id=>valid(next[id]))))throw new Error()
    for(const id of list){
      select(id)
      change(next[id])
      finish()
    }
    select(originalId)
    message(single?'Imported for '+names[current]+'. Save to keep it.':'Imported all shapes. Save each one to keep your changes.')
  }catch{message('Choose a Tramped pose file with valid angles.')}
  $('file').value=''
}
window.addEventListener('beforeunload',e=>{
  if(Object.keys(names).some(changed)){e.preventDefault();e.returnValue=''}
})
window.addEventListener('keydown',e=>{
  if(e.target.type==='number')return
  if(review?.active()){if(e.key==='f'&&!e.metaKey&&!e.ctrlKey)scene.fit();return}
  const k=e.key.toLowerCase()
  if(e.metaKey||e.ctrlKey){
    if(k==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
    if(k==='s'){e.preventDefault();save()}
  }else if(!e.altKey){
    if(k==='j')scene?.toggle()
    if(k==='f')scene?.fit()
  }
})
paint()
try{
  scene=studio({getPose,change,finish,highlight,message,chooseMode})
  review=wardrobe(scene,()=>{
    scene.stopDrag()
    finish()
    for(const b of Object.values(tabs))b.setAttribute('aria-pressed','false')
  })
  if(location.hash!=='#poses'&&!draft)review.preview()
}
catch(error){$('failure').hidden=false;console.error(error)}
load()
