import {turntable} from '../visuals/turntable.js'
import {appearance} from '../visuals/appearance.js'
import {arenas,arenaById,gym} from '../arenas/catalog.js'
import {kitCredit} from '../arenas/finals.js'
import {leotardArt} from '../arenas/leotards.js'

const el=id=>document.getElementById(id)
const canvas=el('model'),rack=document.querySelector('.kits')
const athletes={female:el('women'),male:el('men')}
// Keep the review selection on Back, independently of Home and ranked play.
const saved=history.state,params=new URLSearchParams(location.search)
let female=(saved?.athlete??params.get('athlete'))!=='male'
let kit=arenaById(saved?.kit??params.get('leotard')??'pamplona-2025')
let detail=saved?.detail??true,angle=saved?.angle??90
let view,pointer,queued=false

const buttons=arenas.map(entry=>{
  const button=document.createElement('button')
  const swatch=document.createElement('canvas')
  swatch.width=176;swatch.height=220
  button.append(swatch)
  button.onclick=()=>choose(entry)
  rack.append(button)
  return button
})
function swatches(){
  for(const [who,button] of Object.entries(athletes))
    button.setAttribute('aria-pressed',female===(who==='female'))
  arenas.forEach((entry,i)=>{
    const button=buttons[i]
    leotardArt(button.firstChild,entry,true,female)
    const label=entry===gym?gym.city:entry.city+' '+entry.year+' · '+kitCredit(entry,female)
    button.title=label
    button.setAttribute('aria-label',label)
  })
}
function choose(entry){
  kit=entry
  const i=arenas.indexOf(kit)
  el('counter').textContent=String(i+1).padStart(2,'0')+' / '+arenas.length
  el('series').textContent=entry.series??'Free play'
  el('title').textContent=entry.city
  el('year').textContent=entry.year??''
  el('credit').textContent=entry===gym?'Tramped training kit':'Kit reference · '+kitCredit(entry,female)
  buttons.forEach((b,j)=>{
    b.setAttribute('aria-pressed',i===j)
    b.tabIndex=i===j?0:-1
  })
  const athlete=female?'female':'male'
  // An explicit gym choice must also override a previous local kit.
  const choice=new URLSearchParams({arena:kit.id,athlete,leotard:kit.id})
  el('trampoline').href='games/index.html?'+choice
  el('dmt').href='games/dmt/index.html?'+choice
  view?.dress(kit)
  request()
}
rack.onkeydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return
  const i=arenas.indexOf(kit),n=arenas.length
  const keys={ArrowLeft:i-1,ArrowRight:i+1,ArrowUp:i-7,ArrowDown:i+7,Home:0,End:n-1}
  if(!Object.hasOwn(keys,e.key))return
  e.preventDefault()
  const j=(keys[e.key]+n)%n
  choose(arenas[j])
  buttons[j].focus()
}
function request(){
  if(!queued&&view){
    queued=true
    requestAnimationFrame(draw)
  }
}
function draw(){
  queued=false
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const scale=Math.min(2,devicePixelRatio,2048/Math.max(w,h))
  // Match the study's 10.8% framing margin. Reserve the toolbar height
  // below the feet when those controls span the centre of the shot.
  const box=canvas.getBoundingClientRect(),tools=document.querySelector('.tools').getBoundingClientRect()
  const bottom=tools.left>box.left+w*.65 ? .06 : Math.min(.36,(box.bottom-tools.top+12)/h)
  const span=1-.065-bottom
  view.draw('standing',angle,Math.round(w*scale),Math.round(h*scale),
    detail?{zoom:1.39,offset:.14}:{zoom:span*1.108,offset:(.065-bottom)*.5/span})
  el('loading').hidden=true
}
async function select(who){
  for(const button of Object.values(athletes))button.disabled=true
  el('loading').textContent='Loading athlete…'
  el('loading').hidden=false
  try{
    if(view)await view.select(who)
    else view=await turntable(canvas,false,who,appearance)
    if(female!==(who==='female')){
      female=who==='female'
      swatches()
    }
    choose(kit)
  }catch(error){
    el('loading').textContent='Could not load the 3D preview. Check that WebGL 2 is enabled.'
    console.error(error)
  }finally{
    for(const button of Object.values(athletes))button.disabled=false
  }
}
for(const [who,button] of Object.entries(athletes)){
  button.onclick=()=>{if(female!==(who==='female'))select(who)}
}
for(const a of document.querySelectorAll('nav a')){
  a.addEventListener('click',()=>{
    history.replaceState({athlete:female?'female':'male',kit:kit.id,angle,detail},'')
  })
}

canvas.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  canvas.setPointerCapture(e.pointerId)
  pointer={x:e.clientX,angle}
}
canvas.onpointermove=e=>{
  if(!pointer||!canvas.hasPointerCapture(e.pointerId))return
  angle=pointer.angle+(pointer.x-e.clientX)*300/canvas.clientWidth
  request()
}
canvas.onlostpointercapture=()=>{pointer=null}
canvas.onkeydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='ArrowLeft')angle+=15
  else if(e.key==='ArrowRight')angle-=15
  else if(e.key==='Home')angle=90
  else return
  e.preventDefault()
  request()
}
el('rotate').onclick=()=>{angle+=90;request()}
el('detail').setAttribute('aria-pressed',detail)
el('detail').onclick=()=>{
  detail=!detail
  el('detail').setAttribute('aria-pressed',detail)
  request()
}
canvas.addEventListener('webglcontextrestored',request)
new ResizeObserver(request).observe(canvas)
window.addEventListener('pageshow',request)
swatches()
choose(kit)
select(female?'female':'male')
