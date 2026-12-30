import {cameraZoom} from './film/zoom.js'
import {fixedView,followView,frameCamera,frameSpan} from './film/practice-camera.js'

const key='tramped.camera.v1'
const fields={
  height:['Height',0,8,.1],
  bias:['Vertical offset',-1,1,.1],
  distance:['Distance',5,15,.1],
  offset:['Side offset',-3,3,.1],
  top:['Top margin',0,30,1],
  bottom:['Bottom margin',0,30,1]
}
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
const $=id=>document.getElementById(id)

function restore(defaults,saved){
  const view={...defaults}
  for(const name in view){
    const value=saved?.[name]
    if(name==='mode'){
      if(defaults===followView&&value==='always')view.mode=value
    }else if(Number.isFinite(value)){
      const [,min,max]=fields[name]
      view[name]=clamp(value,min,max)
    }
  }
  return view
}

export function cameraControls(canvas,invalidate){
  const panel=$('cameraPanel'),button=$('camera'),guides=$('cameraGuides')
  const zoom=cameraZoom(canvas,'trampoline',invalidate)
  const presets=[fixedView,followView]
  let saved
  try{saved=JSON.parse(localStorage.getItem(key))}catch{/* Optional offline. */}
  const views=presets.map((preset,i)=>restore(preset,saved?.[i]))
  let index=0,drag
  const sliders={}
  for(const [name,[title,min,max,step]] of Object.entries(fields)){
    const row=document.createElement('label')
    row.innerHTML='<span>'+title+'</span><output></output><input type="range" name="'+name+'">'
    const input=row.querySelector('input')
    input.id='camera-'+name
    row.htmlFor=input.id
    Object.assign(input,{min,max,step})
    input.oninput=()=>update({[name]:input.valueAsNumber})
    // After dragging a slider, return the arrow keys to the game.
    input.onpointerup=()=>input.blur()
    sliders[name]=input
    $(name==='top'||name==='bottom'?'cameraMargins':'cameraPosition').append(row)
  }
  function show(){
    const view=views[index],follow=index===1,always=view.mode==='always'
    const name=follow?'Follow':'Fixed'
    button.setAttribute('aria-label','Camera settings, current view '+name)
    button.querySelector('span').textContent=name
    for(const b of panel.querySelectorAll('[data-camera]')){
      b.setAttribute('aria-pressed',String(b.dataset.camera===name))
    }
    for(const b of panel.querySelectorAll('[data-follow]')){
      b.setAttribute('aria-pressed',String(b.dataset.follow===view.mode))
    }
    $('cameraFollow').hidden=!follow
    $('cameraMargins').hidden=!follow||always
    guides.hidden=panel.hidden||!follow||always
    if(!guides.hidden){
      guides.style.top=view.top+'%'
      guides.style.bottom=view.bottom+'%'
    }
    for(const [field,input] of Object.entries(sliders)){
      const row=input.parentElement
      row.hidden=field==='bias'?!always:field==='height'&&always
      if(!(field in view)||row.hidden)continue
      input.value=view[field]
      const value=input.step==='1'?view[field]+'%':view[field].toFixed(1)+' m'
      row.querySelector('output').textContent=value
      input.setAttribute('aria-valuetext',value)
    }
    $('cameraHint').textContent=always?'Drag to move the gymnast in the frame.':'Drag the picture to move the camera.'
  }
  function update(values){
    const view=views[index]={...views[index],...values}
    // A changed setting is a cut for motion blur, even on an idle frame.
    canvas.frameCamera=(camera,state)=>frameCamera(camera,state,view)
    show()
    if(values)try{localStorage.setItem(key,JSON.stringify(views))}catch{/* This page only. */}
    invalidate()
  }
  function select(next){
    drag=null
    index=next
    zoom.select(index?'':'.fixed')
    update()
  }
  function setOpen(on){
    panel.hidden=!on
    button.setAttribute('aria-expanded',String(on))
    canvas.classList.toggle('positioning',on)
    drag=null
    show()
  }
  button.onclick=e=>{
    setOpen(panel.hidden)
    if(e.detail)button.blur()
    else if(!panel.hidden)$('closeCamera').focus()
  }
  panel.addEventListener('click',e=>{
    if(e.detail)e.target.closest('button')?.blur()
  })
  $('closeCamera').onclick=e=>{
    setOpen(false)
    if(!e.detail)button.focus()
  }
  $('resetCamera').onclick=()=>{
    zoom.reset()
    update(presets[index])
  }
  let copied
  $('copyCamera').onclick=async()=>{
    const view=views[index]
    const values=Object.entries(sliders).filter(([,input])=>input.offsetHeight)
      .map(([name,input])=>fields[name][0]+' '+input.getAttribute('aria-valuetext'))
    const mode={fixed:'Fixed',edges:'Follow at edges',always:'Follow always'}[view.mode]
    const text=[mode,...values,'Zoom '+canvas.magnification+'×'].join(' · ')
    try{
      await navigator.clipboard.writeText(text)
      $('copyCamera').textContent='Copied'
      clearTimeout(copied)
      copied=setTimeout(()=>{$('copyCamera').textContent='Copy settings'},1600)
    }catch{prompt('Copy your camera settings',text)}
  }
  for(const b of panel.querySelectorAll('[data-camera]'))b.onclick=()=>select(b.dataset.camera==='Fixed'?0:1)
  for(const b of panel.querySelectorAll('[data-follow]'))b.onclick=()=>{
    drag=null
    update({mode:b.dataset.follow})
  }
  canvas.addEventListener('pointerdown',e=>{
    if(panel.hidden||drag||e.button!==0)return
    const {width,height}=canvas.getBoundingClientRect(),view=views[index]
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,view,scale:frameSpan(view,width/height,canvas.magnification)/height}
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return
    const {view,scale,x,y}=drag
    const vertical=view.mode==='always'?'bias':'height'
    function move(name,pixels){
      const [,min,max]=fields[name]
      return clamp(Math.round((view[name]+pixels*scale)*10)/10,min,max)
    }
    update({offset:move('offset',x-e.clientX),[vertical]:move(vertical,e.clientY-y)})
  })
  canvas.addEventListener('lostpointercapture',e=>{if(drag?.id===e.pointerId)drag=null})
  select(0)
  return {get index(){return index},get open(){return !panel.hidden},toggle:()=>select(1-index),setOpen}
}
