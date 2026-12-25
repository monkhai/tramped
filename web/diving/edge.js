import {Fall} from '../fall.js'
import {flex, freeBoard, springboard, platform} from './takeoff.js'
import {firstContact} from './entry.js'

// Signed separation from the nearest face or corner. A hand can pass
// beside the narrow board, or under the lip, without touching either.
export function edgeContact(start, depth, x, y, radius, z=0) {
  const size = start.spring ? springboard : platform
  const side = Math.max(0,Math.abs(z)-size.width/2)
  const dx = Math.max(x,-size.length-x)
  if (side > radius || dx > radius+.1) return
  const half = size.thickness/2
  const up = y-start.height+depth*flex(x)+half
  const dy = Math.abs(up)-half
  if (dy > radius+.1) return
  const a = Math.max(0,dx), b = Math.max(0,dy)
  const distance = Math.hypot(a,b)
  const gap = distance + Math.min(0,Math.max(dx,dy)) - Math.sqrt(radius*radius-side*side)
  const nx = (distance ? a/distance : Number(dx>dy))*(x < -size.length/2 ? -1 : 1)
  const ny = (distance ? b/distance : Number(dy>=dx))*(up < 0 ? -1 : 1)
  return {gap,nx,ny}
}

// Sample along the moving bones, not just at the joints. In particular
// the tip can catch a shin while knee and ankle are both clear.
const torso = [
  ['hip','lumbar',.11], ['lumbar','middle',.11], ['middle','chest',.12],
  ['chest','neck',.12], ['neck','head',.094]
]
const limbs = [
  ['thigh','knee',.077], ['knee','ankle',.053], ['ankle','toe',.036],
  ['shoulder','elbow',.055], ['elbow','wrist',.04], ['wrist','hand',.024]
]

export function meetEdge(g,before,dt) {
  // The feet are in contact at toe-off. Only a return to the apparatus
  // can be a strike. Reject the vast majority of ticks without a rig pass.
  const dy = g.airY-g.start.height
  if (g.v > 0 || g.x > 1.4 || dy > 1.4 || dy < -1.8) return
  return firstContact(g,before,dt,s => strikeAt(s,g.start,g.inertia,freeBoard(s.t,g.boardSpeed)))
}

function strikeAt(g,start,meter,depth) {
  return meter.sole(g.pose,g.yaw,g.angle,(rig,center) => {
    let hit
    function test(joints,bones) {
      for (const [from,to,r] of bones) {
        const a = joints[from].matrixWorld.elements, b = joints[to].matrixWorld.elements
        const steps = Math.max(1,Math.ceil(Math.hypot(b[12]-a[12],b[13]-a[13],b[14]-a[14])/r))
        for (let i=0; i<=steps; i++) {
          const u = i/steps
          const x = g.x+a[12]-center.x+(b[12]-a[12])*u
          const y = g.airY+a[13]-center.y+(b[13]-a[13])*u
          const z = a[14]-center.z+(b[14]-a[14])*u
          const face = edgeContact(start,depth,x,y,r,z)
          if (!face || face.gap>0 || hit && face.gap>=hit.gap) continue
          hit = {part:u<.5 ? from : to, gap:face.gap, time:g.t,
            message:start.spring ? 'Board hit' : 'Platform hit'}
        }
      }
    }
    test(rig.joints,torso)
    for (const side of rig.sides) test(side,limbs)
    return hit
  })
}

export function tumble(g) {
  const {start, t, boardSpeed} = g
  return new Fall(g,{
    top:start.height+.12, hit:0,
    rigidContact:(x,y,r,age) => edgeContact(start,freeBoard(t+age,boardSpeed),x,y,r)
  })
}
