import {along,bedLength,penaltyStart,smooth} from './course.js'
import {blend} from './approach.js'
import {standing,poses} from '../flight.js'

// Archived passes and the full-size trampoline retain their original settings.
export const tunedBed=mode=>mode==='deep'||mode==='worlds'

// Effective stiffness for one impact on the horizontal section. Choose
// it once, while the sheet is at rest. Changing it mid-stroke would add
// or remove stored elastic energy. The free exit edge has fewer supports,
// and there's less floor clearance near the join with the incline.
export function flatTension(x,mode){
  const s=along(x)
  const join=smooth((penaltyStart+.44-s)/.44)
  const end=smooth((s-(bedLength-.68))/.68)
  const center=mode==='worlds'?3:2.5
  return center+1.2*join+2.8*end*end
}

// During compression the sheet takes most of the movement. The arms
// arrive overhead at the bottom, well before the feet leave the webbing.
const load={...standing,hip:12,knee:20,ankle:15,lean:4,lumbar:2,neck:-5,
  shoulder:171,spread:3,elbow:5}
export function flatPose({touch,t,depth,maxDepth,extension,worlds}){
  const press=smooth(t/(worlds ? .09 : .10))
  const rise=extension??smooth(1-depth/Math.max(.01,maxDepth))
  return blend(blend(touch,load,press),poses.takeoff,press*rise)
}

// At full load the collision body sinks about 4 cm into the finite
// thickness of the sheet. Follow its smooth motion between spring nodes.
// Ease back to the free sheet before the athlete separates.
export function flatLevel(hull,sheet){
  const loaded=smooth(-hull/.14)
  return sheet+(hull+.04-sheet)*loaded
}
