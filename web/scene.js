import * as T from 'three'
import {performanceAthlete,lighting} from './visuals/athlete.js'
import {contactSheet,soleSupport,springPlacement} from './visuals/contact.js'
import {springFrame} from './visuals/spring-frame.js'
import {springCamera} from './visuals/camera.js'
import {seatView} from './visuals/seat.js'
import {contactLight} from './visuals/contact-light.js'
import {createTrampoline,TRAMPOLINE} from '../studies/trampoline/model.js'
import {setPadColor} from '../studies/trampoline/pads.js'
import {createGym} from './gym.js'
import {measure,sockSupport} from './anatomy.js'
import {bedDeflection,poses,standing} from './flight.js'
import {drops} from './drops.js'

// Only the outer pivot receives world transforms. The athlete's cloth and
// anatomy both evaluate the untransformed rig before each displayed frame.
export async function stage(canvas,exporting=false,arenas,athlete=arenas?.athlete,look){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:exporting,powerPreference:look?'high-performance':'default'})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(37,1,.1,look?115:60)
  scene.background=new T.Color(0xf3e8d9)
  // Let texture loading overlap construction of the court and apparatus.
  const gymnast=performanceAthlete(athlete)
  const trampoline=createTrampoline()
  look?.trampoline(trampoline)
  const gym=arenas?arenas.mount(createGym,(_,entry)=>{
    setPadColor(trampoline.pads,entry?.pad)
  },look):createGym()
  const fitSurface=contactSheet(trampoline,TRAMPOLINE.height)
  const aim=lighting(scene,renderer,exporting,look?.keyPosition)
  const person=new T.Group(),rig=await gymnast
  canvas.setAttribute?.('aria-label',(rig.female?'Female':'Male')+' gymnast on the trampoline')
  arenas?.dress?.(rig)
  const supportSocks=soleSupport(rig,trampoline.bed)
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
  const trunk=[['hip',.115],['lumbar',.105],['middle',.117],['chest',.132],['head',.096]]
  const limbs=[['elbow',.042],['wrist',.030],['hand',.024],['knee',.058]]
  function jointHeight(x,joints,points,contact){
    for(const [key,radius] of points){
      const m=joints[key].matrixWorld.elements
      const reach=radius-m[13]
      contact.extent=Math.max(contact.extent,reach)
      contact.height=Math.max(contact.height,trampoline.heightAt(x+m[12],m[14])+reach)
    }
  }
  function springHeight(state,minY){
    // The solver's ellipsoid is slightly longer than the bent legs and
    // thicker than the actual torso. Transfer the physical gap to the
    // low point of the posed athlete as the webbing comes into reach.
    const x=state.x
    const contact={extent:-minY,height:-Infinity}
    jointHeight(x,rig.joints,trunk,contact)
    for(const side of rig.sides)jointHeight(x,side,limbs,contact)
    if(state.clearance<.8||state.airY<=2)contact.height=supportSocks(x,contact.height)
    return contact
  }
  let lastPose,lastWrap,fitted,body
  function render(state,azimuth=0,zoom=1,shot){
    const wide=!shot&&look&&zoom<1
    const scale=look?(canvas.magnification??1):1
    const sample=look&&!shot?{
      source:state.fall??state.dynamics??state,view:wide?'wide':azimuth,zoom:scale,
      time:state.fall?.t??state.total-(state.previousFrame?state.stepSize*(1-state.fraction):0),
      speed:state.timeScale,v:state.v
    }:null
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    const surface=state.surface&&!state.fall
    if(surface){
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
    if(wide)look.wide(camera,arenas?.competing)
    else if(tracking&&look)look.track(camera,state,azimuth,zoom,arenas?.competing)
    else if(tracking)springCamera(camera,state,azimuth,zoom,canvas.magnification)
    if(wide||tracking)look?.prepare(renderer,scene,camera)
    if(surface)Object.assign(state,fitSurface(state))
    const motion=state.fall??state
    const sourcePose=state.fall?motion.pose:seatView(state,trampoline.heightAt)
    const pose=!surface||!sample?sourcePose:state.firstDrop?
      look.firstDrop(sourcePose,sample.time):look.reach(sourcePose,state)
    const wrap=motion.puckWeight??0
    // Held poses share one deformation across the entire rotation. Each
    // seat contact needs fresh vertices before following the moving bed.
    if(pose!==lastPose||wrap!==lastWrap||fitted?.sit){
      // The preparation only changes arms and head. Keep the original
      // reference centre for the drop and all visible support readings.
      if(sourcePose!==pose){
        rig.applyPose(sourcePose,true,wrap)
        body=measure(rig,'center')
      }
      fitted=rig.applyPose(pose,false,wrap)
      if(sourcePose===pose)body=measure(rig,'center')
      lastPose=pose;lastWrap=wrap
    }
    rig.root.position.copy(body.center).negate()
    // In rig space +X is forward and +Z is the athlete's right.
    person.rotation.set(0,-motion.yaw,motion.visualAngle??motion.angle,'ZYX')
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
      if(state.phase==='bed')bedX=state.x
      // Keep the rigid body's horizontal position through impact and exit.
      const contact=springHeight(state,minY)
      const {height,plant}=springPlacement(state,rig.joints,trampoline.heightAt,fitted.sit,contact)
      person.position.set(state.x,height,0)
      if(plant){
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
    aim(person.position)
    person.updateMatrixWorld(true)
    const x=person.position.x
    if(!wide&&!tracking)frameStudy(state,motion,pose,x,azimuth,zoom,shot)
    // A planted sock rolls over the forefoot as the ankle straightens.
    // Fit only the surfaces seen by the camera and the shadow caster.
    // Support, the mass centre and the returned readings use the rig above.
    if(look)look.draw(renderer,scene,camera,{shadows,state,fitted,sample})
    else{
      shadows()
      renderer.render(scene,camera)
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
