import * as T from 'three'
import {createGym,bayWidth} from '../gym.js'
import {performanceAthlete,lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {apparatus} from './apparatus.js'
import {materials,shadowMap,decal,V} from './materials.js'
import {stride} from './stride.js'
import {sprint} from '../film/sprint.js'
import {prepareCourse} from '../film/course-start.js'
import {entryAnchor} from './entry-contact.js'
import {dismountContact} from '../film/dismount-contact.js'
import {launchHeight} from './approach.js'
import {trackHeight,floor,mat} from './course.js'
import {courseView,frontMode} from './camera.js'

const lerp=T.MathUtils.lerp
function training({daylight}={}){
  const scene=new T.Group()
  const gym=createGym({lane:true,daylight})
  gym.position.y=1.15
  scene.add(gym)
  for(const x of [-bayWidth,bayWidth]){
    const extension=gym.clone()
    extension.position.x=x
    scene.add(extension)
  }
  return scene
}
export async function arena(canvas,window,{embedded=false,arenas,look,preview,budget}={}){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,65)
  scene.background=new T.Color(0xf3e8d9)
  function view(g,mode,x,y){
    courseView(camera,g,mode,x,y,arenas?.competing,look?.bounds)
  }
  const athlete=performanceAthlete(arenas?.athlete)
  const light=lighting(scene,renderer,false,look?.keyPosition),bedAim=new V(1.4,.5,0)
  const shadowTexture=shadowMap()
  let update
  function install(group,entry){
    camera.far=look?115:entry?110:65
    const deform=apparatus(group,materials(entry,shadowTexture),window,entry,look)
    const bind=look?.double(group,entry)
    update=bind?(g,patch)=>{deform(g,patch);bind()}:deform
  }
  if(arenas)scene.add(arenas.mount(training,install,look))
  else{
    scene.add(training())
    install(scene)
  }
  const person=new T.Group(),rig=await athlete
  canvas.setAttribute('aria-label',(rig.female?'Female':'Male')+' gymnast on the Double Mini approach and landing zone')
  arenas?.dress?.(rig)
  person.add(rig.root)
  scene.add(person)
  look?.light(scene,rig)
  const shadow=!look&&decal(scene,shadowTexture,1.17,.42,0,0,0)
  let warm=!!look||!!document.querySelector('.games-link')
  function draw(sample,state,legs){
    if(look)look.draw(renderer,scene,camera,{sample,state,legs})
    else renderer.render(scene,camera)
  }
  let prevW,prevH,prevRatio,prevReduced,lastPose,lastLegs,lastWrap,body
  return (g,mode=0,sample)=>{
    // On iPhone the controls can sit below the picture or over its corners.
    const width=embedded?canvas.clientWidth:innerWidth
    const height=embedded?canvas.clientHeight:innerHeight
    if(!width||!height)return
    const reduced=budget?.reduced
    if(width!==prevW||height!==prevH||prevRatio!==devicePixelRatio||reduced!==prevReduced){
      camera.aspect=width/height
      const scale=look?look.scale(width,height,devicePixelRatio,reduced):Math.min(devicePixelRatio,embedded?1.65:1.8,
        Math.sqrt((embedded?950000:3000000)/(width*height)))
      renderer.setDrawingBufferSize(width,height,scale)
      prevW=width
      prevH=height
      prevRatio=devicePixelRatio
      prevReduced=reduced
    }
    const motion=g.fall??g
    const {x,pose,yaw,angle}=motion
    // The runway camera stays level below 2 m. At recovery it holds
    // the original touchdown point as the athlete steps away.
    const focusX=g.landingX??x
    let y=motion.y??g.airY
    const early=look&&!warm
    const startY=y??1
    if(early){
      view(g,mode,focusX,startY)
      look.prepare(renderer,scene,camera)
    }
    const legs=look?sprint(stride(g),g):stride(g)
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    const wrap=motion.puckWeight??0
    // A held shape only changes the world pivot. Strides and recovery
    // override the paired legs, even when the base pose is unchanged.
    if(legs!==lastLegs||pose!==lastPose||wrap!==lastWrap){
      // After the feet gather, use the normal overhead hand and shoulder fit.
      rig.applyPose(legs?.pose??pose,false,wrap,legs?.placement?.contact?null:legs)
      body=measure(rig,g.phase==='run'?undefined:'center')
      lastPose=pose
      lastLegs=legs
      lastWrap=wrap
    }
    if(warm&&look&&preview)prepareCourse(preview,rig,body.center,update)
    let anchor=x,patch
    if(legs?.placement){
      const at=entryAnchor(g,rig,body.center,legs.placement)
      anchor=at.x
      y=at.y
      patch=at.patch
    }else if(legs&&g.phase!=='landed'){
      if(g.phase==='run'){
        const planted=body.center.y-body.minY+trackHeight
        y=lerp(planted,Math.max(planted,trackHeight+legs.hipHeight+body.center.y),legs.weight)
      }else{
        // Carry the hips from the release. Once airborne, extending the
        // trailing foot must not push the athlete up a second time.
        const lift=g.airY-launchHeight
        const planted=legs.hipHeight+body.center.y+trackHeight
        y=lerp(y,planted+lift,legs.weight)
      }
      anchor+=legs.weight*body.center.x
    }
    if(look&&!patch)patch=dismountContact(g,rig,body.center)
    if(!g.stance)rig.root.position.copy(body.center).negate()
    person.rotation.set(0,yaw,angle,'ZYX')
    person.position.set(g.stance?.hipX??anchor,g.stance?.hipY??y,0)
    update(g,patch)
    if(shadow){
      const contact=g.phase==='bed',sx=contact?g.plant:anchor
      const shadowY=floor(sx)-(contact?g.depth:0)
      shadow.position.set(sx,shadowY+.008,0)
      shadow.visible=g.phase!=='ready'&&(sx<0||sx>=mat)
      const lift=Math.max(0,y-shadowY-1)
      shadow.material.opacity=.48/(1+lift*1.8)
      shadow.scale.setScalar(.87+.54*lift)
    }
    light(g.phase==='ready'?bedAim:person.position)
    if(!early||Math.max(2,startY)!==Math.max(2,y))view(g,mode,focusX,y)
    // The front view starts at the far end of the runway. Warm both
    // the athlete and the apparatus over the bed before the first frame.
    if(warm){
      warm=false
      const startX=person.position.x
      person.position.x=bedAim.x
      const moveCamera=mode===frontMode||g.phase!=='ready'
      if(moveCamera){
        light(bedAim)
        view({phase:'ready'},mode,0,0)
      }
      draw()
      person.position.x=startX
      if(moveCamera){
        light(g.phase==='ready'?bedAim:person.position)
        view(g,mode,focusX,y)
      }
    }
    // Ready is a separate establishing shot. Its cut to the approach
    // must not count as camera travel across the entire runway.
    draw(sample&&{...sample,view:g.phase==='ready'?-1:mode,v:g.v},g,legs)
  }
}
