import {blend} from '../dmt/approach.js'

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
      if (height > hit.height) hit = {part, height, dx:m[12] - center.x}
    }
  }
  test(rig.joints, trunk)
  for (const side of rig.sides) test(side, limbs)
  return hit
}

// At 10 m the hands travel about 7 cm in a single tick. Bisect just the
// crossing tick, tracing the centre of mass along its parabola and sampling
// the moving limbs again. The contact part can change as the diver opens.
export function meetWater(g, before, dt) {
  let hit = g.inertia.sole(g.pose, g.yaw, g.angle, contactPoint)
  if (g.airY > hit.height) return
  // Work backwards from the submerged end of the step. Keep the last
  // known wet pose so the replay and the judge see the same first touch.
  let wet = 0, dry = dt, touch
  for (let i=0; i<10; i++) {
    const back = (wet+dry)/2, u = back/dt
    const airY = g.airY - (g.v + g.gravity*back/2)*back
    const angle = g.angle - g.rotation*back
    const pose = blend(g.pose,{wrap:0,...before.pose},u)
    const yaw = g.yaw + (before.yaw-g.yaw)*u
    const probe = g.inertia.sole(pose,yaw,angle,contactPoint)
    if (airY > probe.height) dry = back
    else {
      wet = back
      hit = probe
      touch = {pose, yaw, angle, airY, t:g.t-back, x:g.x-g.vx*back, v:g.v+g.gravity*back,
        twist:g.twist + (before.twist-g.twist)*u, puckWeight:g.puckWeight + (before.puckWeight-g.puckWeight)*u}
    }
  }
  if (touch) Object.assign(g, touch)
  return hit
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
