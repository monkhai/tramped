import {MathUtils,Vector3 as V} from 'three'
import {mat,smooth} from './course.js'
import {followHeight,zoomFollow} from '../visuals/camera.js'

const {lerp}=MathUtils
export const sideMode=1,frontMode=3

// Desktop Side and Front open on the runner. Keep the apparatus
// overview for the other angles and the embedded course.
export function bedPreview(g,mode,bounds){
  return g.phase==='ready'&&mode!==frontMode&&!(mode===sideMode&&bounds)
}

// Dolly backwards with the runner instead of looking down the full
// twenty-metre lane. Rise above the near pad as the mount comes into
// view, then hold a steady line down the centre of the landing strip.
function frontView(camera,x,y){
  const approach=smooth((x+10)/8)
  const distance=10.8
  const lift=smooth((y-2)/2.8)
  const exit=smooth((x-mat)/3)*(1-lift)
  const span=Math.max(4.15+1.18*approach+.65*lift-.59*exit,3.75/camera.aspect)
  const focus=1.16+.49*approach-.36*exit+followHeight(y,0,1.02,1.8,3.42)
  const eye=2.47+1.74*approach+.74*lift
  camera.position.set(x+distance,eye,0)
  camera.lookAt(x,focus,0)
  camera.fov=2*Math.atan(.5*span/distance)*MathUtils.RAD2DEG
  camera.updateProjectionMatrix()
}

// The embedded course and desktop renderer use the same projection.
// Only the desktop course has room bounds and user-adjustable zoom.
export function view(camera,g,mode,x,y,detail,topInset=0,competing=false){
  courseView(camera,g,mode,x,y,competing,undefined,detail,topInset)
}

export function courseView(camera,g,mode,x,y,competing,bounds,detail=false,topInset=0){
  if(mode===frontMode)return frontView(camera,x,y)
  const ratio=camera.aspect,side=mode===sideMode,high=mode===2
  if(bedPreview(g,mode,bounds)){
    const f=Math.max(1,(competing?1.36:1.61)/ratio)
    const aim=high||side?new V(1.68,.6,0):new V(1.36,.31,0)
    const eye=high?new V(-2.28,5.99,3.58):side?new V(0,1.68,6.75):new V(-3.37,1.30,3.80)
    if(competing){
      aim.set(2.38,side||high?1.12:1.77,0)
      if(!high&&!side)eye.set(ratio<1?6.75:5.3,2.55,11.75)
      else eye.multiplyScalar(1.39)
    }
    // A tall desktop window can push the camera behind the near edge
    // of the carpet or above the roof. Stop at the inside of the hall
    // and widen the lens to preserve the scale at the point of focus.
    const distance=bounds?Math.min(f,(bounds.near-.1-aim.z)/eye.z,(bounds.top-.1-aim.y)/eye.y):f
    camera.position.copy(aim).addScaledVector(eye,distance)
    const fov=side?31:high||competing?30:33
    camera.fov=distance===f?fov:360/Math.PI*Math.atan(Math.tan(fov*Math.PI/360)*f/distance)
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
    const zoom=detail?smooth((3.75-y)/(g.worlds?1.75:1.65))*(1-smooth((x-2.4)/1.1)):0
    const tight=side&&bounds?zoomFollow(camera.zoom):0
    const lead=lerp(x+1.44,next,smooth((x+4.6)/4.9))
    const aim=lerp(lerp(lead,1.92,zoom),x+.32,tight)
    const azimuth=side?0:lerp(-.155,.31,run)+finish*.18
    const follow=smooth((y-2.0)/2.8)
    // Leave the bed still during the push. Keep some of the rise visible
    // through the apex, including the hands on a fully extended jump.
    const rise=side&&bounds?followHeight(y,0,1,2,3.45):(bounds?1.83:1.38)*follow
    const pan=g.worlds?followHeight(y,0,.61,1.8,2.8):rise
    const room=g.worlds ? .58*attention+.64*pan : .43*follow
    const normal=lerp(1.23,1.74,attention)-.41*finish*(1-follow)+pan-(g.worlds ? .10 : .39)*zoom
    const level=lerp(1.02,1.42,attention)-.12*finish
    const focus=high?1.03+(g.worlds?1.4*pan+.20*zoom:follow*(bounds?2.05:.75)):
      lerp(normal,lerp(level,y,smooth((y-1.4)/.9)),tight)
    const wide=lerp(4.32,5.39,attention)-.55*finish*(1-follow)+room
    let distance=10.4
    // In phone landscape the timing bar overlays the top of the canvas.
    // Reserve room above the hands while keeping the same lower edge.
    const inset=g.worlds?topInset:0
    const full=Math.max(wide,7.25/ratio)
    const crop=lerp(full,Math.max(ratio<1?3.6:4.2,3.28/ratio),zoom)
    const span=crop/(1-inset)
    // Ease the close-up towards the body as the lens widens. Otherwise
    // the zoom can briefly reverse the apparent direction of travel.
    const study=detail&&g.worlds&&(mode===0||side)
    const track=g.worlds&&detail ? (study?.85:.7)*(1-crop/full)*smooth((y-1.6)/.7) : 0
    const target=lerp(focus,y,track)+span*inset*.5
    if(high||study){
      // The ¼× study needs a clear line from the near sock over the
      // padded rail at full depth. Keep that vantage for the whole clip.
      // Swing back around the target instead of climbing through the rafters.
      const pitch=g.worlds?9.01-target:7.98
      const back=study?4.5:g.worlds?Math.sqrt(6.62**2+7.98**2-pitch**2):6.62
      // Side is the desktop default, even when studying the loaded bed.
      const offset=side?0:1.34
      if(study)distance=Math.hypot(offset,pitch,back)
      camera.position.set(aim-offset,target+pitch,back)
      camera.lookAt(aim,target,0)
    }else{
      camera.position.set(aim+distance*Math.sin(azimuth),target+(side?.85:1.68)+finish*.86,distance*Math.cos(azimuth))
      camera.lookAt(aim,target,0)
    }
    camera.fov=2*Math.atan(span*.5/distance)*180/Math.PI
  }
  camera.updateProjectionMatrix()
}
