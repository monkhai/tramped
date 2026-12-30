import {MathUtils} from 'three'
import {followHeight} from '../visuals/camera.js'

export const fixedView={mode:'fixed',distance:14,height:3.8,offset:0}
export const followView={mode:'edges',distance:9,height:1.7,offset:0,bias:0,top:12,bottom:6}

// At 1× fit the full bounce in Fixed, including the arms at the apex
// and the frame feet below the bed. Preserve enough width in portrait.
export function frameSpan(view,aspect,zoom){
  return Math.max(.8,.5/aspect)*view.distance/zoom
}

// Measure clear space beyond a full reach on either side of the centre
// of mass. Ease into translation just before the limit. At high zoom the
// two limits can meet, in which case the camera tracks the centre exactly.
function travel(delta,margin,span){
  const room=Math.max(0,span*(.5-margin/100)-1.25)
  const ease=Math.min(.45,room)
  return followHeight(delta,0,1,room-ease,room+ease)
}

export function frameCamera(camera,state,view){
  const span=frameSpan(view,camera.aspect,camera.zoom)
  let centre=view.height
  if(view.mode!=='fixed'){
    const y=state.fall?.y??state.airY
    if(view.mode==='always')centre=y+view.bias
    else centre+=travel(y-centre,view.top,span)-travel(centre-y,view.bottom,span)
  }
  // A level lens with a constant vertical shift keeps the front rail
  // below the sightline at contact. Only the eye's Y can change in flight.
  const shift=view.mode==='fixed'?0:1.8
  camera.position.set(view.offset,centre+shift,view.distance)
  camera.quaternion.identity()
  camera.fov=2*Math.atan(.5*span*camera.zoom/view.distance)*MathUtils.RAD2DEG
  camera.setViewOffset(camera.aspect,1,0,shift/span,camera.aspect,1)
}
