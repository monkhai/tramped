import {MathUtils} from 'three'
import {followHeight} from '../visuals/camera.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'

export const wideView={mode:'edges',distance:14,height:3.8,offset:0,bias:0,top:2,bottom:1}
export const closeView={mode:'edges',distance:9,height:1.7,offset:0,bias:0,top:12,bottom:6}

// Leave room for a full extension in any orientation, even if a narrow
// phone, short distance and high zoom would crop a centred gymnast.
// The shifted vertical lens needs a little more room than the sides.
const reach=1.25
export function frameSpan(view,aspect,zoom){
  return Math.max(Math.max(.8,.5/aspect)*view.distance/zoom,3.2,2.8/aspect)
}

// The frustum narrows towards the camera. Reserve the perpendicular
// distance to each plane for a full reach, even at a zero guide margin.
function clearance(half,distance,shift=0){
  return Math.max(0,half-(reach+.03)*Math.hypot(1,(half-shift)/distance))
}

// Ease into translation just before the limit, then follow only the excess.
// Computing both sides from the resting frame keeps replay deterministic.
function travel(delta,room){
  const ease=Math.min(.35,room)
  return followHeight(delta,0,1,room-ease,room+ease)
}

export function frameCamera(camera,state,view){
  const span=frameSpan(view,camera.aspect,camera.zoom),half=span/2
  const {distance,offset,height}=view
  const x=state.fall?.x??state.x,y=state.fall?.y??state.airY
  // The tighter shot needs a higher eye to see over the rail. Lens shift
  // is constant for the entire bounce and never changes the camera angle.
  const shift=view.mode==='always'?1.8:1.8*(1-MathUtils.smoothstep(span,7.2,11.2))
  const top=clearance(half,distance,shift)
  const bottom=clearance(half,distance,-shift)
  let centre
  if(view.mode==='always'){
    centre=y+MathUtils.clamp(view.bias,-top,bottom)
  }else{
    const up=Math.max(0,Math.min(top,half-reach-span*view.top/100))
    const down=Math.max(0,Math.min(bottom,half-reach-span*view.bottom/100))
    // During compression, the lowest possible contact is the floor.
    const low=Math.max(y,reach-TRAMPOLINE.height)
    centre=height+travel(y-height,up)-travel(height-low,down)
  }
  const side=clearance(half*camera.aspect,distance)
  const drift=x-offset
  const horizontal=offset+Math.sign(drift)*travel(Math.abs(drift),side)
  camera.position.set(horizontal,centre+shift,distance)
  camera.quaternion.identity()
  camera.fov=2*Math.atan(half*camera.zoom/distance)*MathUtils.RAD2DEG
  camera.setViewOffset(camera.aspect,1,0,shift/span,camera.aspect,1)
}
