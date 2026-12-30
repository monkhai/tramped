import {MathUtils} from 'three'
import {bodyMeter, signed} from '../../web/flight.js'
import {castRig} from '../../web/visuals/rig.js'
import {contactLevel} from '../../web/visuals/contact.js'

const {lerp, radToDeg, smoothstep} = MathUtils

// Side view in degrees from vertical. Land with the hips over midfoot
// and keep both heels and forefeet on the sheet under load.
const stance = {hip: .95, knee: 12, ankle: -11.12, spread: 5, elbow: 3}
function contactPose({lean, lumbar, middle, chest, neck, arm, hip = stance.hip, knee = stance.knee}) {
  // Aim the upper arm in world space so changes to the curve of the
  // spine don't also change how much of the reach is left at contact.
  const shoulder = arm + lean + lumbar + middle + chest
  return {lean, lumbar, middle, chest, neck, shoulder, hip, knee, spread: stance.spread, elbow: stance.elbow}
}
// Timing is a fraction of the incoming turn. A reach ending beyond
// 1 is still moving at first contact, when the bed takes over.
const drafts = {
  blind: {
    v2: {
      contact: contactPose({lean: 3, lumbar: -12, middle: -13, chest: -7, neck: 16, arm: 195}),
      torsoStart: .33, reachStart: .26, reachEnd: 1
    },
    v3: {
      contact: contactPose({lean: -4, lumbar: -1.5, middle: -10, chest: -12.5, neck: 14, arm: 162}),
      torsoStart: .47, reachStart: .26, reachEnd: 1.1
    }
  },
  visible: {
    v1: {
      // Keep the chest forward as the legs come under. The thigh
      // compensates for 10° more knee flexion to preserve the foot line.
      contact: contactPose({lean: 40, lumbar: 1, middle: 1, chest: -2, neck: -12, arm: 64, hip: 5.80, knee: 22}),
      torsoStart: 0, reachStart: .17, reachEnd: 1.32
    }
  }
}
const bottom = {lean: 0, lumbar: 0, middle: 0, chest: 0, neck: 1, shoulder: 179, spread: 4, elbow: 1}
// The visible entry drives to straight knees. Aim the thigh over
// midfoot at each endpoint so extension doesn't move the planted ankle.
const bottomLegs = {
  blind: {hip: 8.67, knee: 28},
  visible: {hip: -4.92, knee: 0}
}

export function validDraft(id, direction, version) {
  return id === 'entry' && Object.hasOwn(drafts, direction) && Object.hasOwn(drafts[direction], version)
}

// Approximate the turn of the shoulder-to-ankle line due to shape alone.
// The torso and shin span 38% and 30% of that line in the straight rig.
function turnFromBend(flexion, knee) {
  return .38 * flexion + .30 * knee
}

function visibleFold(pose, target, pitch, progress) {
  // Finish closing about 40 ms before the feet arrive. Ease into a slow
  // opening that is still moving when the bed takes the load.
  const peak = .81
  const closed = 49 * smoothstep(progress, .15, peak)
  const opening = Math.max(0, (progress - peak) / (1 - peak))
  const contact = target.lean + target.hip
  const flexion = lerp(closed, contact, opening ** 2 * (1.5 - .5 * opening))

  // Share the fold between the legs and trunk so it doesn't cancel the
  // incoming somersault. Steer into the contact angle over the whole turn.
  const correction = target.hip - pitch - turnFromBend(contact, target.knee)
  pose.hip = turnFromBend(flexion, pose.knee) + correction * progress ** 2
  pose.lean = flexion - pose.hip
}

function approach(frame, motion, pitch, remaining, progress) {
  const {contact: target, reachStart, reachEnd, torsoStart} = motion
  const start = frame.pose
  const pose = {...start}
  const arms = smoothstep(progress, reachStart, 1)
  const torso = smoothstep(progress, torsoStart, 1)
  for (const key of ['lumbar', 'middle', 'chest', 'neck']) {
    pose[key] = lerp(start[key], target[key], torso)
  }
  pose.spread = lerp(start.spread, target.spread, arms)
  pose.elbow = lerp(start.elbow, target.elbow, arms)
  const lift = smoothstep(progress, reachStart, reachEnd) / smoothstep(1, reachStart, reachEnd)
  pose.shoulder = lerp(start.shoulder, target.shoulder, lift)

  pose.knee = lerp(start.knee, target.knee, smoothstep(progress, .55, 1))
  if (motion === drafts.visible.v1) {
    visibleFold(pose, target, pitch, progress)
  } else {
    pose.lean = lerp(start.lean, target.lean + pitch, torso)
    pose.hip = lerp(start.hip, target.hip - pitch - remaining, smoothstep(progress, .37, 1))
  }
  // Solve the ankle against the moving shin. The heel comes down to
  // meet the ball of the foot at contact without pulling the toes up.
  const flat = stance.ankle + pitch + remaining + pose.hip - stance.hip + stance.knee - pose.knee
  pose.ankle = lerp(start.ankle, flat, smoothstep(progress, .38, 1))
  return pose
}

