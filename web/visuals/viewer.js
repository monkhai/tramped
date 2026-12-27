import {names,turntable} from './turntable.js'
import {appearance} from './appearance.js'
import {readAthlete,athleteUrl} from '../home/options.js'
import {arenas,arenaById,gym} from '../arenas/catalog.js'
import {leotardName,leotardUrl} from '../arenas/wardrobe.js'
import {degrees,angles} from './stills.js'
import registration from './registration.json' with {type:'json'}
import tuck from '../../design/reference-turns/tuck.png'
import pike from '../../design/reference-turns/pike.png'
import straight from '../../design/reference-turns/straight.png'
import puck from '../../design/reference-turns/puck.png'
import twist from '../../design/reference-turns/twist.png'
import takeoff from '../../design/reference-turns/takeoff.png'
import front from '../../design/reference-turns/front.png'
import back from '../../design/reference-turns/back.png'
import seat from '../../design/reference-turns/seat.png'
import standing from '../../design/reference-turns/standing.png'
const art={tuck,pike,straight,puck,twist,takeoff,front,back,seat,standing}
const order=['standing','takeoff','straight','tuck','pike','twist','puck','seat','front','back']
const tall=['standing','takeoff','straight','twist']
const el=id=>document.getElementById(id)
const canvas=el('model'),reference=el('painting'),range=el('bearing')
const params=new URLSearchParams(location.search)
let athlete=readAthlete()
const gameLink=document.querySelector('.brand')
const gymnast=el('gymnast'),kit=el('kit')
gymnast.value=athlete
for(const entry of arenas){
  const name=entry===gym?'Training kit':leotardName(entry)
  kit.add(new Option(name,entry.id))
}
kit.value=arenaById(params.get('leotard')).id
const bound=(x,a,b)=>Math.min(b,Math.max(a,x))
const linkedPose=Object.hasOwn(names,params.get('pose'))
let name=linkedPose?params.get('pose'):'standing'
let angle=degrees(Number(params.get('angle')??(linkedPose?0:45))||0),pitch=0,zoom=1,offset=0
// The ten source paintings are all of the men's kit. A copied link or
// an athlete switch must never pair them with the women's wardrobe.
let compareArt=params.has('compare')?params.get('compare')!=='0':linkedPose&&athlete!=='female'
let compare=compareArt&&athlete!=='female'
let playing=false,start=0,origin=0,drag=null,queued=false,view
let previous=''
const images={}
const chips={},marks={}
const code=a=>String(a).padStart(3,'0')
for(const id of order){
  const choice=document.createElement('button')
  choice.textContent=names[id]
  choice.onclick=()=>{stop();choose(id)}
  el('poses').append(choice)
  chips[id]=choice
}
for(const a of angles){
  const b=document.createElement('button')
  b.style.left=a/360*100+'%'
  b.textContent=a+'°'
  b.setAttribute('aria-label','View at '+a+' degrees')
  b.onclick=()=>{stop();pitch=0;setAngle(a)}
  marks[a]=b
  el('stops').append(b)
}
function size(target){
  const w=Math.max(1,target.clientWidth),h=Math.max(1,target.clientHeight)
  const s=Math.min(2.25,Math.max(1,devicePixelRatio),2048/Math.max(w,h))
  return [Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s))]
}
function nearest(){return degrees(Math.round(angle/45)*45)}
function paint(bearing){
  const img=images[name]
  if(!img?.naturalWidth)return
  const [w,h]=size(reference)
  const key=[name,bearing,w,h,zoom,offset].join('/')
  if(key===previous)return
  previous=key
  reference.width=w;reference.height=h
  const context=reference.getContext('2d',{alpha:false})
  context.imageSmoothingQuality='high'
  context.drawImage(img,0,0,1,1,0,0,w,h)
  const [x,y,bw,bh]=registration[name].rects[bearing/45]
  const scale=view.relativeHeight(w/h)*h*zoom/bh
  const dx=w*.5-bw*.5*scale,dy=h*.5+bh*(offset-.5)*scale
  context.drawImage(img,x-2,y-2,bw+4,bh+4,dx-2*scale,dy-2*scale,(bw+4)*scale,(bh+4)*scale)
}
function draw(){
  queued=false
  if(!view)return
  const [w,h]=size(canvas)
  view.draw(name,angle,w,h,{pitch,zoom,offset})
  const closest=nearest()
  if(compare)paint(closest)
  el('heading').textContent=angle+'°'+(pitch?' / '+(pitch>0?'+':'')+pitch+'°':'')
  el('nearest').textContent=closest+'°'
  el('angle').textContent=code(angle)+'°'
  range.value=angle
  range.style.setProperty('--progress',angle*100/359+'%')
  range.setAttribute('aria-valuetext',angle+' degrees')
  for(const a of angles)marks[a].setAttribute('aria-pressed',angle===a)
  const title=athlete==='female'?'Female gymnast':'Male gymnast'
  canvas.setAttribute('aria-label',title+'. '+names[name]+' at '+angle+' degrees. Drag or use arrow keys to orbit.')
  el('loading').hidden=true
  if(playing)request()
}
function request(){
  if(!queued){queued=true;requestAnimationFrame(now=>{
    if(playing)angle=degrees(origin+(now-start)*.03)
    draw()
  })}
}
function withKit(href){
  return leotardUrl(athleteUrl(href,athlete),arenaById(kit.value))
}
function remember(){
  gameLink.href=withKit(gameLink.href)
  if(location.protocol==='file:')return
  const url=withKit(location.href)
  url.searchParams.set('pose',name)
  url.searchParams.set('angle',angle)
  if(compare)url.searchParams.delete('compare')
  else url.searchParams.set('compare','0')
  history.replaceState(null,'',url)
}
function layout(){
  compare=compareArt&&athlete!=='female'
  el('compare').hidden=athlete==='female'
  if(compare&&!images[name]){
    const img=images[name]=new Image()
    img.onload=request
    img.src=art[name]
  }
  el('views').classList.toggle('tall',tall.includes(name))
  el('views').classList.toggle('single',!compare)
  el('painted').hidden=!compare
  el('compare').setAttribute('aria-pressed',compare)
  el('note').innerHTML='Drag to turn · arrows step 1°<br>'+(compare?'Art changes every 45°':'Drag up or down to tilt')
  request()
}
function choose(id){
  name=id;zoom=1;pitch=offset=0
  for(const key of order)chips[key].setAttribute('aria-pressed',key===id)
  chips[id].scrollIntoView({block:'nearest',inline:'nearest'})
  reference.getContext('2d',{alpha:false}).clearRect(0,0,reference.width,reference.height)
  previous=''
  layout()
  remember()
}
function play(on){
  playing=on
  el('rotate').setAttribute('aria-label',on?'Pause turn':'Play turn')
  el('rotate').querySelector('use').setAttribute('href',on?'#pause':'#play')
  if(on){start=performance.now();origin=angle;request()}else remember()
}
function stop(){if(playing)play(false)}
function setAngle(a,commit=true){
  angle=degrees(a)
  if(commit)remember()
  request()
}
function magnify(change){
  zoom=bound(zoom*change,1,3.75)
  offset=bound(offset,-.56*(zoom-1)/zoom,.56*(zoom-1)/zoom)
  request()
}
// Inspect both fits against the same pose, lens and garment. This study
// never changes the gymnast or kit saved in the game.
gymnast.onchange=async()=>{
  stop()
  gymnast.disabled=kit.disabled=el('save').disabled=true
  el('loading').hidden=false
  try{
    await view.select(gymnast.value)
    athlete=gymnast.value
    view.dress(arenaById(kit.value))
    layout()
    remember()
  }catch(error){
    gymnast.value=athlete
    el('loading').textContent='Could not load the selected gymnast.'
    console.error(error)
  }finally{
    gymnast.disabled=kit.disabled=el('save').disabled=false
  }
}
kit.onchange=()=>{
  view.dress(arenaById(kit.value))
  remember()
  request()
}
el('rotate').onclick=()=>play(!playing)
el('compare').onclick=()=>{compareArt=!compareArt;pitch=0;layout();remember()}
el('less').onclick=()=>{stop();setAngle(angle-1)}
el('more').onclick=()=>{stop();setAngle(angle+1)}
el('in').onclick=()=>magnify(1.25)
el('out').onclick=()=>magnify(.8)
el('reset').onclick=()=>{stop();zoom=1;pitch=offset=0;setAngle(0)}
el('save').onclick=()=>{
  if(!view)return
  stop()
  const a=document.createElement('a')
  const ratio=canvas.clientWidth/canvas.clientHeight
  const w=Math.round(Math.min(2048,2048*ratio)),h=Math.round(w/ratio)
  view.draw(name,angle,w,h,{pitch,zoom,offset})
  a.href=canvas.toDataURL('image/png')
  a.download='tramped-'+(athlete==='female'?'female-':'')+name+'-'+code(angle)+'.png'
  a.click();request()
}
range.oninput=()=>{stop();setAngle(Number(range.value),false)}
range.onchange=remember
for(const target of [canvas,reference]){
  target.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    stop()
    target.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,id:e.pointerId,angle,pitch,offset}
  }
  target.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return
    const dy=e.clientY-drag.y
    if(zoom>1.015){
      const limit=.56*(zoom-1)/zoom
      offset=bound(drag.offset+dy/(zoom*target.clientHeight),-limit,limit)
    }else if(!compare)pitch=bound(Math.round(drag.pitch+dy*.34),-58,58)
    setAngle(drag.angle+(drag.x-e.clientX)*270/Math.max(315,target.clientWidth),false)
  }
  target.onlostpointercapture=()=>{drag=null;remember()}
  target.addEventListener('wheel',e=>{
    if(e.ctrlKey)return
    e.preventDefault()
    magnify(Math.exp(-e.deltaY*.002))
  },{passive:false})
}
addEventListener('keydown',e=>{
  if(e.altKey||e.metaKey||e.ctrlKey||e.target.closest?.('select'))return
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();stop();setAngle(angle+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?45:1))
  }else if(e.code==='Space'&&!e.target.closest('button,a')){
    e.preventDefault();if(!e.repeat)play(!playing)
  }
})
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
const sizes=new ResizeObserver(request)
sizes.observe(canvas);sizes.observe(reference)
choose(name)
canvas.addEventListener('webglcontextrestored',request)
turntable(canvas,true,athlete,appearance).then(v=>{
  view=v
  if(kit.value!==gym.id)view.dress(arenaById(kit.value))
  gymnast.disabled=kit.disabled=false
  request()
}).catch(e=>{
  el('loading').textContent='The 3D model requires WebGL 2.'
  console.error(e)
})
