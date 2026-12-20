import {arena} from './arena.js'
import {Pass,step,start,lip,clamp} from './pass.js'
const $=id=>document.getElementById(id)
const keys={}
let g=new Pass(),last=0,bank=0
function reset(same=true){
  g=new Pass(same?g.spotter:!g.spotter)
  $('mode').innerHTML='<kbd>M</kbd> '+(g.spotter?'Spotter':'Mount')+' pass'
  bank=0
}
function hud(){
  let title=g.spotter?'Spotter pass':'Mount pass',hint='Hold Space to run'
  const run=g.phase==='run'
  $('meter').hidden=!run&&g.phase!=='ready'
  $('cursor').style.left=100*clamp((g.x-start)/(lip-.2-start),0,1)+'%'
  if(run){
    title=g.v.toFixed(1)+' m/s'
    hint=g.x>=-4.7?'Release now':'Release in the green'
  }
  if(g.phase==='hurdle'){title='Hurdle';hint=g.spotter?'Straight entry':'Hold ← or → to flip'}
  if(g.phase==='bed'){title='Takeoff';hint=g.next}
  if(g.phase==='flight'){
    title=g.spotter&&g.leg==='Mount'?'Straight entry':g.leg
    hint=Math.round(Math.abs(g.angle))+'° flip  ·  '+Math.round(g.yaw-g.baseYaw)+'° twist'
  }
  if(g.phase==='result'){title=g.ok?'Pass complete':'Try again';hint=g.message}
  $('stage').textContent=title
  $('hint').textContent=hint
  const details=g.completed.map(c=>c.leg+' '+c.turns+'×'+(c.halves?' + '+c.halves/2+' twist':''))
  if(g.phase==='result')details.push('Space to run again')
  $('split').hidden=!details.length
  $('split').textContent=details.join('   /   ')
}
function startGame(draw){
  function frame(now){
    const dt=clamp((now-last)/1000,0,.1)
    last=now
    bank+=dt*.78
    while(bank>=step){g.tick(keys);bank-=step}
    draw(g,dt)
    hud()
    requestAnimationFrame(frame)
  }
  $('mode').onclick=()=>{reset(false);$('mode').blur()}
  const known=['Space','ArrowLeft','ArrowRight','ArrowUp','KeyS','KeyD','KeyF','KeyR','KeyM']
  addEventListener('keydown',e=>{
    if(!known.includes(e.code)||e.metaKey||e.ctrlKey||e.altKey)return
    e.preventDefault()
    if(e.repeat)return
    keys[e.code]=true
    if(e.code==='KeyR')reset()
    if(e.code==='KeyM')reset(false)
    if(e.code==='Space'){
      if(g.phase==='result')reset()
      g.run()
    }
    if(e.code==='ArrowUp')g.tapTwist()
  })
  addEventListener('keyup',e=>{
    keys[e.code]=false
    if(e.code==='Space')g.release()
  })
  addEventListener('blur',()=>{
    for(const key in keys)keys[key]=false
    if(g.phase==='run')reset()
  })
  requestAnimationFrame(frame)
}
arena(document.querySelector('canvas')).then(startGame).catch(error=>{
  $('hint').textContent='Could not load the gym'
  console.error(error)
})
