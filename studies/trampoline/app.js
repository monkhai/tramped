import {createStudio,views} from './studio.js'

const $=id=>document.getElementById(id)
const canvas=$('live')
function save(canvas,name){
  const a=document.createElement('a')
  a.href=canvas.toDataURL('image/png')
  a.download=name
  a.click()
}

function start(){
  const {draw,press,hit}=createStudio(canvas)
  let camera={...views[0]},zoom=1,active=0,down,queued=false
  let depth=0,x=0,z=0
  function render(){
    queued=false
    const box=canvas.getBoundingClientRect()
    const dpr=Math.min(2,devicePixelRatio)
    draw(camera,Math.max(1,Math.round(box.width*dpr)),Math.max(1,Math.round(box.height*dpr)),zoom)
  }
  function request(){
    if(queued)return
    queued=true
    requestAnimationFrame(render)
  }
  function select(i){
    active=i
    for(const [j,b] of [...$('views').children].entries())b.setAttribute('aria-pressed',String(i===j))
    if(i>=0){camera={...views[i]};zoom=1}
    request()
  }
  function update(){
    depth=+$('depth').value/100
    x=+$('x').value/100
    z=+$('z').value/100
    for(const id of ['depth','x','z'])$(id+'Out').value=$(id).value+' cm'
    press(depth,x,z)
    request()
  }
  for(const id of ['depth','x','z'])$(id).oninput=update
  for(const [i,view] of views.entries()){
    const button=document.createElement('button')
    button.textContent=view.name
    button.onclick=()=>select(i)
    $('views').appendChild(button)
  }
  $('reset').onclick=()=>{
    for(const id of ['depth','x','z'])$(id).value=0
    select(0);update()
  }
  $('load').onclick=()=>{
    $('depth').value=65
    $('x').value=48
    $('z').value=-25
    select(0)
    camera.el=41
    update()
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    down={u:e.clientX,v:e.clientY,az:camera.az,el:camera.el,drag:false}
  }
  canvas.onpointermove=e=>{
    if(!down)return
    const x=e.clientX-down.u,y=e.clientY-down.v
    if(!down.drag&&Math.hypot(x,y)<4)return
    if(!down.drag)select(-1)
    down.drag=true
    camera.az=down.az-x*.35
    const elevation=down.el+y*.35
    camera.el=down.el<0?Math.max(-89.99,Math.min(-1,elevation)):Math.max(1,Math.min(89.99,elevation))
    request()
  }
  canvas.onpointerup=e=>{
    if(down&&!down.drag){
      const r=canvas.getBoundingClientRect()
      const point=hit((e.clientX-r.left)*2/r.width-1,1-(e.clientY-r.top)*2/r.height)
      if(point){
        $('depth').value=depth?Math.round(100*depth):48
        $('x').value=Math.round(point.x*100)
        $('z').value=Math.round(point.z*100)
        update()
      }
    }
    down=null
  }
  canvas.onpointercancel=canvas.onlostpointercapture=()=>down=null
  function magnify(n){zoom=Math.max(.64,Math.min(3.4,zoom*n));request()}
  $('closer').onclick=()=>magnify(1.2)
  $('farther').onclick=()=>magnify(1/1.2)
  canvas.onwheel=e=>{e.preventDefault();magnify(Math.exp(-.002*e.deltaY))}
  $('png').onclick=()=>{
    const w=1800,h=active===1?800:active>=4?1280:1125
    draw(camera,w,h,zoom)
    save(canvas,'tramped-'+camera.name.toLowerCase()+'.png')
    request()
  }
  $('sheet').onclick=()=>{
    const sheet=document.createElement('canvas')
    sheet.width=1440;sheet.height=2796
    const ctx=sheet.getContext('2d')
    ctx.fillStyle='#fffaf6';ctx.fillRect(0,0,1440,2796)
    ctx.fillStyle='#192a40';ctx.font='bold 44px Arial';ctx.fillText('Tramped',54,83)
    ctx.font='36px Arial';ctx.fillText('Competition trampoline',284,82)
    ctx.fillStyle='#ac431b';ctx.font='30px Arial'
    ctx.textAlign='right';ctx.fillText('5.20 × 3.05 m',1386,80);ctx.textAlign='left'
    for(const [i,col,y,w,h] of [[0,0,126,1440,872],[1,0,1008,1440,614],[3,0,1632,812,568],[2,822,1632,618,568],[4,0,2210,714,586],[5,726,2210,714,586]]){
      draw(views[i],w,h)
      ctx.drawImage(canvas,col,y)
    }
    save(sheet,'tramped-trampoline-sheet.png')
    request()
  }
  select(0)
  new ResizeObserver(request).observe(canvas)
  render()
  $('status').hidden=true
}
try{start()}catch(e){$('status').textContent=e.message;console.error(e)}
