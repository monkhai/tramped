import {MathUtils} from 'three'
import {followHeight} from '../visuals/camera.js'

const tracking={mode:'edges',offset:0,bias:0,lift:100,tilt:0}
export const wideView={...tracking,distance:14,height:3.8,top:13,bottom:12}
export const closeView={...tracking,distance:9,height:1.7,top:29,bottom:23}

// Leave room for a full extension in any orientation, even if a narrow
// phone, short distance and high zoom would crop a centred gymnast.
// The shifted vertical lens needs a little more room than the sides.
const radius=1.28
export function frameSpan(view,aspect,zoom){
  return Math.max(Math.max(.8,.5/aspect)*view.distance/zoom,3.2,2.8/aspect)
}

// Reserve a full reach at the sides and during continuous tracking.
// At edges, the vertical guides control cropping directly.
function clearance(half,distance,shift=0){
  return Math.max(0,half-radius*Math.hypot(1,(half-shift)/distance))
}

// Ease into translation just before the limit, then follow only the excess.
// Computing both sides from the resting frame keeps replay deterministic.
function travel(delta,room){
  const ease=Math.min(.35,room)
  return followHeight(delta,0,1,room-ease,room+ease)
}

export function frameCamera(camera,state,view,showTarget){
  const span=frameSpan(view,camera.aspect,camera.zoom),half=span/2
  const {distance,offset,height}=view
  const x=state.fall?.x??state.x,y=state.fall?.y??state.airY
  // The tighter shot needs a higher eye to see over the rail. Lens shift
  // is constant for the entire bounce and never changes the camera angle.
  const always=view.mode==='always'
  const shift=always?1.8:1.8*(1-MathUtils.smoothstep(span,7.2,11.2))
  const delta=y-height
  let follow,top,bottom
  if(always){
    top=clearance(half,distance,shift)
    bottom=clearance(half,distance,-shift)
    follow=delta+MathUtils.clamp(view.bias,-top,bottom)
  }else{
    // Each margin is a fraction of the picture measured from that edge
    // to the centre of mass. A negative bottom places the guide offscreen.
    const up=half-span*view.top/100
    const down=half-span*view.bottom/100
    follow=travel(delta,up)-travel(-delta,down)
    top=half
    bottom=Math.max(half,down)
  }

  // Two independent amounts. Limit their combined travel to one full move.
  // If both are off, only a level correction at the screen edge remains.
  const total=view.lift+view.tilt
  const requested=follow*Math.min(total/100,1)
  const move=MathUtils.clamp(requested,delta-top,delta+bottom)
  const lift=total?move*view.lift/total:move
  const eye=height+shift+lift
  let pitch=0
  if(view.tilt&&move){
    // Aim the centre of mass at the same pixel as a level camera that
    // translated the entire distance. Account for the shifted lens.
    const angle=Math.atan2(y-eye,distance)
    let target=Math.atan2(delta-shift-move,distance)
    if(always){
      const arc=Math.asin(radius/Math.hypot(distance,y-eye))
      target=MathUtils.clamp(target,
        Math.atan2(-half-shift,distance)+arc,Math.atan2(half-shift,distance)-arc)
    }
    pitch=angle-target
  }
  const depth=distance*Math.cos(pitch)+(y-eye)*Math.sin(pitch)
  const width=half*camera.aspect
  const side=Math.max(0,clearance(width,distance)+width*(depth/distance-1))
  const drift=x-offset
  const horizontal=offset+Math.sign(drift)*travel(Math.abs(drift),side)
  camera.position.set(horizontal,eye,distance)
  camera.rotation.set(pitch,0,0)
  camera.fov=2*Math.atan(half*camera.zoom/distance)*MathUtils.RAD2DEG
  camera.setViewOffset(camera.aspect,1,0,shift/span,camera.aspect,1)
  showTarget?.(camera,x,y)
}
