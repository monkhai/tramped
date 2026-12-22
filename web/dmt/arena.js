import * as T from 'three'
import {createGym,bayWidth} from '../gym.js'
import {performanceAthlete,lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {apparatus} from './apparatus.js'
import {materials,decal,V} from './materials.js'
import {stride} from './stride.js'
import {entryAnchor} from './entry-contact.js'
import {launchHeight} from './approach.js'
import {smooth,trackHeight,floor,mat} from './course.js'

const lerp=T.MathUtils.lerp
function venue(scene){
  const gym=createGym({lane:true})
  gym.position.y=1.15
  scene.add(gym)
  for(const x of [-bayWidth,bayWidth]){
    const extension=gym.clone()
    extension.position.x=x
    scene.add(extension)
  }
}
function view(camera,g,mode,x,y,detail){
  const ratio=camera.aspect,side=mode===1,high=mode===2
  if(g.phase==='ready'){
    const f=Math.max(1,1.61/ratio)
    const aim=new V(1.68,.6,0)
    const eye=high?new V(-2.28,5.99,3.58):side?new V(0,1.68,6.75):new V(-4.18,2.04,5.02)
    camera.position.copy(aim).addScaledVector(eye,f)
    camera.fov=side?31:30
    camera.lookAt(aim)
  }else{
    const run=smooth((-x-2.2)/9)
    const finish=smooth((x-2.6)/2.6)
    const attention=smooth((x+6)/7)
    // Track the lane, settle on the bed, and follow the exit. An ankle
    // rolling from heel to toe should not pull the whole room sideways.
    const bedAim=1.48+.19*(x-1.25)
    const next=lerp(bedAim,x+.26,smooth((x-1.17)/3.56))
    // Only the slow-motion contact study comes in close. Hold the bed
    // steady during loading and ease back out as the gymnast leaves it.
    const zoom=detail?smooth((3.75-y)/1.65)*(1-smooth((x-2.4)/1.1)):0
    const aim=lerp(lerp(x+1.44,next,smooth((x+4.6)/4.9)),1.92,zoom)
    const azimuth=side?0:lerp(-.155,.31,run)+finish*.18
    const follow=smooth((y-2.0)/2.8)
    const focus=lerp(1.23,1.74,attention)-.41*finish*(1-follow)+1.38*follow-.39*zoom
    const wide=lerp(4.32,5.39,attention)-.55*finish*(1-follow)+.43*follow
    const distance=10.4
    const span=lerp(Math.max(wide,7.25/ratio),Math.max(ratio<1?3.6:4.2,3.28/ratio),zoom)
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

export async function arena(canvas,window,{embedded=false}={}){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,65)
  scene.background=new T.Color(0xf3e8d9)
  const athlete=performanceAthlete()
  venue(scene)
  const light=lighting(scene,renderer,false),bedAim=new V(1.4,.5,0)
  const m=materials(),update=apparatus(scene,m,window)
  const person=new T.Group(),rig=await athlete
  person.add(rig.root)
  scene.add(person)
  const shadow=decal(scene,m.shadow,1.17,.42,0,0,0)
  let prevW,prevH,lastPose,lastLegs,lastWrap,body
  return (g,mode=0,detail=false)=>{
    // On iPhone the controls can sit below the picture or over its corners.
    const width=embedded?canvas.clientWidth:innerWidth
    const height=embedded?canvas.clientHeight:innerHeight
    if(!width||!height)return
    if(width!==prevW||height!==prevH){
      camera.aspect=width/height
      renderer.setPixelRatio(Math.min(devicePixelRatio,embedded?1.65:1.8,
        Math.sqrt((embedded?950000:3000000)/(width*height))))
      renderer.setSize(width,height,false)
      prevW=width
      prevH=height
    }
    const motion=g.fall??g
    const {x,pose,yaw,angle}=motion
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
    let y=motion.y??g.airY
    let anchor=x,patch
    if(g.phase==='bed'&&g.flatStroke){
      patch={level:g.footLevel,strength:smooth(g.depth/.08)}
    }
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
    shadow.material.opacity=.48/(1+lift*1.8)
    shadow.scale.setScalar(.87+.54*lift)
    // Keep the mat fixed in the frame so the direction and distance of
    // a recovery step are visible against the original touchdown point.
    const focusX=g.landingX??x
    light(g.phase==='ready'?bedAim:person.position)
    view(camera,g,mode,focusX,y,detail)
    renderer.render(scene,camera)
  }
}
