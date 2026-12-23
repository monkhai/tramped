import {Group,WebGLRenderer} from 'three'
import {arenaById,gym} from '../web/arenas/catalog.js'
import {championship,disposeRoom} from '../web/arenas/field.js'
import {stage} from '../web/scene.js'
import {arena} from '../web/dmt/arena.js'
import {bodyMeter,poses} from '../web/flight.js'
import {PlayableSpring} from '../web/visuals/spring-frame.js'
import {example,frame,stepFrame} from '../web/dmt/replay.js'
import {Pass} from '../web/dmt/pass.js'
import {session} from '../transition/session.js'

const clips=session(poses,__CLIPS__).clips
const canvas=document.querySelector('canvas')
const frameInterval=1000/30
const roomDetail={textureScale:.5}
const previews=new Map()
let active,revision=0,previous,renderer,meter,width,height

function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h||w===width&&h===height)return
  width=w;height=h
  const scale=Math.min(devicePixelRatio,1.35,Math.sqrt(520000/(w*h)))
  renderer.setPixelRatio(scale)
  renderer.setSize(w,h,false)
}

function venue(sport,selected){
  const room=new Group()
  let replace
  return {
    get competing(){return sport==='dmt'&&selected!==gym},
    mount(training,install){
      replace=()=>{
        const entry=selected===gym?null:selected
        const next=entry?championship(entry,sport,roomDetail):training(roomDetail)
        install(next,entry)
        if(room.children.length)disposeRoom(room.children[0])
        room.add(next)
      }
      replace()
      return room
    },
    select(entry){
      if(entry===selected)return
      selected=entry
      replace()
    }
  }
}

async function trampoline(venues){
  const world=await stage(canvas,false,venues,renderer)
  const jump=new PlayableSpring({jump:.62,unload:true},meter,clips)
  jump.press('Space')
  jump.advance(1)
  const shot={distance:12,lift:2.7}
  return dt=>{
    shot.span=Math.max(7.25,5.85/(width/height))
    shot.focus=1.35+.15*(shot.span-7.25)
    if(jump.phase==='miss'){
      jump.reset()
      jump.press('Space')
    }
    jump.advance(dt)
    world.render(jump,.23,1,shot)
  }
}

async function doubleMini(venues){
  const pass=new Pass({},meter,clips)
  const render=await arena(canvas,pass.window,{embedded:true,arenas:venues,preview:true,renderer})
  let elapsed=0
  function start(){
    pass.reset()
    pass.recording=false
    // Start just before the hurdle, with the athlete already on the runway.
    for(let i=0;i<600&&pass.x<-5&&(pass.phase==='ready'||pass.phase==='run');i++){
      example(pass)
      pass.step()
    }
  }
  start()
  return dt=>{
    elapsed+=dt*pass.timeScale
    while(elapsed>=stepFrame){
      elapsed-=stepFrame
      if(pass.ended&&pass.t>=(pass.fall?1.85:pass.landing.duration+.25))start()
      example(pass)
      pass.step()
    }
    render(frame(pass,false))
  }
}

function prepare(sport,entry){
  renderer??=new WebGLRenderer({canvas,antialias:true})
  meter??=bodyMeter()
  const venues=venue(sport,entry)
  const create=sport==='dmt'?doubleMini:trampoline
  return create(venues).then(draw=>({venues,draw}))
}

globalThis.showArena=async (id,sport)=>{
  const request=++revision
  const entry=arenaById(id)
  if(!previews.has(sport)){
    previews.set(sport,prepare(sport,entry).catch(error=>{
      previews.delete(sport)
      throw error
    }))
  }
  const preview=await previews.get(sport)
  if(request!==revision)return false
  preview.venues.select(entry)
  if(!active)requestAnimationFrame(animate)
  active=preview
  previous=null
  resize()
  if(width&&height)active.draw(0)
  return true
}

function animate(time){
  requestAnimationFrame(animate)
  if(document.hidden||!active){previous=null;return}
  const elapsed=previous===null?frameInterval:time-previous
  if(elapsed<frameInterval-1)return
  resize()
  if(!width||!height)return
  previous=time
  active.draw(Math.min(elapsed/1000,.075))
}
