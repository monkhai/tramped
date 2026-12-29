// Browser entry for the optional desktop art build. Use the playable
// scenes with a fixed input recording and no menus or game loop.
import {Group,MathUtils} from 'three'
import {math} from '../../engine/runtime.js'
import {session} from '../../transition/session.js'
import {poses,bodyMeter} from '../../web/flight.js'
import {createPracticeFlight} from '../../web/practice-mode.js'
import {releaseInput,releaseTrials} from '../../web/release-demo.js'
import {stage} from '../../web/scene.js'
import {Pass} from '../../web/dmt/pass.js'
import {example} from '../../web/dmt/replay.js'
import {arena} from '../../web/dmt/arena.js'
import {arenaById,gym} from '../../web/arenas/catalog.js'
import {fitLeotard} from '../../web/arenas/fabric.js'
import {disposeRoom} from '../../web/arenas/field.js'
import {gameLighting} from '../../web/visuals/game-light.js'

// The first layout as the arms reach the thighs, or the first mount
// just before the gymnast draws up into a tuck. Stop on the same tick
// for the two backgrounds and every outfit, including partial builds.
function flight(double){
  const meter=bodyMeter(),{clips}=session(poses,__CLIPS__)
  const game=double?new Pass({},meter,clips):createPracticeFlight(meter,clips)
  const layout={...releaseTrials[0],jump:1}
  for(let tick=0;tick<1600;tick++){
    if(double)example(game)
    else releaseInput(game,layout)
    if(game.phase==='air'&&game.count===1&&Math.round(game.t*1000)===(double?40:165))return game
    game.step()
  }
  throw Error('Missing airborne selector frame')
}

// home.css centres a 3.6 m square on a 7.2 m or 12 m tall picture.
// Changing just the field of view keeps the *whole* perspective
// projection registered, even at the near wrist and the far foot.
function frameCamera(camera,person,double,span){
  const focus=person.position.clone()
  if(double){
    // Keep the tracking dolly's height and range. Move towards the
    // landing end so the raised arm clears the eyes in projection.
    const radius=Math.hypot(camera.position.x-focus.x,camera.position.z)
    camera.position.x=focus.x+radius*Math.sin(.58)
    camera.position.z=radius*Math.cos(.58)
  }
  // Place the centre of the silhouette a little below the mass centre.
  focus.x+=.10
  focus.y-=double?.05:.16
  camera.lookAt(focus)
  camera.zoom=1
  camera.fov=2*Math.atan(span*.5/camera.position.distanceTo(focus))*MathUtils.RAD2DEG
  camera.updateProjectionMatrix()
}

window.startStills=async function({sport,layer,first}){
  if(!math?.bindMesh)throw Error('The desktop WebAssembly renderer is required')
  const double=sport==='dmt',cutout=layer!=='course'
  const athlete=layer==='female'?'female':'male'
  const game=flight(double),look=await gameLighting(athlete,{cutout})
  const canvas=document.createElement('canvas')
  document.body.append(canvas)
  let select,dress,person,current,span
  // Supply just the mounting and wardrobe hooks of the arena picker.
  // A kit can be worn in every room. Lock its exposure to the same
  // competition hall, independently of the kit and requested ID order.
  const arenas={
    athlete,
    get competing(){return current!==gym},
    dress(rig){
      if(cutout){
        dress=fitLeotard(rig)
        dress(arenaById(first))
      }
      // Hide before the maple reflection collects its visible meshes.
      // The live pose still supplies broad occlusion on the bed below.
      rig.root.visible=cutout
    },
    mount(training,install){
      const root=new Group()
      if(cutout){
        current=arenaById('birmingham-2023')
        // Both scenes still update their apparatus with the live tick.
        // The detached course neither draws nor casts onto the gymnast.
        install(new Group(),current)
        look.venue(root,current)
      }else{
        select=entry=>{
          if(entry===current)return
          const event=entry===gym?null:look.eventFloor(entry)
          if(root.children.length)disposeRoom(root.children[0])
          const room=look.room(event,sport)
          install(room,event)
          look.venue(room,event)
          root.add(room)
          current=entry
        }
        select(arenaById(first))
      }
      return root
    }
  }
  // Inherit the live look, including the bounds of the current venue.
  const still=Object.assign(Object.create(look),{
    scale:()=>1,
    light(scene,rig,trampoline){
      person=rig.root.parent
      if(cutout&&trampoline)trampoline.root.visible=false
      look.light(scene,rig,trampoline)
    },
    // Defer the hall pass until the rig has its final world transform.
    prepare(){},
    draw(renderer,scene,camera,frame){
      if(!frame.sample)return // Double Mini's extra warm-up view
      frameCamera(camera,person,double,span)
      // Three allocates an alpha channel for both game canvases, but
      // ordinarily clears it to one. Keep the real MSAA and hair coverage.
      if(cutout)renderer.setClearAlpha(0)
      else look.prepare(renderer,scene,camera)
      look.draw(renderer,scene,camera,frame)
      // The light, pose and geometry stay fixed during wardrobe changes.
      if(cutout)renderer.shadowMap.autoUpdate=false
      if(renderer.getContext().isContextLost())throw Error('Lost the WebGL2 context')
    }
  })
  const draw=double?await arena(canvas,game.window,{embedded:true,arenas,look:still}):
    await stage(canvas,true,arenas,athlete,still)
  window.captureStill=({id,width,height,metres})=>{
    const entry=arenaById(id)
    if(cutout)dress(entry)
    else select(entry)
    span=metres
    if(double){
      canvas.style.width=width+'px'
      canvas.style.height=height+'px'
      draw(game,0,false,null,{source:game,time:game.total,speed:0})
    }else{
      draw.resize(width,height)
      draw.render(game,.49,1.92)
    }
    // Read now, before yielding the Double Mini drawing buffer.
    if(canvas.width!==width||canvas.height!==height)throw Error('Unexpected drawing buffer size')
    return canvas.toDataURL('image/webp',cutout?.96:.86)
  }
}
