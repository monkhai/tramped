import * as T from 'three'
import {createGym,bayWidth} from '../gym.js'
import {performanceAthlete,lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {shadowMap,decal} from '../dmt/materials.js'
import {smooth,trackHeight,matHeight} from '../dmt/course.js'
import {apparatus} from './apparatus.js'
import {mix,deck,handMat,tableLength} from './course.js'

function training(){
  const group=new T.Group()
  const gym=createGym({lane:true})
  gym.position.y=1.15
  group.add(gym)
  for(const x of [-bayWidth,bayWidth]){
    const bay=gym.clone()
    bay.position.x=x
    group.add(bay)
  }
  return group
}

// Cache only the local mesh deformation. The same world transform is
// applied when seeking backwards, watching a demo or playing live.
export function gymnast(scene,rig){
  const pivot=new T.Group()
  pivot.add(rig.root)
  scene.add(pivot)
  let lastPose,lastLegs,lastWrap,center
  return g=>{
    const {pose,puckWeight,stance,flex}=g
    const legs=stance??g.legs
    if(pose!==lastPose||legs!==lastLegs||puckWeight!==lastWrap){
      pivot.rotation.set(0,0,0)
      pivot.position.set(0,0,0)
      rig.root.position.set(0,0,0)
      pivot.updateMatrixWorld(true)
      // Undo the display rig's overhead pronation while supporting
      // weight. The measuring and fitted wrists then face the same way.
      const w=legs?0:flex*smooth((pose.shoulder-93)/86)
      const body=w?{...pose,shoulderTwist:pose.shoulderTwist+16*w,
        elbowTwist:pose.elbowTwist+62*w,wristTwist:pose.wristTwist+12*w}:pose
      rig.applyPose(body,false,puckWeight,legs)
      center=measure(rig,'center').center
      lastPose=pose
      lastLegs=legs
      lastWrap=puckWeight
    }
    if(!stance)rig.root.position.copy(center).negate()
    pivot.rotation.set(0,g.yaw,g.angle,'ZYX')
    pivot.position.set(stance?.hipX??g.x,stance?.hipY??g.airY,0)
    return pivot.position
  }
}

function view(camera,g,mode){
  const ready=g.phase==='ready',side=mode===1,high=mode===2
  const narrow=camera.aspect<.85
  const x=g.landingX??g.x
  const approach=smooth((x+11)/8)
  const landing=smooth((x-1.85)/2.85)
  const up=smooth((g.airY-1.35)/1.67)
  const ahead=narrow?.47:1.27
  const aim=ready?-.07:x+ahead*(1-landing)*mix(1,.6,approach)
  const focus=ready?1.70:1.04+.37*approach+.91*up-.43*landing
  const angle=side?0:high?-.27:ready?.50:mix(.42,-.17,approach)+.44*landing
  const elevation=high?.83:side?.034:ready?.21:.14+.13*landing
  const distance=ready?7.4:11
  const radius=distance*Math.cos(elevation)
  const wide=ready?4.83:mix(4.15,5.30,approach)+.73*up-.94*landing
  const span=Math.max(wide,(ready?3.45:4.1)/camera.aspect)*(high?1.14:1)
  // The deck lives outside the scene. Keep the table and landing
  // clear of the short prompt along the bottom of the camera.
  const y=focus-span*(narrow?.035:.052)
  camera.position.set(aim+radius*Math.sin(angle),y+distance*Math.sin(elevation),radius*Math.cos(angle))
  camera.lookAt(aim,y,0)
  camera.fov=2*Math.atan(span*.5/distance)*180/Math.PI
  camera.updateProjectionMatrix()
}

export async function arena(canvas,arenas,height){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,110)
  scene.background=new T.Color(0xefe2d0)
  const athlete=performanceAthlete(arenas.athlete)
  const light=lighting(scene,renderer,false)
  let update
  scene.add(arenas.mount(training,(root,entry)=>{
    update=apparatus(root,height,entry,shadowMap())
  }))
  const rig=await athlete
  canvas.setAttribute('aria-label',(rig.female?'Female':'Male')+' gymnast on the vault runway, table and landing mat')
  arenas.dress(rig)
  const draw=gymnast(scene,rig)
  const shadow=decal(scene,shadowMap(),1.28,.51,0,0,0)
  let width,heightPx
  return (g,mode)=>{
    if(width!==canvas.clientWidth||heightPx!==canvas.clientHeight){
      width=canvas.clientWidth
      heightPx=canvas.clientHeight
      if(!width||!heightPx)return
      camera.aspect=width/heightPx
      renderer.setPixelRatio(Math.min(devicePixelRatio,1.8,Math.sqrt(3000000/(width*heightPx))))
      renderer.setSize(width,heightPx,false)
    }
    update(g)
    const pos=draw(g)
    const ready=g.phase==='ready'
    const x=g.support==='feet'?g.matX:g.support?g.contactX:g.x
    const top=ready||g.support==='table'?height:g.support==='board'?deck-g.depth:
      g.support==='runway'?handMat:x>=tableLength?matHeight-g.matDent:trackHeight
    const lift=Math.max(0,g.airY-top-1)
    shadow.visible=g.support!==''||x>=tableLength||x<g.plan.board-.90
    shadow.position.set(x,top+.005,0)
    shadow.material.opacity=.46/(1+2.3*lift)
    shadow.scale.setScalar(g.support==='table'?.51:.88+.45*lift)
    light(pos)
    view(camera,g,mode)
    renderer.render(scene,camera)
  }
}
