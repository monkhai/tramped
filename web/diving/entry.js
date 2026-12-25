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
