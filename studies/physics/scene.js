import * as T from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {attachFace} from '../../pose/face.js'
import {loadDetail} from '../../pose/textile.js'
import card from '../../design/concepts/character-card.png'
import {createTrampoline,TRAMPOLINE} from '../trampoline/model.js'
import {createGym} from './gym.js'
import {measure,sockSupport} from './anatomy.js'
import {bedDeflection,poses,standing} from './flight.js'
import {drops} from './drops.js'

// Only the outer pivot receives world transforms. The athlete's cloth and
// anatomy both evaluate the untransformed rig before each displayed frame.
export async function stage(canvas,exporting=false){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:exporting})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(37,1,.1,60)
  scene.background=new T.Color(0xf3e8d9)
  const gym=createGym(),trampoline=createTrampoline()
  // The visual frame is lower than the simulation's bed. Ease the last
  // part of a deep depression into the space available above the floor.
  let displaySurface
  function fitSurface(surface){
    displaySurface??={...surface,heights:new Float64Array(surface.heights.length)}
    const start=.9,room=TRAMPOLINE.height-.04-start
    for(let i=0;i<surface.heights.length;i++){
      const y=surface.heights[i]
      displaySurface.heights[i]=y>=-start?y:-start+room*Math.tanh((y+start)/room)
    }
    return displaySurface
  }
  const light=new T.DirectionalLight(0xfff6eb,1.55)
  light.position.set(3.5,8,2.4)
  light.castShadow=true
  light.shadow.mapSize.setScalar(exporting?2048:1024)
  Object.assign(light.shadow.camera,{left:-3.9,right:3.9,top:4.5,bottom:-3.4,near:.1,far:15})
  light.shadow.camera.updateProjectionMatrix()
  Object.assign(light.shadow,{normalBias:.004,bias:-.00015,intensity:.52})
  const rim=new T.DirectionalLight(0xfff7eb,1.06)
  rim.position.set(-3,4,-3)
  const person=new T.Group(),rig=createAthlete()
  attachFace(rig.joints.neck)
  person.add(rig.root)
  scene.add(gym,trampoline.root,person,new T.HemisphereLight(0xfffbf7,0xffe8dc,2.18),light,rim)
  if(!await loadDetail(card,()=>{}))throw Error('Could not load athlete fabric')
  function length(p){
    rig.applyPose(p,true)
    const b=measure(rig)
    return b.center.y-b.minY
  }
  const lengths={rest:length(standing),land:length(poses.straight),release:length(poses.takeoff)}
  const {release,land}=lengths
  const offset=new T.Vector3()
  // At horizontal contact, support the trunk and forearms on the bent
  // mesh. Each elbow is farther up the slope than the center of the hip.
  const supports=[['hip',.115],['chest',.132],['elbow',.042],['wrist',.030]]
  function supportedHeight(x){
    let y=-Infinity
    for(const [key,radius] of supports){
      offset.setFromMatrixPosition(rig.joints[key].matrixWorld)
      y=Math.max(y,trampoline.heightAt(x+offset.x,offset.z)+radius-offset.y)
    }
    return y
  }
  const trunk=[['hip',.115],['lumbar',.105],['middle',.117],['chest',.132],['head',.096]]
  const limbs=[['elbow',.042],['wrist',.030],['hand',.024],['knee',.058]]
  function jointHeight(x,joints,points){
    let y=-Infinity
    for(const [key,radius] of points){
      const m=joints[key].matrixWorld.elements
      y=Math.max(y,trampoline.heightAt(x+m[12],m[14])+radius-m[13])
    }
    return y
  }
  function springHeight(state,footX,minY){
    // The solver's ellipsoid is slightly longer than the bent legs and
    // thicker than the actual torso. Transfer the physical gap to the
    // low point of the posed athlete as the webbing comes into reach.
    const x=state.x
    const sockY=Math.max(trampoline.heightAt(footX,-.1),trampoline.heightAt(footX,.1))-minY
    let support=Math.max(sockY,jointHeight(x,rig.joints,trunk))
    for(const side of rig.sides)support=Math.max(support,jointHeight(x,side,limbs))
    if(state.phase==='bed')return support
    const clearance=Math.max(0,state.clearance??state.airY-support)
    return Math.max(support,T.MathUtils.lerp(support+clearance,state.airY,
      T.MathUtils.smoothstep(clearance,0,.5)))
  }
  function render(state,azimuth=0,zoom=1,shot){
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    const motion=state.fall??state
    rig.applyPose(motion.pose,false,.72*(motion.puckWeight??0))
    const body=measure(rig)
    rig.root.position.copy(body.center).negate()
    person.rotation.set(0,motion.yaw,motion.visualAngle??motion.angle,'ZYX')
    // Evaluate the actual rotated contact patch relative to the mass
    // center, including toe roll. This is independent of the camera.
    person.updateMatrixWorld(true)
    const {footX:dx,minY}=sockSupport(rig)
    let bedX
    if(state.fall){
      bedX=motion.bedX
      trampoline.setDeflection(motion.depth,bedX)
      person.position.set(motion.x,motion.y,0)
    }else if(state.surface){
      trampoline.setSurface(state.settings?.progressive?fitSurface(state.surface):state.surface)
      if(state.phase==='bed')bedX=state.support==='feet'?state.x+dx:state.x
      // Keep the rigid body's horizontal position through impact and exit.
      person.position.set(state.x,springHeight(state,state.x+dx,minY),0)
    }else if(state.phase==='air'||state.phase==='miss'){
      trampoline.setDeflection(0)
      const f=state.t/state.duration
      const lift=state.liftHeight??release
      person.position.set(motion.x??motion.freeX,state.airY??(lift+(land-lift)*f+state.h),0)
    }else if(drops[state.support]){
      bedX=state.x
      trampoline.setDeflection(state.depth,bedX)
      person.position.set(bedX,supportedHeight(bedX),0)
    }else{
      bedX=state.plantX??state.x+dx
      trampoline.setDeflection(bedDeflection(state,-minY,lengths),bedX)
      // A leaning athlete's toes can still be above the webbing at the
      // nominal landing plane. Spend that gap before depressing the bed.
      const incoming=state.phase==='bed'&&!state.starting&&state.t<state.duration*.51
      const y=trampoline.heightAt(bedX,.10)-minY
      person.position.set(bedX-dx,incoming?Math.max(y,land-state.depth):y,0)
    }
    const x=person.position.x
    const a=canvas.width/canvas.height
    camera.aspect=a
    if(zoom>1)zoom*=Math.max(1,.95/a)
    // A portrait recording can frame the full flight or track the athlete
    // without changing the player camera or any simulation coordinates.
    // Lift the view over the near pad as the athlete sinks into the bed.
    // The close camera already tracks the body from above.
    // A body or seat landing sinks behind the front pad. Ease toward the
    // higher view on the way in and retrace that path on the rebound.
    const flat=T.MathUtils.smoothstep(Math.abs(Math.sin(motion.angle)),.55,.86)
    const sitting=T.MathUtils.smoothstep(motion.pose.hip,50,85)*
      (1-T.MathUtils.smoothstep(motion.pose.knee,30,70))
    const dropView=state.surface?Math.max(flat,sitting)*(1-T.MathUtils.smoothstep(state.airY,.12,1.5)):
      state.approach?(state.t-state.approach.begin)/state.approach.time*.48:
      !drops[state.support]?0:state.phase==='air'?Math.max(0,1-state.t/.43):
      state.phase==='ready'?1:state.starting?1:Math.min(1,.48+state.t/.32)
    const u=zoom===1&&!shot?(state.fall?Math.min(1,motion.t/.42):dropView):0
    const fallView=u*u*(3-2*u)
    // Ease into full vertical tracking so hands and inverted feet stay
    // in frame even at the top of a six-metre jump.
    const rise=state.h-2.1
    const lift=state.settings?.progressive?
      (rise>.45?rise:Math.max(0,rise+.45)**2/1.8):Math.max(0,state.h-2.35)*.76
    const focus=shot?.focus??(zoom>1?person.position.y:1.73+lift-1.1*fallView)
    const distance=11.6
    const span=shot?.span??Math.max(6.88,6.56/a)/zoom
    camera.fov=2*Math.atan(span*.5/distance)*180/Math.PI
    camera.position.set(distance*Math.sin(azimuth),focus+(shot?.lift??(zoom>1?4.32:1.42+3.3*fallView)),distance*Math.cos(azimuth))
    if(zoom>1)camera.position.x+=x
    camera.lookAt(zoom>1?x:0,focus,0)
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
    return {com:person.position.y,depth:-trampoline.heightAt(bedX??x,0),x,footX:x+dx,bedX,angle:motion.angle}
  }
  return {render,resize(w,h){renderer.setSize(w,h,false)}}
}