function compress(frame, target, legs, load, elapsed) {
  // Follow the slowing sheet until both entries stack at its lowest point.
  const pose = {...frame.pose}
  for (const key in bottom) pose[key] = lerp(target[key], bottom[key], load)
  const bend = smoothstep(load, 0, 1)
  let thigh = lerp(target.hip, legs.hip, bend)
  if (legs === bottomLegs.visible) {
    // Keep the arm swing independent of changes in bed speed. This cubic
    // carries the incoming shoulder speed into a 110 ms reach and eases to rest.
    const reach = Math.min(elapsed / .11, 1)
    const swing = smoothstep(reach, 0, 1) + .9 * reach * (1 - reach) ** 2
    pose.shoulder = lerp(target.shoulder, 180, swing)
    pose.elbow = lerp(target.elbow, 0, swing)
    // The linear part carries the slow opening through contact. Most of
    // the rise comes later, leaving the hips bent when the arms finish.
    const rise = lerp(load ** 2.4, load, .33)
    // Carry the turn around the planted ankles. Rotate the thigh and
    // trunk together, preserving hip flexion and settling over midfoot.
    const turn = 12 * load * (1 - load) ** 1.6
    thigh += turn
    pose.lean = lerp(target.lean, bottom.lean, rise) - turn
  }
  pose.knee = lerp(target.knee, legs.knee, bend)
  pose.ankle = stance.ankle + thigh - stance.hip + stance.knee - pose.knee
  // These are world-space targets. Remove the game's residual tilt.
  const tilt = radToDeg(signed(frame.visualAngle))
  pose.lean += tilt
  pose.hip = thigh - tilt
  return pose
}

export function contactDraft(take, draft, athlete) {
  if (!validDraft(take.id, take.direction, draft)) throw RangeError('Unknown contact draft')
  const motion = drafts[take.direction][draft]
  // The earlier blind comparison uses the approved draft's pivot.
  const pivot = motion === drafts.blind.v2 ? drafts.blind.v3 : motion
  const touch = take.frames[take.contact]
  const pitch = radToDeg(signed(touch.visualAngle))
  const sweep = take.frames[0].visualAngle - touch.visualAngle
  const level = contactLevel(touch.hullY)
  const travel = level - contactLevel(take.frames.at(-1).hullY)
  const frames = take.frames.map((frame, i) => {
    const turn = frame.visualAngle - touch.visualAngle
    const sample = profile => i < take.contact
      ? approach(frame, profile, pitch, radToDeg(turn), 1 - turn / sweep)
      : compress(frame, profile.contact, bottomLegs[take.direction],
        (level - contactLevel(frame.hullY)) / travel, (i - take.contact) * take.step)
    return {...frame, pose: sample(pivot), displayPose: pivot === motion ? undefined : sample(motion)}
  })

  // Fit the incoming velocity once to retain gravitational acceleration.
  // On contact transfer support to the same point on the moving sheet.
  const meter = bodyMeter(castRig(athlete))
  const {height, ankle, hip} = meter.sole(frames[take.contact].pose, -touch.yaw, touch.visualAngle,
    (rig, center, sole) => ({
      height: sole.height,
      ankle: rig.joints.ankle.matrixWorld.elements[12] - center.x,
      hip: rig.joints.hip.matrixWorld.elements[12] - center.x
    }))
  // On the visible entry the forward reach puts the mass centre well
  // ahead of the feet. Align midfoot with the flat patch by translating
  // the entire approach once, without sliding the feet at contact.
  const offset = take.direction === 'visible' ? -hip : 0
  const correction = level + height - touch.airY
  frames.forEach((frame, i) => {
    if (i < take.contact) {
      if (offset) frame.approachX = frame.x + offset
      frame.approachY = frame.airY + correction * i / take.contact
    } else {
      frame.planted = true
      frame.plantX = touch.x + ankle + offset
    }
  })
  return {...take, draft, frames}
}
