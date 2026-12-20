const codes={left:'ArrowLeft',right:'ArrowRight',twist:'ArrowUp',tuck:'KeyS',pike:'KeyD',layout:'KeyF'}
const el=id=>root.getElementById(id)
const touches=new Map()
const key=(code,on)=>window.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',{code,cancelable:true}))
let auto=true
function change(id,next){
  const prev=touches.get(id)
  if(prev===next)return
  touches.delete(id)
  if(prev&&![...touches.values()].includes(prev)){
    el(prev).classList.remove('on')
    key(codes[prev],false)
  }
  if(next){
    touches.set(id,next)
    el(next).classList.add('on')
    key(codes[next],true)
  }
}
for(const name of Object.keys(codes)){
  const b=el(name)
  b.onpointerdown=e=>{
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    change(e.pointerId,name)
  }
  b.onpointermove=e=>{
    if(!touches.has(e.pointerId))return
    const next=root.elementFromPoint(e.clientX,e.clientY)?.closest('button')?.id
    if(codes[next]&&codes[name].startsWith('Key')===codes[next].startsWith('Key'))change(e.pointerId,next)
  }
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>change(e.pointerId)
}
function clearTouches(){for(const id of touches.keys())change(id)}
el('auto').onclick=()=>{
  auto=!auto
  el('auto').setAttribute('aria-pressed',String(auto))
  key('Space',auto)
}
el('reset').onclick=()=>{
  clearTouches()
  key('KeyR',true)
  key('KeyR',false)
  key('Space',auto)
}
function resume(){
  if(document.hidden)return
  if(document.querySelector('#menu').open){
    key('Escape',true)
    key('Escape',false)
  }
  if(auto)key('Space',true)
}
window.addEventListener('blur',clearTouches)
window.addEventListener('focus',resume)
document.addEventListener('visibilitychange',()=>document.hidden?clearTouches():resume())
const read=root.querySelector('.read')
const stat=id=>document.getElementById(id).textContent
read.firstElementChild.textContent='Loading'
function poll(){
  if(!stat('hint').startsWith('Loading')){
    if(stat('hint').startsWith('Could not')){
      read.firstElementChild.textContent=stat('hint')
      return
    }
    resume()
    setInterval(()=>{
      read.firstElementChild.textContent=stat('height')+' m'
      read.lastElementChild.textContent=stat('flipAngle')+' flip · '+stat('twistAngle')+' twist'
    },100)
  }else requestAnimationFrame(poll)
}
poll()
