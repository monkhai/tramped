import {MathUtils} from 'three'
import {bodyMeter, signed} from '../../web/flight.js'
import {castRig} from '../../web/visuals/rig.js'
import {contactLevel} from '../../web/visuals/contact.js'

const {lerp, radToDeg, smoothstep} = MathUtils

// Side view in degrees from vertical. Both drafts share the same flat
// stance, with the hip over midfoot and both heels and forefeet loaded.
const stance = {hip: .95, knee: 12, ankle: -11.12, spread: 5, elbow: 3}
function contactPose({lean, lumbar, middle, chest, neck, arm}) {
  // Aim the upper arm in world space so changes to the curve of the
  // spine don't also change how much of the reach is left at contact.
  const shoulder = arm + lean + lumbar + middle + chest
  return {...stance, lean, lumbar, middle, chest, neck, shoulder}
}
const poses = {
  v2: contactPose({lean: 3, lumbar: -12, middle: -13, chest: -7, neck: 16, arm: 195}),
  v3: contactPose({lean: -4, lumbar: -1.5, middle: -10, chest: -12.5, neck: 14, arm: 162})
}
const bottom = {lean: 0, lumbar: 0, middle: 0, chest: 0, neck: 1, shoulder: 179, spread: 4, elbow: 1}

export function validDraft(id, direction, version) {
  return id === 'entry' && direction === 'blind' && Object.hasOwn(poses, version)
}

function approach(frame, target, pitch, remaining, progress) {
  const start = frame.pose
  const pose = {...start}
  // Let the incoming swing finish before the reach. Bring the legs
  // under the hips as the hands rise and the rib cage opens.
  const arms = smoothstep(progress, .26, 1)
  // On this approach Draft 3 first arches at frame 21, 110 ms before contact.
  const arch = smoothstep(progress, target === poses.v3 ? .47 : .33, 1)
  for (const key of ['lumbar', 'middle', 'chest', 'neck']) {
    pose[key] = lerp(start[key], target[key], arch)
  }
  pose.lean = lerp(start.lean, target.lean + pitch, arch)
  pose.spread = lerp(start.spread, target.spread, arms)
  pose.elbow = lerp(start.elbow, target.elbow, arms)
  // Carry the arm swing through contact instead of easing to a stop
  // while the torso is still turning forward.
  const lift = target === poses.v3 ? smoothstep(progress, .26, 1.1) / smoothstep(1, .26, 1.1) : arms
  pose.shoulder = lerp(start.shoulder, target.shoulder, lift)

  // Solve the ankle against the moving shin. The heel comes down to
  // meet the ball of the foot at contact without pulling the toes up.
  pose.hip = lerp(start.hip, target.hip - pitch - remaining, smoothstep(progress, .37, 1))
  pose.knee = lerp(start.knee, target.knee, smoothstep(progress, .55, 1))
  const flat = stance.ankle + pitch + remaining + pose.hip - stance.hip + stance.knee - pose.knee
  pose.ankle = lerp(start.ankle, flat, smoothstep(progress, .38, 1))
  return pose
}

function compress(frame, target, load) {
  // The sheet slows near the bottom. Follow its travel so the shoulders
  // keep coming forward over the feet until the deepest point.
  const pose = {...frame.pose}
  for (const key in bottom) pose[key] = lerp(target[key], bottom[key], load)
  const bend = smoothstep(load, 0, 1)
  const thigh = lerp(stance.hip, 8.67, bend)
  pose.knee = lerp(stance.knee, 28, bend)
  pose.ankle = stance.ankle + thigh - stance.hip + stance.knee - pose.knee
  // These are world-space targets. Remove the game's residual tilt.
  const tilt = radToDeg(signed(frame.visualAngle))
  pose.lean += tilt
  pose.hip = thigh - tilt
  return pose
}

export function contactDraft(take, draft, athlete) {
  if (!validDraft(take.id, take.direction, draft)) throw RangeError('Unknown contact draft')
  const touch = take.frames[take.contact]
  const pitch = radToDeg(signed(touch.visualAngle))
  const sweep = take.frames[0].visualAngle - touch.visualAngle
  const level = contactLevel(touch.hullY)
  const travel = level - contactLevel(take.frames.at(-1).hullY)
  const frames = take.frames.map((frame, i) => {
    const turn = frame.visualAngle - touch.visualAngle
    const sample = target => i < take.contact
      ? approach(frame, target, pitch, radToDeg(turn), 1 - turn / sweep)
      : compress(frame, target, (level - contactLevel(frame.hullY)) / travel)
    // Keep the pivot and stance identical when comparing the two backs.
    return {...frame, pose: sample(poses.v3), displayPose: draft === 'v2' ? sample(poses.v2) : undefined}
  })

  // Fit the incoming velocity once to retain gravitational acceleration.
  // On contact transfer support to the same point on the moving sheet.
  const meter = bodyMeter(castRig(athlete))
  const {height, ankle} = meter.sole(frames[take.contact].pose, -touch.yaw, touch.visualAngle,
    (rig, center, sole) => ({height: sole.height, ankle: rig.joints.ankle.matrixWorld.elements[12] - center.x}))
  const correction = level + height - touch.airY
  frames.forEach((frame, i) => {
    if (i < take.contact) frame.approachY = frame.airY + correction * i / take.contact
    else {
      frame.planted = true
      frame.plantX = touch.x + ankle
    }
  })
  return {...take, draft, frames}
}
