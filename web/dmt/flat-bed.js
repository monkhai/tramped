import {along,bedLength,penaltyStart,clamp,smooth} from './course.js'
import {blend} from './approach.js'
import {standing,poses,signed} from '../flight.js'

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

// A gymnast opening into another bounce reaches down over long legs.
// The arms are already swinging forward when the socks meet the sheet.
// A pike half-out can extend the legs while the arms finish the wrap.
const catchPose={...standing,hip:7,knee:6,ankle:10,lean:35,lumbar:7,middle:5,
  chest:3,neck:-14,shoulder:132,spread:15,elbow:8}
const reach={...standing,hip:7,knee:6,ankle:10,lean:11,neck:-6,shoulder:76,spread:13}
export const returnPose=g=>g.flipped?catchPose:reach
export function prepareReturn(g,dt){
  const free=!g.heldShape&&!g.turns.length&&g.nextShape==='open'
  // Once the legs have straightened and the player has let go, the
  // last part of the twist can overlap the reach. The arms still follow
  // the turn, and touchdown still checks the actual remaining yaw.
  const opening=!g.heldShape&&(g.lineRate||g.trial)&&g.activeShape==='twist'&&g.turns[0]?.shape==='straight'
  const lead=free ? .215 : opening ? .165 : 0
  const ready=lead?smooth((lead-(g.duration-g.t))/lead):0
  g.prepared+=clamp(ready-g.prepared,-dt/.12,dt/.13)
  if(g.prepared)g.pose=blend(g.pose,returnPose(g),g.prepared)
}

// The lowest sock vertex changes abruptly from toe to heel. Keep the
// point of support fixed by rolling through the actual sole profile,
// using the same convention as the landing mat, even after a half-out.
export function rollingSole(g){
  const p=g.pose,facing=Math.cos(g.yaw)>0?1:-1
  const pitch=p.hip-p.knee-p.ankle+facing*signed(g.angle)*180/Math.PI
  return g.inertia.sole(p,g.yaw,g.angle,(rig,center,sole)=>({
    dx:rig.joints.ankle.matrixWorld.elements[12]-center.x-facing*g.profile(pitch).dx,
    height:sole.height
  }))
}

// During compression the sheet takes most of the movement. The arms
// arrive overhead at the bottom, well before the feet leave the webbing.
const load={...standing,hip:12,knee:20,ankle:15,lean:4,lumbar:2,neck:-5,
  shoulder:171,spread:3,elbow:5}
export function flatPose({touch,t,depth,maxDepth,extension,worlds}){
  const press=smooth(t/(worlds ? .105 : .10))
  const rise=extension??smooth(1-depth/Math.max(.01,maxDepth))
  return blend(blend(touch,load,press),poses.takeoff,press*rise)
}

// At full load the collision body sinks about 4 cm into the finite
// thickness of the sheet. Follow its smooth motion between spring nodes.
// Ease back to the free sheet before the athlete separates.
export function flatLevel(hull,sheet,worlds){
  const loaded=smooth(-hull/.14)
  if(!worlds)return sheet+(hull+.04-sheet)*loaded
  // At first contact the moving body has already loaded the padding
  // while the spring nodes are still catching up. Taper only the thickness
  // correction at both ends of the push.
  const level=hull+.04*(1-(1-clamp(-hull/.14))**2)
  // A single rising node can move ahead of the athlete near the trough.
  // Keep the foot patch within 24 mm of the local weave on hard returns.
  return sheet+clamp(level-sheet,-.024,.024)
}
