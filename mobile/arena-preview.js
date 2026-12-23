import {Group} from 'three'
import {arenaById,gym} from '../web/arenas/catalog.js'
import {championship,disposeRoom} from '../web/arenas/field.js'
import {stage} from '../web/scene.js'
import {arena} from '../web/dmt/arena.js'
import {bodyMeter,poses} from '../web/flight.js'
import {PlayableSpring} from '../web/visuals/spring-frame.js'
import {replay,stepFrame} from '../web/dmt/replay.js'
import {Pass} from '../web/dmt/pass.js'
import {session} from '../transition/session.js'
import {lesson} from './dmt/coach.mjs'

const clips=session(poses,__CLIPS__).clips
const previews=new Map()
let active,revision=0,previous

// A venue swap preserves the demonstrator's clock. Both apparatus modes
// use the same venue dressing and renderer as their playable counterparts.
function venue(sport,selected){
  const room=new Group()
  let replace
  return {
    get competing(){return sport==='dmt'&&selected!==gym},
    mount(training,install){
      replace=()=>{
        const entry=selected===gym?null:selected
        const next=entry?championship(entry,sport):training()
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

async function trampoline(canvas,venues,meter){
  const world=await stage(canvas,false,venues)
  const jump=new PlayableSpring({jump:.62,unload:true},meter,clips)
  jump.press('Space')
  jump.advance(1)
  const shot={focus:1.25,distance:12,span:8.55,lift:2.7}
  let width,height
  return dt=>{
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(w!==width||h!==height){
      if(!w||!h)return
      width=w;height=h
      const scale=Math.min(devicePixelRatio,1.6,Math.sqrt(950000/(w*h)))
      world.resize(Math.round(w*scale),Math.round(h*scale))
      shot.span=Math.max(7.25,5.85/(w/h))
      shot.focus=1.35+.15*(shot.span-7.25)
    }
    if(jump.phase==='miss'){
      jump.reset()
      jump.press('Space')
    }
    jump.advance(dt)
    world.render(jump,.23,1,shot)
  }
}

async function doubleMini(canvas,venues,meter){
  const pass=new Pass({},meter,clips)
  const render=await arena(canvas,pass.window,{embedded:true,arenas:venues,preview:true})
  const frames=replay({},meter,lesson(meter,clips),clips)
  const start=Math.max(0,frames.findIndex(frame=>frame.phase==='hurdle')-72)
  let time=0
  return dt=>{
    time=(time+dt*pass.timeScale)%((frames.length-start)*stepFrame)
    render(frames[start+Math.floor(time/stepFrame)])
  }
}

function prepare(sport,entry){
  const canvas=document.getElementById(sport)
  const venues=venue(sport,entry)
  const create=sport==='dmt'?doubleMini:trampoline
  return create(canvas,venues,bodyMeter()).then(draw=>({canvas,venues,draw}))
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
  if(active)active.canvas.hidden=true
  active=preview
  active.canvas.hidden=false
  previous=null
  active.draw(0)
  return true
}

function animate(time){
  requestAnimationFrame(animate)
  if(document.hidden||!active){previous=null;return}
  const dt=previous===null?0:Math.min((time-previous)/1000,.05)
  previous=time
  active.draw(dt)
}
requestAnimationFrame(animate)
