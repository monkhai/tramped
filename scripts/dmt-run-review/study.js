import {arena as before} from 'before:arena.js'
import {arena as after} from '../../web/dmt/arena.js'
import {bodyMeter,poses} from '../../web/flight.js'
import {session} from '../../transition/session.js'
import {Pass} from '../../web/dmt/pass.js'
import {launchHeight} from '../../web/dmt/approach.js'
import {replay,stepFrame} from '../../web/dmt/replay.js'

const $=id=>document.getElementById(id)
const cues=[
  ['Approach','Watch the rear elbow open and the shoulders rise out of the sprint.'],
  ['Drive','One knee and the leading hand rise together. The trailing heel stays back.'],
  ['Gather','The second knee comes through late as the hands sweep wide.'],
  ['Reach','Both feet travel ahead of the hips. The hands come forward.'],
  ['Block','The feet load the incline as the arms finish overhead.']
]
function angle(yaw,above=.54){
  return (camera,g)=>{
    const distance=8.8,span=Math.max(2.76,2.8/camera.aspect)
    const lift=Math.max(0,g.airY-launchHeight)
    const height=1.11+lift*.93
    camera.position.set(g.x+distance*Math.sin(yaw),height+above,distance*Math.cos(yaw))
    camera.lookAt(g.x,height,0)
    camera.fov=2*Math.atan(span*.5/distance)*180/Math.PI
    camera.updateProjectionMatrix()
  }
}
const cameras={profile:angle(0),angle:angle(.90,1.68),rear:angle(-.96,2.4),follow:0}

// A second clock for review only. Approximate the cadence seen in the
// broadcasts without shortening the player's window to press Jump.
function reviewClock(frames,step){
  const time=[0]
  for(const f of frames){
    const pace=f.phase==='run'?1.43:f.phase==='hurdle'?2:1.65
    time.push(time.at(-1)+step/pace)
  }
  return (index,dt)=>{
    let i=Math.floor(index)
    const next=time[i]+(time[i+1]-time[i])*(index-i)+dt
    while(i<frames.length-1&&time[i+1]<=next)i++
    return i+(next-time[i])/(time[i+1]-time[i])
  }
}

async function review(){
  const meter=bodyMeter(),clips=session(poses,__CLIPS__).clips
  const game=new Pass({},meter,clips)
  const frames=replay(game.settings,meter,null,clips)
  const end=frames.findIndex(f=>f.phase==='air')+8
  const quick=reviewClock(frames,stepFrame/game.timeScale)
  const [old,proposal]=await Promise.all([before($('before'),game.window),after($('after'),game.window)])
  $('length').textContent='/ '+end
  $('seek').max=end
  const rates=[...document.querySelectorAll('[data-rate]')]
  const markers=[...document.querySelectorAll('[data-tick]')]
  let index=0,speed=1,playing=false,camera=cameras.profile,previous=0

  function draw(){
    const i=Math.floor(index),g=frames[i]
    old(g,camera)
    proposal(g,camera)
    $('index').textContent=String(i).padStart(3,'0')
    $('seek').value=i
    $('seek').style.setProperty('--progress',100*i/end+'%')
    $('readout').textContent=speed==='quick'?'Fast playback only':g.vx.toFixed(2)+' m/s   ·   '+(i*stepFrame/game.timeScale).toFixed(2)+' s'
    const active=i<534?0:i<604?1:i<645?2:i<678?3:4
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
  for(const [name,mode] of Object.entries(cameras))$(name).onclick=()=>{
    camera=mode
    for(const id in cameras)$(id).setAttribute('aria-pressed',id===name)
    draw()
  }
  $('seek').oninput=e=>seek(+e.target.value)
  $('prev').onclick=()=>seek(Math.floor(index)-1)
  $('next').onclick=()=>seek(Math.floor(index)+1)
  $('play').onclick=()=>play(!playing)
  markers.forEach(m=>m.onclick=()=>seek(+m.dataset.tick))
  rates.forEach(b=>b.onclick=()=>{
    speed=b.dataset.rate==='quick'?'quick':+b.dataset.rate
    rates.forEach(other=>other.setAttribute('aria-pressed',b===other))
    $('tempo').hidden=speed!=='quick'
    draw()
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
    const dt=Math.min(.25,(now-previous)/1000)
    index=Math.min(end,speed==='quick'?quick(index,dt):index+dt*game.timeScale*speed/stepFrame)
    previous=now
    if(index>=end)play(false)
    if(Math.floor(index)!==last)draw()
  }
  const paused=matchMedia('(prefers-reduced-motion: reduce)').matches||location.hash==='#record'
  seek(paused?625:378)
  $('load').hidden=true
  if(!paused)play(true)
  requestAnimationFrame(loop)
}
review().catch(e=>{
  console.error(e)
  $('status').textContent='Unable to load the two 3D views. Open this file in a browser with WebGL 2 enabled.'
})
