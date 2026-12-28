// One magnification per sport. Keep this separate from C's camera
// presets and from the render resolution, including in picture-only mode.
export function cameraZoom(canvas,sport,redraw){
  const key='tramped.zoom.'+sport
  const group=document.createElement('div')
  group.className='camera-zoom'
  group.setAttribute('role','group')
  group.setAttribute('aria-label','Camera zoom')
  group.innerHTML=`
    <button type="button" aria-label="Zoom out" title="Zoom out (−)">−</button>
    <button type="button" title="Reset zoom to 1×" aria-live="polite"></button>
    <button type="button" aria-label="Zoom in" title="Zoom in (+)">+</button>`
  document.getElementById('camera').after(group)
  const [less,reset,more]=group.children
  const min=7,max=20
  let level=10
  try{
    const saved=Number(localStorage.getItem(key))
    if(Number.isInteger(saved)&&saved>=min&&saved<=max)level=saved
  }catch{/* Storage is optional offline. */}
  function show(){
    canvas.magnification=level/10
    reset.textContent=canvas.magnification+'×'
    reset.setAttribute('aria-label','Reset zoom, current zoom '+reset.textContent)
    less.disabled=level===min
    more.disabled=level===max
  }
  function set(value){
    const next=Math.max(min,Math.min(max,value))
    if(next===level)return
    level=next
    show()
    try{localStorage.setItem(key,String(level))}catch{/* Apply to this page. */}
    redraw()
  }
  show()
  group.onclick=e=>{
    if(e.target.tagName!=='BUTTON')return
    // Let Space jump again after a mouse or touch adjustment.
    if(e.detail)e.target.blur()
    set(e.target===reset?10:level+(e.target===more?1:-1))
  }
  const modified=e=>e.ctrlKey||e.metaKey||e.altKey
  addEventListener('keydown',e=>{
    if(modified(e)||e.defaultPrevented||e.isComposing)return
    const step=e.key==='+'||e.key==='='?1:e.key==='-'?-1:0
    if(!step||document.querySelector('dialog[open]')||e.target.isContentEditable)return
    e.preventDefault()
    set(level+step)
  })
  // Accumulate the small deltas from a trackpad. One wheel notch is
  // one step even on devices that report hundreds of pixels per notch.
  let travel=0,last=0
  canvas.addEventListener('wheel',e=>{
    if(modified(e)||!e.deltaY||document.querySelector('dialog[open]'))return
    e.preventDefault()
    if(e.timeStamp-last>180||travel*e.deltaY<0)travel=0
    last=e.timeStamp
    travel+=e.deltaMode?Math.sign(e.deltaY)*50:e.deltaY
    if(Math.abs(travel)>=50){
      set(level-Math.sign(travel))
      travel=0
    }
  },{passive:false})
}
