import {blend} from '../dmt/approach.js'
import {clamp, smooth} from '../dmt/course.js'

// Only test the rig near the surface. The low point of a pike or a late
// twist can be a knee, shoulder or wrist, well away from the body axis.
const trunk = [['hip',.116],['lumbar',.105],['middle',.117],['chest',.132],['head',.105]]
const limbs = [['shoulder',.064],['elbow',.043],['wrist',.03],['hand',.018],['knee',.058]]
export function contactPoint(rig, center, sole) {
  let hit = {...sole, part:'feet'}
  function test(joints, points) {
    for (const [part, radius] of points) {
      const m = joints[part].matrixWorld.elements
      const height = center.y - m[13] + radius
      if (height > hit.height) hit = {part, height, dx:m[12]-center.x, dz:m[14]-center.z}
    }
  }
  test(rig.joints, trunk)
  for (const side of rig.sides) test(side, limbs)
  return hit
}

// Sample the wetted profile once, at the actual crossing. A vertical
// jump and a belly flop can both score zero, but only the latter brings
// the length of the trunk and legs down on the surface at once.
export function displacement(g, hit) {
  return g.inertia.sole(g.pose,g.yaw,g.angle,(rig,center) => {
    const at = joint => joint.matrixWorld.elements
    function across(a,b) {
      return Math.hypot(at(a)[12]-at(b)[12],at(a)[14]-at(b)[14])
    }
    const {head,hip} = rig.joints
    let length = across(head,hip)
    let left = Math.min(at(head)[12],at(hip)[12])
    let right = Math.max(at(head)[12],at(hip)[12])
    let top = at(head)[13]+.105
    for (const {thigh,knee,ankle,toe,hand} of rig.sides) {
      length += (across(thigh,knee)+across(knee,ankle))*.5
      left = Math.min(left,at(thigh)[12],at(knee)[12],at(ankle)[12])
      right = Math.max(right,at(thigh)[12],at(knee)[12],at(ankle)[12])
      top = Math.max(top,at(toe)[13],at(knee)[13],at(hand)[13])
    }
    // The shins can lie alongside the trunk in a tuck. They both
    // displace water, but overlap in the footprint. Only stretch the
    // sheet along the pool beyond the width of the body itself.
    const spread = smooth((right-left-.20)/1.30)
    const speed = -g.v
    const force = clamp((speed-4)/11)
    const rough = hit.part === 'feet' ? .52 : hit.part !== 'hand' || g.strike ? .67 :
      .045+.90*smooth((g.impact.splash-.14)/.82)
    const strength = Math.max(rough,smooth(length/1.5))*(.65+.35*force)
    // Lose less speed while cutting through hands-first than when
    // landing broadside. Integrate the same drag used by submerge to
    // place the returning jet when the last limb clears the surface.
    const crossing = clamp((g.airY+top-center.y)/Math.max(1,speed),.038,.4)
    const loss = .24+.49*strength
    const drag = loss/crossing
    const delay = -Math.log1p(-loss)/drag
    return {z:hit.dz ?? 0, drift:g.vx, travel:g.vx*crossing-hit.dx,
      spread, strength, delay, drag, brake:Math.max(1.5,(1-loss)*speed/1.38)}
  })
}

// A hand or foot can move several centimetres in one tick. Bisect just
// the crossing tick and sample the moving limbs again. The contact part
// can change as the diver opens or clips the edge.
export function firstContact(g, before, dt, probe) {
  let hit = probe(g)
  if (!hit) return
  let inside = 0, outside = dt, touch
  for (let i=0; i<10; i++) {
    const back = (inside+outside)/2, u = back/dt
    // The articulated solver runs at 240 Hz and can take two substeps
    // per 200 Hz input tick. Interpolate its actual endpoints after a hit.
    const airY = g.fall ? g.airY+(before.airY-g.airY)*u : g.airY-(g.v+g.gravity*back/2)*back
    const x = g.fall ? g.x+(before.x-g.x)*u : g.x-g.vx*back
    const v = g.fall ? g.v+(before.v-g.v)*u : g.v+g.gravity*back
    const angle = g.angle - g.rotation*back
    const pose = blend(g.pose,{wrap:0,...before.pose},u)
    const yaw = g.yaw + (before.yaw-g.yaw)*u
    const sample = {pose, yaw, angle, airY, t:g.t-back, x, v,
      twist:g.twist + (before.twist-g.twist)*u, puckWeight:g.puckWeight + (before.puckWeight-g.puckWeight)*u}
    const contact = probe(sample)
    if (!contact) outside = back
    else {
      inside = back
      hit = contact
      touch = sample
    }
  }
  if (touch) Object.assign(g, touch)
  return hit
}

export function meetWater(g, before, dt) {
  return firstContact(g,before,dt,s => {
    const hit = g.inertia.sole(s.pose,s.yaw,s.angle,contactPoint)
    if (s.airY <= hit.height) return hit
  })
}

const degrees = 180 / Math.PI
export function judge(dive, hit) {
  const roll = Math.abs(dive.angle) * degrees
  // Nearest hands-first vertical in the direction of rotation.
  const target = 180 + 360 * Math.floor(roll / 360)
  const error = roll - target
  const tilt = Math.abs(error)
  const {hip, knee, shoulder, elbow} = dive.pose
  const folded = hip > 22 || knee > 24
  const reached = shoulder >= 158 && elbow <= 20
  const turning = dive.twistRemainingAtLanding() > 10
  const aligned = hit.part === 'hand' && !folded && reached && !turning
  const ok = aligned && tilt <= 20
  const score = aligned ? Math.max(0, 10 - Math.round(tilt * .3) / 2) : 0
  const splash = Math.min(1, .12 + tilt / 100 + (aligned ? 0 : .42))
  const form = dive.landingShape
  const shape = form[0].toUpperCase()+form.slice(1)
  const message = turning ? 'Twist unfinished' : folded ? 'Still folded' :
    hit.part === 'feet' ? 'Feet first' : !reached ? 'Arms down' :
    ok ? tilt <= 6 ? 'Rip entry' : 'Hands first' : 'Off vertical'
  const hint = !roll ? 'Charge Back or Front before takeoff to rotate.' :
    turning ? 'Start the twist sooner.' : folded || !reached ?
    'Let go of the shape earlier to reach overhead.' :
    ok ? '' : error < 0 ? 'Hold your shape longer or add rotation.' : 'Open earlier or use less rotation.'
  return {ok, message, hint, shape, roll, error, target, score, splash,
    direction:dive.angle > 0 ? 'Back' : 'Forward', twist:dive.twist,
    part:hit.part, x:dive.x + hit.dx, speed:-dive.v, time:dive.t}
}
