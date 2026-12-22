import {arena as before} from 'before:arena.js'
import {arena as after} from '../../web/dmt/arena.js'
import {bodyMeter,poses} from '../../web/flight.js'
import {session} from '../../transition/session.js'
import {Pass} from '../../web/dmt/pass.js'
import {launchHeight} from '../../web/dmt/approach.js'
import {replay,stepFrame} from '../../web/dmt/replay.js'

const $=id=>document.getElementById(id)
const cues=[
  ['Start','Watch the first foot stay down as the shoulders tip forward.'],
  ['Plant','The sock rolls onto the toes while the hips pass over the foot.'],
  ['Drive','The heel folds up. The opposite arm swings with the lead knee.'],
  ['Hurdle','The last knee drives up as both arms sweep back, then forward.'],
  ['Contact','Both versions meet the same spot on the incline at the same time.']
]
function close(camera,g){
  const distance=8.8,height=.94+Math.max(0,g.airY-launchHeight)
  const span=Math.max(2.35,2.45/camera.aspect)
  camera.position.set(g.x+.045,height+.37,distance)
  camera.lookAt(g.x+.045,height,0)
  camera.fov=2*Math.atan(span*.5/distance)*180/Math.PI
  camera.updateProjectionMatrix()
}

async function review(){
  const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
  const game=new Pass({},meter,clips)
  const frames=replay(game.settings,meter,null,clips)
  const end=frames.findIndex(f=>f.phase==='bed')
  const [old,proposal]=await Promise.all([before($('before'),game.window),after($('after'),game.window)])
  $('length').textContent='/ '+end
  $('seek').max=end
  const rates=[...document.querySelectorAll('[data-rate]')]
  const markers=[...document.querySelectorAll('[data-tick]')]
  markers.at(-1).dataset.tick=end
  let index=0,speed=1,playing=false,camera=close,previous=0

  function draw(){
    const i=Math.floor(index),g=frames[i]
    old(g,camera)
    proposal(g,camera)
    $('index').textContent=String(i).padStart(3,'0')
    $('seek').value=i
    $('seek').style.setProperty('--progress',100*i/end+'%')
    $('readout').textContent=g.vx.toFixed(2)+' m/s   ·   '+(i*stepFrame).toFixed(3)+' s'
    const active=i<171?0:i<329?1:g.phase==='run'?2:i<end?3:4
    const [name,note]=cues[active]
    $('note').innerHTML='<strong>'+name+'</strong> &nbsp;'+note
    markers.forEach((b,j)=>b.setAttribute('aria-current',j===active))
  }
  function play(on){
    playing=on
    previous=performance.now()
    if(playing&&index>=end)index=0
    $('play').setAttribute('aria-label',on?'Pause':'Play')
  }
  function seek(i){
    play(false)
    index=Math.max(0,Math.min(i,end))
    draw()
  }
  function view(mode){
    camera=mode
    $('profile').setAttribute('aria-pressed',mode===close)
    $('follow').setAttribute('aria-pressed',mode===0)
    draw()
  }
  $('profile').onclick=()=>view(close)
  $('follow').onclick=()=>view(0)
  $('seek').oninput=e=>seek(+e.target.value)
  $('prev').onclick=()=>seek(Math.floor(index)-1)
  $('next').onclick=()=>seek(Math.floor(index)+1)
  $('play').onclick=()=>play(!playing)
  markers.forEach(m=>m.onclick=()=>seek(+m.dataset.tick))
  rates.forEach(b=>b.onclick=()=>{
    speed=+b.dataset.rate
    rates.forEach(other=>other.setAttribute('aria-pressed',b===other))
  })
  addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return
    if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();play(!playing)}
    if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
      e.preventDefault()
      seek(Math.floor(index)+(e.code==='ArrowLeft'?-1:1))
    }
  })
  addEventListener('resize',draw)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)play(false)})
  function loop(now){
    requestAnimationFrame(loop)
    if(!playing||now<=previous)return
    const last=Math.floor(index)
    index=Math.min(end,index+Math.min(.25,(now-previous)/1000)*game.timeScale*speed/stepFrame)
    previous=now
    if(index>=end)play(false)
    if(Math.floor(index)!==last)draw()
  }
  const paused=matchMedia('(prefers-reduced-motion: reduce)').matches||location.hash==='#record'
  seek(paused?364:0)
  $('load').hidden=true
  if(!paused)play(true)
  requestAnimationFrame(loop)
}
review().catch(e=>{
  console.error(e)
  $('status').textContent='Unable to load the two 3D views. Open this file in a browser with WebGL 2 enabled.'
})
