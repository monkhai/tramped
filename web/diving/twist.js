import {Matrix4, Quaternion, Vector3} from 'three'
import {bodyMeter} from '../flight.js'
import {fitArms} from '../visuals/positions.js'
import {smooth} from '../dmt/course.js'

const vector = (x,y,z) => new Vector3(x,y,z)
const basis = (x,y) => new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(x,y,vector().crossVectors(x,y)))

// In chest coordinates +X is forward and +Z is the right shoulder.
// Put one hand over the crown, the other across the sternum. The elbow
// plane fixes humeral rotation. Only joint angles change, never lengths.
function wrap(origin, upper, aim, fingers, palm) {
  const y = upper.normalize().negate()
  const lower = aim.sub(origin).addScaledVector(y,.30).normalize()
  const bend = Math.acos(-y.dot(lower))
  const x = lower.addScaledVector(y,-lower.dot(y)).normalize()
  const arm = basis(x,y)
  const forearm = new Quaternion().setFromAxisAngle(vector(0,0,1),bend)
  const up = fingers.normalize().negate()
  const hand = basis(vector().crossVectors(up,palm).normalize(),up)
  const wrist = arm.clone().multiply(forearm).invert().multiply(hand)
  return {origin,arm,forearm,wrist}
}

const high = wrap(vector(.012,.184,.168),vector(.105,.275,.052),
  vector(.015,.568,-.022),vector(-.15,-.66,-.73),vector(0,1,0))
const low = wrap(vector(.033,.14,-.165),vector(.136,-.265,.015),
  vector(.169,.057,-.025),vector(-.17,.45,.86),vector(-1,0,0))

export function divingArms(sides,pose) {
  if (!pose.wrap) return
  for (const {s,shoulder,elbow,wrist} of sides) {
    const target = s > 0 ? high : low
    const weight = smooth(s > 0 ? pose.wrap/.94 : (pose.wrap-.08)/.92)
    shoulder.position.lerp(target.origin,weight)
    shoulder.quaternion.slerp(target.arm,weight)
    elbow.quaternion.slerp(target.forearm,weight)
    wrist.quaternion.slerp(target.wrist,weight)
  }
}
export const divingMeter = () => bodyMeter(divingArms)

// Turn the palms from facing forward to facing the water. Split the roll
// between upper arm and forearm. Fold the lower hand in first, so the
// thumbs clear each other before the upper palm settles across it.
function clasp(sides,u,overhead) {
  const sweep = Math.sin(Math.PI*u)
  const turn = u+.105*sweep
  const lift = .108*u+.065*sweep
  const c = Math.cos(lift), d = Math.sin(lift)
  for (const {s,shoulder,elbow,wrist} of sides) {
    // Opposite clavicle arcs stagger the wrists by a palm thickness.
    const q = shoulder.position
    const y = q.y*c+q.z*d
    q.z = q.z*c-q.y*d
    q.y = y
    shoulder.rotation.x -= s*((.08+s*.035)*u+.028*overhead*(1-u)+.082*sweep*sweep)
    shoulder.rotation.y += s*.89*turn
    elbow.rotation.y += s*.89*turn
    wrist.rotation.y -= s*.21*turn
    wrist.rotation.x -= s*(1.36-s*.025)*(u-.19*s*sweep)
  }
}

export function fitDivingArms(sides,pose,state) {
  if (pose.wrap) state.hold = .74*smooth(pose.wrap)
  // A pike closes much faster than the trampoline grip. Move earlier
  // around the shins and slow at mid-arc, keeping both endpoints and
  // the clearance of the original wrist path.
  const c = pose.cradle ?? 0
  const cradle = c+c*(.5-c)*(1-c)
  fitArms(sides,pose.hold || c ? {...pose,hold:0,cradle} : pose)
  // Once clear of the shins, close the forearms under the calves.
  // Stagger the palms by one hand thickness as they cross the midline.
  if (cradle) for (const {s,elbow} of sides) {
    const grip = cradle**3
    elbow.rotateX(s*.17*grip)
    if (s>0) elbow.rotateZ(.08*grip)
  }
  const overhead = (pose.reach ?? 0)*smooth((-(pose.spread ?? 0)-7)/4)
  if (overhead || pose.clasp) clasp(sides,pose.clasp ?? 0,overhead)
  divingArms(sides,pose)
}
