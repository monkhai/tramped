import * as T from 'three'
import {contactSheet,springSupport,springPlacement} from './visuals/contact.js'
import {springFrame} from './visuals/spring-frame.js'
import {samePose} from './visuals/positions.js'
import {springCamera} from './visuals/camera.js'
import {frontView} from './visuals/front.js'
import {seatView} from './visuals/seat.js'
import {contactLight} from './visuals/contact-light.js'
import {TRAMPOLINE} from '../studies/trampoline/model.js'
import {setPadColor} from '../studies/trampoline/pads.js'
import {createGym} from './gym.js'
import {measure,sockSupport} from './anatomy.js'
import {bedDeflection,poses,standing} from './flight.js'
import {drops} from './drops.js'

// Both renderers use the same view, contact logic and camera. The caller
// prepares the gymnast asynchronously on the web and synchronously on iOS.
export function createView(canvas,renderer,arenas,look){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(37,1,.1,look?115:60)
  scene.background=new T.Color(0xf3e8d9)
  return {canvas,renderer,arenas,look,scene,camera}
}

export function mountGym(trampoline,arenas,look){
  return arenas?arenas.mount(createGym,(_,entry)=>{
    setPadColor(trampoline.pads,entry?.pad)
  },look):createGym()
}

// Only the outer pivot receives world transforms. The athlete's cloth and
// anatomy both evaluate the untransformed rig before each displayed frame.
export function playStage(view,trampoline,gym,rig,aim){
  const {canvas,renderer,arenas,look,scene,camera}=view
  const fitSurface=contactSheet(trampoline,TRAMPOLINE.height)
  const person=new T.Group()
  canvas.setAttribute?.('aria-label',(rig.female?'Female':'Male')+' gymnast on the trampoline')
  arenas?.dress?.(rig)
  const springHeight=springSupport(rig,trampoline)
  person.add(rig.root)
  scene.add(gym,trampoline.root,person)
  look?.light(scene,rig,trampoline)
  const shadows=look?look.contact(trampoline,rig):contactLight(trampoline,rig)
  if(look)aim(person.position)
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
  let lastPose,fitted,body
  function render(state,azimuth=0,zoom=1,shot){
    const game=state
    // The contact reviewer can redraw the actual pose delivered to the
    // renderer, including a frame that preceded a late input correction.
    const recorded=typeof __CONTACT_REVIEW__!=='undefined'&&__CONTACT_REVIEW__&&game.picture
    const wide=!shot&&look&&zoom<1
    const scale=look?(canvas.magnification??1):1
    const sample=look&&!shot?{
      source:state.fall??state.dynamics??state,view:canvas.frameCamera??(wide?'wide':azimuth),zoom:scale,
      time:state.fall?.t??state.total-(state.previousFrame?state.stepSize*(1-state.fraction):0),
      speed:state.timeScale,v:state.v
    }:null
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    const surface=state.surface&&!state.fall
    if(recorded)state={...recorded}
    else if(surface){
      const frame=springFrame(state)
      if(look){
        frame.finishing=!!state.outBounce?.pose
        frame.touchPose=state.stroke?.touch
        frame.stroke=state.stroke
        frame.incomingSpin=state.incomingSpin
        frame.count=state.count
        frame.time=sample?.time
        frame.firstDrop=!shot&&(state.phase==='ready'||(state.phase==='air'&&state.starting))
      }
      state=frame
    }
    // The replay camera depends only on the interpolated flight. Send
    // the hall to the GPU before fitting the webbing, cloth and limbs.
    camera.aspect=canvas.width/canvas.height
    camera.zoom=!look&&arenas?.competing&&zoom<=1?(zoom<1?.66:.85):scale
    const tracking=!shot&&state.cameraDrop!=null
    if(tracking&&canvas.frameCamera)canvas.frameCamera(camera,state)
    else if(wide)look.wide(camera,arenas?.competing)
    else if(tracking&&look)look.track(camera,state,azimuth,zoom,arenas?.competing)
    else if(tracking)springCamera(camera,state,azimuth,zoom,canvas.magnification)
    if(wide||tracking)look?.prepare(renderer,scene,camera)
    if(surface)Object.assign(state,fitSurface(state))
    const motion=state.fall??state
    const sourcePose=recorded?recorded.pose:state.fall?motion.pose:state.frontWeight?
      frontView(state,trampoline.heightAt,rig.female):seatView(state,trampoline.heightAt)
    const ordinary=recorded||!surface||!sample?sourcePose:state.firstDrop?
      look.firstDrop(sourcePose,sample.time):look.reach(sourcePose,state)
    const draft=!recorded&&surface&&sample&&look.previewContact?.(game,state,ordinary)
    // A matched foot can finish unfolding ahead of the collision pose.
    if(draft&&state.supportLevel!=null)Object.assign(state,fitSurface(state))
    const pose=draft?.pose??ordinary
    // Held poses share one deformation across the entire rotation. Each
    // seat contact needs fresh vertices before following the moving bed.
    const changed=(look?pose!==lastPose:!samePose(pose,lastPose))||fitted?.sit
    if(changed){
      // The preparation only changes arms and head. Keep the original
      // reference centre for the drop and all visible support readings.
      if(!draft&&sourcePose!==pose){
        rig.applyPose(sourcePose,true)
        body=measure(rig,'center')
      }
      fitted=rig.applyPose(pose,false)
      if(draft||sourcePose===pose)body=measure(rig,'center')
      lastPose=pose
    }
    rig.root.position.copy(recorded?recorded.center:body.center).negate()
    // In rig space +X is forward and +Z is the athlete's right.
    person.rotation.set(0,-motion.yaw,motion.visualAngle??motion.angle,'ZYX')
    // Evaluate the actual rotated contact patch relative to the mass
    // center, including toe roll. This is independent of the camera.
    person.updateMatrixWorld(true)
    const {footX:dx,minY}=sockSupport(rig)
    let bedX,handPlant
    const cameraX=state.x
    if(state.fall){
      bedX=motion.bedX
      trampoline.setDeflection(motion.depth,bedX)
      person.position.set(motion.x,motion.y,0)
    }else if(state.surface){
      if(state.phase==='bed')bedX=state.x
      // Keep the rigid body's horizontal position through impact and exit.
      const {height,plant}=recorded||(draft
        ? draft.place(state,rig,springHeight,minY,trampoline.heightAt,fitted.sit)
        : springPlacement(state,rig.joints,trampoline.heightAt,fitted.sit,springHeight(state,minY)))
      if(recorded)state.x=recorded.placedX
      person.position.set(state.x,height,0)
      if(plant){
        handPlant=plant
        person.updateMatrixWorld(true)
        rig.plantHands?.(trampoline.heightAt,plant)
      }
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
    if(look)aim(person.position)
    person.updateMatrixWorld(true)
    const x=person.position.x
    if(!wide&&!tracking)frameStudy(state,motion,pose,x,azimuth,zoom,shot)
    // A planted sock rolls over the forefoot as the ankle straightens.
    // Fit only the surfaces seen by the camera and the shadow caster.
    // Support, the mass centre and the returned readings use the rig above.
    if(look)look.draw(renderer,scene,camera,{shadows,state,fitted,sample})
    else{
      shadows()
      aim?.(person.position,camera,trampoline.root,person,changed)
      renderer.render(scene,camera)
    }
    if(typeof __CONTACT_REVIEW__!=='undefined'&&__CONTACT_REVIEW__){
      look?.reviewFrame?.(game,state,pose,body.center,person.position,handPlant,cameraX,camera,rig)
    }
    return {com:person.position.y,depth:-trampoline.heightAt(bedX??x,0),x,footX:x+dx,bedX,angle:motion.angle}
  }
  // Authored shots, single-pose studies and the older practice modes
  // have no replayable camera track. Preserve their original framing.
  function frameStudy(state,motion,pose,x,azimuth,zoom,shot){
    const a=camera.aspect
    const flat=T.MathUtils.smoothstep(Math.abs(Math.sin(motion.angle)),.55,.86)
    const sitting=Math.max(fitted.sit,T.MathUtils.smoothstep(pose.hip,50,85)*
      (1-T.MathUtils.smoothstep(pose.knee,30,70)))
    const dropView=state.surface?Math.max(
      flat*(1-T.MathUtils.smoothstep(state.airY,.12,1.50)),
      sitting*(1-T.MathUtils.smoothstep(state.airY,-.18,3.67))):
      state.approach?(state.t-state.approach.begin)/state.approach.time*.48:
      !drops[state.support]?0:state.phase==='air'?Math.max(0,1-state.t/.43):
      state.phase==='ready'?1:state.starting?1:Math.min(1,.48+state.t/.32)
    const u=zoom>=1&&!shot?(state.fall?Math.min(1,motion.t/.42):dropView):0
    const fallView=state.surface&&!state.fall?u:u*u*(3-2*u)
    // Ease into full vertical tracking so hands and inverted feet stay
    // in frame even at the top of a six-metre jump.
    const wide=zoom<1
    const rise=state.h-(wide?2.1:.60)
    const lift=rise>.62?rise:Math.max(0,rise+.62)**2/2.48
    const focus=shot?.focus??(zoom>1?person.position.y:(wide?1.73:1.12)+lift-1.03*fallView)
    const distance=shot?.distance??(wide?11.6:10.4)
    const base=wide?6.88:zoom>1?6.14/zoom:4.22+1.04*T.MathUtils.smoothstep(state.h,0,3.66)-.86*fallView
    const span=shot?.span??Math.max(base,(zoom>1?2.52:6.42)/a)
    // Tilt about the viewing target. Hold the gymnast's scale as the
    // camera rises to clear the rail, keeping the lens below the rafters.
    const pitch=shot?.lift??T.MathUtils.lerp(zoom>1?3.48:1.74,11.84,fallView)
    const lens=shot?1:T.MathUtils.clamp((8.36-focus)/pitch,.22,1)
    camera.position.set(distance*lens*Math.sin(azimuth),focus+pitch*lens,distance*lens*Math.cos(azimuth))
    const radius=shot?distance:Math.hypot(distance,pitch)
    camera.fov=2*Math.atan(span*.5/(radius*lens))*180/Math.PI
    if(zoom>1)camera.position.x+=x
    camera.lookAt(zoom>1?x:0,focus,0)
    camera.updateProjectionMatrix()
  }
  return {render,resize(w,h){renderer.setSize(w,h,false)}}
}
