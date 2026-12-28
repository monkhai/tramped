import * as T from 'three'
import {createGym,bayWidth} from '../gym.js'
import {performanceAthlete,lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {apparatus} from './apparatus.js'
import {materials,shadowMap,decal,V} from './materials.js'
import {view} from './camera.js'
import {stride} from './stride.js'
import {entryAnchor} from './entry-contact.js'
import {launchHeight} from './approach.js'
import {smooth,trackHeight,floor,mat} from './course.js'

const lerp=T.MathUtils.lerp
function training(){
  const scene=new T.Group()
  const gym=createGym({lane:true})
  gym.position.y=1.15
  scene.add(gym)
  for(const x of [-bayWidth,bayWidth]){
    const extension=gym.clone()
    extension.position.x=x
    scene.add(extension)
  }
  return scene
}

export async function arena(canvas,window,{embedded=false,arenas}={}){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,65)
  scene.background=new T.Color(0xf3e8d9)
  const athlete=performanceAthlete(arenas?.athlete)
  const light=lighting(scene,renderer,false),bedAim=new V(1.4,.5,0)
  const shadowTexture=shadowMap()
  let update
  function install(group,entry){
    camera.far=entry?110:65
    update=apparatus(group,materials(entry,shadowTexture),window,entry)
  }
  if(arenas)scene.add(arenas.mount(training,install))
  else{
    scene.add(training())
    install(scene)
  }
  const person=new T.Group(),rig=await athlete
  canvas.setAttribute('aria-label',(rig.female?'Female':'Male')+' gymnast on the Double Mini approach and landing zone')
  arenas?.dress?.(rig)
  person.add(rig.root)
  scene.add(person)
  const shadow=decal(scene,shadowTexture,1.17,.42,0,0,0)
  let warm=!!document.querySelector('.games-link')
  let prevW,prevH,lastPose,lastLegs,lastWrap,body
  const point=new V()
  return (g,mode=0,detail=false,mountFrames)=>{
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
      patch={level:g.footLevel,strength:g.worlds?smooth(-g.hullY/.04):smooth(g.depth/.08)}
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
    const topInset=embedded&&innerWidth>=560&&innerWidth>innerHeight?Math.min(.23,74/height):0
    view(camera,g,mode,focusX,y,detail,topInset,arenas?.competing)
    // The ready camera faces an empty bed. Draw the rig in view once
    // before the first frame is presented so the GPU uploads its textures
    // and compiles its skinning shaders before a timed run can start.
    if(warm&&g.phase==='ready'){
      warm=false
      person.position.x=bedAim.x
      renderer.render(scene,camera)
      person.position.x=anchor
    }
    renderer.render(scene,camera)
    // A late input can change the replay. Keep the positions that were
    // actually drawn, including the entry anchor and the moving camera.
    if(mountFrames&&!g.ended&&(g.phase==='hurdle'||g.leg==='Mount'||g.leg==='Entry'||g.leg==='Spotter')){
      const sample={shownMs:Math.round(g.total*100000)/100,phase:g.phase,leg:g.leg||undefined,
        camera:mode,anchorMm:[Math.round(anchor*1000),Math.round(y*1000)]}
      for(const name of ['hip','head','ankle']){
        point.setFromMatrixPosition(rig.joints[name].matrixWorld)
        sample[name+'Mm']=[Math.round(point.x*1000),Math.round(point.y*1000)]
        point.project(camera)
        sample[name+'Px']=[Math.round((1+point.x)*width/2),Math.round((1-point.y)*height/2)]
      }
      mountFrames.push(sample)
    }
  }
}
