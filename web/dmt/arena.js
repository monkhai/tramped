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
import {smooth,trackHeight,floor,mat} from './course.js'
import {courseView,bedPreview} from './camera.js'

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
  const point=new V()
  return (g,mode=0,detail=false,mountFrames,sample)=>{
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
    camera.zoom=look?(canvas.magnification??1):1
    // Only the embedded phone layout places the timing bar over the canvas.
    const inset=!look&&embedded&&innerWidth>=560&&innerWidth>innerHeight?Math.min(.23,74/height):0
    function view(g,mode,x,y){
      courseView(camera,g,mode,x,y,arenas?.competing,look?.bounds,detail,inset)
    }
    const motion=g.fall??g
    const {x,pose,yaw,angle}=motion
    // The runway camera stays level during strides. At recovery it holds
    // the original touchdown point as the athlete steps away.
    const focusX=g.landingX??x
    let y=motion.y??g.airY
    const early=look&&!warm
    const startY=y??1
    if(early){
      view(g,mode,focusX,startY)
      look.prepare(renderer,scene,camera)
    }
    // Start with the same planted feet as frame zero of the approach.
    // The idle simulation's launch height would sink the socks into the lane.
    const strideState=look&&g.phase==='ready'?{phase:'run',x}:g
    const legs=look?sprint(stride(strideState),strideState):stride(g)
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
      body=measure(rig,strideState.phase==='run'?undefined:'center')
      lastPose=pose
      lastLegs=legs
      lastWrap=wrap
    }
    if(warm&&look&&preview)prepareCourse(preview,rig,body.center,update)
    let anchor=x,patch
    if(g.phase==='bed'&&g.flatStroke){
      patch={level:g.footLevel,strength:g.worlds?smooth(-g.hullY/.04):smooth(g.depth/.08)}
    }
    if(legs?.placement){
      const at=entryAnchor(g,rig,body.center,legs.placement)
      anchor=at.x
      y=at.y
      patch=at.patch
    }else if(legs&&g.phase!=='landed'){
      if(strideState.phase==='run'){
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
    const overview=bedPreview(g,mode,look?.bounds)
    light(overview?bedAim:person.position)
    // The close-up and Worlds projections also move below shoulder height.
    if(!early||startY!==y)view(g,mode,focusX,y)
    // Warm the athlete and apparatus together, even when the camera
    // opens at the far end of the runway.
    if(warm){
      warm=false
      const startX=person.position.x
      person.position.x=bedAim.x
      if(!overview){
        light(bedAim)
        view({phase:'ready'},mode,0,0)
      }
      draw()
      person.position.x=startX
      if(!overview){
        light(person.position)
        view(g,mode,focusX,y)
      }
    }
    // A cut from the apparatus to the approach must not count as
    // camera travel across the entire runway.
    draw(sample&&{...sample,view:overview?-1:mode,zoom:camera.zoom,v:g.v},g,legs)
    // A late input can change the replay. Keep the positions that were
    // actually drawn, including the entry anchor and the moving camera.
    if(mountFrames&&!g.ended&&(g.phase==='hurdle'||g.leg==='Mount'||g.leg==='Entry'||g.leg==='Spotter')){
      const row={shownMs:Math.round(g.total*100000)/100,phase:g.phase,leg:g.leg||undefined,
        camera:mode,anchorMm:[Math.round(anchor*1000),Math.round(y*1000)]}
      for(const name of ['hip','head','ankle']){
        point.setFromMatrixPosition(rig.joints[name].matrixWorld)
        row[name+'Mm']=[Math.round(point.x*1000),Math.round(point.y*1000)]
        point.project(camera)
        row[name+'Px']=[Math.round((1+point.x)*width/2),Math.round((1-point.y)*height/2)]
      }
      mountFrames.push(row)
    }
  }
}
