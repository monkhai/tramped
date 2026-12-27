import * as T from 'three'
import {createGym,bayWidth} from '../gym.js'
import {performanceAthlete,lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {apparatus} from './apparatus.js'
import {materials,shadowMap,decal,V} from './materials.js'
import {stride} from './stride.js'
import {entryAnchor} from './entry-contact.js'
import {launchHeight} from './approach.js'
import {smooth,trackHeight,floor,mat} from './course.js'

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
function view(camera,g,mode,x,y,competing){
  const ratio=camera.aspect,side=mode===1,high=mode===2
  if(g.phase==='ready'){
    const f=Math.max(1,(competing?1.36:1.61)/ratio)
    const aim=high||side?new V(1.68,.6,0):new V(1.36,.31,0)
    const eye=high?new V(-2.28,5.99,3.58):side?new V(0,1.68,6.75):new V(-3.37,1.30,3.80)
    if(competing){
      aim.set(2.38,side||high?1.12:1.77,0)
      if(!high&&!side)eye.set(ratio<1?6.75:5.3,2.55,11.75)
      else eye.multiplyScalar(1.39)
    }
    camera.position.copy(aim).addScaledVector(eye,f)
    camera.fov=side?31:high||competing?30:33
    camera.lookAt(aim)
  }else{
    const run=smooth((-x-2.2)/9)
    const finish=smooth((x-2.6)/2.6)
    const attention=smooth((x+6)/7)
    // Track the lane, settle on the bed, and follow the exit. An ankle
    // rolling from heel to toe should not pull the whole room sideways.
    const bedAim=1.48+.19*(x-1.25)
    const next=lerp(bedAim,x+.26,smooth((x-1.17)/3.56))
    const aim=lerp(x+1.44,next,smooth((x+4.6)/4.9))
    const azimuth=side?0:lerp(-.155,.31,run)+finish*.18
    const follow=smooth((y-2.0)/2.8)
    const focus=lerp(1.23,1.74,attention)-.41*finish*(1-follow)+1.38*follow
    const wide=lerp(4.32,5.39,attention)-.55*finish*(1-follow)+.43*follow
    const distance=10.4
    const span=Math.max(wide,7.25/ratio)
    camera.fov=2*Math.atan(span*.5/distance)*180/Math.PI
    if(high){
      // See past the near pad at full compression and keep the foot patch
      // and landing zones in view while scrubbing a pass.
      const target=1.03+follow*.75
      camera.position.set(aim-1.34,target+7.98,6.62)
      camera.lookAt(aim,target,0)
    }else{
      camera.position.set(aim+distance*Math.sin(azimuth),focus+(side?.85:1.68)+finish*.86,distance*Math.cos(azimuth))
      camera.lookAt(aim,focus,0)
    }
  }
  camera.updateProjectionMatrix()
}

export async function arena(canvas,window,{embedded=false,arenas,look}={}){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,65)
  scene.background=new T.Color(0xf3e8d9)
  const athlete=performanceAthlete(arenas?.athlete)
  const light=lighting(scene,renderer,false),bedAim=new V(1.4,.5,0)
  const shadowTexture=shadowMap()
  let update
  function install(group,entry){
    camera.far=entry?110:65
    update=apparatus(group,materials(entry,shadowTexture),window,entry,look)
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
  const shadow=decal(scene,shadowTexture,1.17,.42,0,0,0)
  let warm=!!look||!!document.querySelector('.games-link')
  function draw(){
    if(look)look.draw(renderer,scene,camera)
    else renderer.render(scene,camera)
  }
  let prevW,prevH,prevRatio,lastPose,lastLegs,lastWrap,body
  return (g,mode=0)=>{
    // On iPhone the controls can sit below the picture or over its corners.
    const width=embedded?canvas.clientWidth:innerWidth
    const height=embedded?canvas.clientHeight:innerHeight
    if(!width||!height)return
    if(width!==prevW||height!==prevH||prevRatio!==devicePixelRatio){
      camera.aspect=width/height
      const scale=look?look.scale(width,height,devicePixelRatio):Math.min(devicePixelRatio,embedded?1.65:1.8,
        Math.sqrt((embedded?950000:3000000)/(width*height)))
      renderer.setDrawingBufferSize(width,height,scale)
      prevW=width
      prevH=height
      prevRatio=devicePixelRatio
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
      view(camera,g,mode,focusX,startY,arenas?.competing)
      look.prepare(renderer,scene,camera)
    }
    const legs=stride(g)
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
    if(!g.stance)rig.root.position.copy(body.center).negate()
    person.rotation.set(0,yaw,angle,'ZYX')
    person.position.set(g.stance?.hipX??anchor,g.stance?.hipY??y,0)
    update(g,patch)
    const contact=g.phase==='bed',sx=contact?g.plant:anchor
    const shadowY=floor(sx)-(contact?g.depth:0)
    shadow.position.set(sx,shadowY+.008,0)
    shadow.visible=g.phase!=='ready'&&(sx<0||sx>=mat)
    const lift=Math.max(0,y-shadowY-1)
    shadow.material.opacity=(look?.19:.48)/(1+lift*1.8)
    shadow.scale.setScalar(.87+.54*lift)
    light(g.phase==='ready'?bedAim:person.position)
    if(!early||Math.max(2,startY)!==Math.max(2,y))view(camera,g,mode,focusX,y,arenas?.competing)
    // From Ready the gymnast is offscreen. A direct link to the replay
    // starts at the other end of the runway with the bed offscreen.
    // Warm both in one view before presenting the first real frame.
    if(warm){
      warm=false
      const startX=person.position.x
      person.position.x=bedAim.x
      if(g.phase!=='ready'){
        light(bedAim)
        view(camera,{phase:'ready'},mode,0,0,arenas?.competing)
      }
      draw()
      person.position.x=startX
      if(g.phase!=='ready'){
        light(person.position)
        view(camera,g,mode,focusX,y,arenas?.competing)
      }
    }
    draw()
  }
}
