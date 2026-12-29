import {MathUtils} from 'three'
import {followHeight,zoomFollow} from '../visuals/camera.js'

// The first input releases a suspended practice drop. A gymnast at
// this point in the bounce is sighting the bed, with arms out for balance.
// Finish the preparatory swing before any measured ground contact.
export function firstDrop(pose,t=0){
  const reach=1-MathUtils.smoothstep(t,0,.307)
  if(!reach)return pose
  const lag=1-MathUtils.smoothstep(t,.047,.307)-reach
  return {...pose,neck:pose.neck+12*reach,
    shoulder:pose.shoulder+74*reach,spread:pose.spread+42*reach+28*lag,
    shoulderTwist:pose.shoulderTwist-28*reach,elbow:pose.elbow+5.5*reach+24*lag,
    wrist:pose.wrist-5*reach-14*lag,wristSide:pose.wristSide-6*reach}
}

export const frontAzimuth=Math.PI/2

// A fixed lens at the end of the bed. The tilt starts above the
// initial drop so every landing keeps the same size and sightline.
function frontTrack(camera,state){
  const y=state.fall?.y??state.airY
  const drop=(state.cameraDrop??0)*(1-MathUtils.smoothstep(y,1.3,3.5))
  const focus=.92+followHeight(y,0,1,1.25,2.32)-.44*drop
  const distance=13.8
  const span=Math.max(5.35,4.0/camera.aspect)
  camera.position.set(distance,3.75,0)
  camera.lookAt(0,focus,0)
  camera.fov=2*Math.atan(.5*span/distance)*MathUtils.RAD2DEG
  camera.updateProjectionMatrix()
}

// Side looks square across the bed. Keep the eye and target on the
// same X so the two ends stay level, even during a drift or fall.
// The preset selects the lens. camera.zoom is the player's adjustment.
export function track(camera,state,azimuth,zoom,competition){
  camera.filmOffset=0
  if(azimuth===frontAzimuth)return frontTrack(camera,state)
  const motion=state.fall??state,x=motion.x,y=state.fall?.y??state.airY
  const close=zoom>1,drop=state.cameraDrop??0
  const side=azimuth===0
  const radius=side?(competition?12.8:11.65):close?9.60:9.75
  const span=close?3.28:side?5.40:5.65
  const width=close?3.22:competition&&side?9.76:6.72
  const field=Math.max(span,width/camera.aspect)
  // The soft knee lets a rising athlete cross the frame before the tilt
  // follows. Above it, both drop and feet tracks have the same intercept.
  // Lower the framing during a body drop, without zooming on the turn.
  // Hold the standard view on the apparatus through compression. Shift
  // the start of the pan with the resting height so its high arc is
  // unchanged. Leave the extra room on approach to a body drop.
  const hold=side?.25*(1-drop):0
  const focus=close?followHeight(y,.03,.99,-.92,1.06):
    followHeight(y,(side?.62:.67)+hold-.5844*drop,.974,.29+2*hold/.974-.52*drop,2.25-.68*drop)
  // At 2× there is room for a full reach, but little spare height.
  // Ease the framing towards the athlete as that margin disappears.
  const tight=side?zoomFollow(camera.zoom):0
  const height=MathUtils.lerp(focus,y,tight)
  const aim=side?0:close?x:x-1.4*Math.tanh(.5*x)
  // The start is suspended above the bed. Separate the toes from the
  // far cover at that height so the gymnast never appears to stand on it.
  const eye=side?(competition?2.42:2.30):close?3.85:6.15
  camera.position.set(radius*Math.sin(azimuth),eye,radius*Math.cos(azimuth))
  camera.lookAt(aim,height,0)
  // Shift the crop along the bed during off-centre jumps. Keeping the
  // tripod fixed also lets the floor reuse the apparatus reflections.
  if(tight)camera.filmOffset=tight*x*camera.getFilmWidth()/Math.hypot(radius,eye-height)
  camera.fov=2*Math.atan(.5*field/radius)*MathUtils.RAD2DEG
  camera.updateProjectionMatrix()
}
