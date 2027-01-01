import {MathUtils} from 'three'
import {bodyMeter, poses, signed} from '../../web/flight.js'
import {castRig} from '../../web/visuals/rig.js'
import {contactLevel, springPlacement} from '../../web/visuals/contact.js'

const {degToRad, lerp, radToDeg, smoothstep} = MathUtils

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
const entries = {
  blind: {
    // The higher pivot needs more rib extension to keep the shoulders
    // behind the feet. Keep the same head angle and overhead reach.
    contact: contactPose({lean: -5, lumbar: 0, middle: -7, chest: -23, neck: 21, arm: 162}),
    torsoStart: .47, reachStart: .26, reachEnd: 1.1
  },
  visible: {
    // Keep the chest forward as the legs come under. The thigh
    // compensates for 10° more knee flexion to preserve the foot line.
    contact: contactPose({lean: 40, lumbar: 1, middle: 1, chest: -2, neck: -12, arm: 64, hip: 5.80, knee: 22}),
    torsoStart: 0, reachStart: .17, reachEnd: 1.32
  }
}
const bottom = {lean: 0, lumbar: 0, middle: 0, chest: 0, neck: 1, shoulder: 179, spread: 4, elbow: 1}
// The visible entry drives to straight knees. Aim the thigh over
// midfoot at each endpoint so extension doesn't move the planted ankle.
export const flatHip = -4.92
const straightLegs = {hip: flatHip, knee: 0}
const bottomLegs = {
  blind: {hip: 8.67, knee: 28},
  visible: straightLegs
}
const facing = frame => Math.cos(frame.yaw) < 0 ? -1 : 1
export const pitchOf = frame => facing(frame) * radToDeg(signed(frame.visualAngle))
// The forward exit drives the shoulders down. For a back, turn the body
// as a unit on the toes and specify just the bend between thigh and pelvis.
const exits = {
  forward: {thigh: 6, lean: 36, lumbar: 1, middle: 6, chest: 6, neck: 4, shoulder: 116},
  backward: {thigh: 7.5, hip: -3.5, lumbar: 0, middle: -6, chest: -20, neck: 17, shoulder: 180}
}

// Airborne version of the same toe-off key, without a bed constraint.
export function exitPose(direction) {
  const {thigh, hip, lean, ...upper} = exits[direction]
  return {...poses.takeoff, ...upper, hip: thigh, lean: lean ?? hip - thigh}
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
  if (motion === entries.visible) {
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
    const rise = lerp(load ** 3, load, .33)
    // Carry the turn around the planted ankles. Rotate the thigh and
    // trunk together, preserving hip flexion and settling over midfoot.
    const turn = 12 * load * (1 - load) ** 1.6
    thigh += turn
    pose.lean = lerp(target.lean, bottom.lean, rise) - turn
  }
  pose.knee = lerp(target.knee, legs.knee, bend)
  pose.ankle = stance.ankle + thigh - stance.hip + stance.knee - pose.knee
  // These are world-space targets. Remove the game's residual tilt.
  const tilt = pitchOf(frame)
  pose.lean += tilt
  pose.hip = thigh - tilt
  return pose
}

export function approvedEntry(take, rig) {
  const motion = entries[take.direction]
  const touch = take.frames[take.contact]
  const pitch = pitchOf(touch)
  const sweep = take.frames[0].visualAngle - touch.visualAngle
  const level = contactLevel(touch.hullY)
  const travel = level - contactLevel(take.frames.at(-1).hullY)
  const frames = take.frames.map((frame, i) => {
    const turn = frame.visualAngle - touch.visualAngle
    const pose = i < take.contact
      ? approach(frame, motion, pitch, facing(touch) * radToDeg(turn), 1 - turn / sweep)
      : compress(frame, motion.contact, bottomLegs[take.direction],
        (level - contactLevel(frame.hullY)) / travel, (i - take.contact) * take.step)
    return {...frame, pose, displayPose: undefined}
  })

  // Fit the incoming velocity once to retain gravitational acceleration.
  // On contact transfer support to the same point on the moving sheet.
  const meter = bodyMeter(rig)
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
  return {...take, frames}
}

// Roll around the toe joint plus the arc of the rounded sock. Fitting
// both sock meshes gives a pad radius of 19 mm increasing by 5 mm per
// radian. Integrate from the flat plant so scrubbing is deterministic.
export const flatPitch = stance.hip - stance.knee - stance.ankle
export function ankleTravel(toe, roll) {
  const reach = a => toe.x * Math.cos(a) - toe.y * Math.sin(a)
  const angle = degToRad(roll)
  const arc = angle * (.019 + .0025 * angle)
  return reach(degToRad(flatPitch)) - reach(degToRad(flatPitch) - angle) + arc
}

// The heel is still rising on the last supported tick. Easing to rest
// there would stop the turn just as the airborne spin takes over.
export function backRoll(t) {
  const u = Math.max(0, (t - .30) / .70)
  return u * u * (1.9 - .9 * u)
}

// A player can also initiate a back flip off a plain jump. In that
// case blend out of the live pose toward the same straight-leg push.
function upright(frame, rig) {
  const tilt = pitchOf(frame)
  const pose = {...poses.takeoff, ...bottom, shoulder: 180, elbow: 0, lean: tilt,
    hip: straightLegs.hip - tilt, ankle: straightLegs.hip - flatPitch}
  const dx = bodyMeter(rig).sole(pose, -frame.yaw, frame.visualAngle,
    rig => rig.joints.ankle.matrixWorld.elements[12] - rig.joints.hip.matrixWorld.elements[12])
  return {...frame, pose, planted: true, plantX: frame.x + dx}
}

export function reboundFrames(frames, direction, rig, entry,
  {extension = poses.takeoff.ankle, longFront = false, frontFoot} = {}) {
  const start = entry?.frames.at(-1) ?? upright(frames[0], rig)
  const lift = frames.length - 1
  const target = frontFoot ? {...exits.forward, thigh: 0} : exits[direction]
  const standing = entry?.direction === 'straight'
  const legs = {hip: start.pose.hip + pitchOf(start), knee: start.pose.knee}
  const toe = rig.joints.toe.position
  const point = frontFoot?.angle ?? extension + flatPitch - target.thigh
  const rollAt = frontFoot?.roll ?? (direction === 'backward' ? backRoll : t => smoothstep(t, .36, 1))
  const travel = ankleTravel(toe, point)
  return frames.map((frame, i) => {
    if (!i) return start
    const t = i / lift
    // Let the bed start the turn. Keep turning through release, with
    // the forward arm sweep building speed behind the chest movement.
    const turn = t * t * (1.6 - .6 * t)
    const push = smoothstep(t, 0, .68)
    const pose = {...start.pose}
    const tilt = pitchOf(frame)
    // Open the ribs from the bottom of the stroke. The arch reaches
    // its peak as the toes leave, while the whole body keeps turning.
    const rise = direction === 'backward' ? smoothstep(t, 0, 1) : turn
    for (const key of ['lumbar', 'middle', 'chest', 'neck']) {
      pose[key] = lerp(start.pose[key], target[key], rise)
    }
    if (standing) {
      const swing = smoothstep(t, 0, .8)
      for (const key of ['shoulder', 'spread', 'elbow']) pose[key] = lerp(start.pose[key], entry.reach[key], swing)
      // The live push already blends from the neutral arm swing. Aim
      // that swing directly at the forward reach before fitting the foot.
      if (longFront) pose.shoulder = lerp(start.pose.shoulder, target.shoulder, smoothstep(t, 0, .75))
      else if (direction === 'forward') pose.shoulder = lerp(pose.shoulder, target.shoulder, t * t)
    } else {
      pose.shoulder = lerp(start.pose.shoulder, target.shoulder, longFront ? smoothstep(t, 0, 1) : t * t)
      pose.elbow = lerp(start.pose.elbow, 0, push)
    }
    pose.knee = lerp(legs.knee, 0, push)
    // Let the leg follow the ankle over the toes. Driving the thigh
    // from time alone pulls the hips back before the heel comes up.
    const roll = point * rollAt(t)
    const advance = ankleTravel(toe, roll)
    const straight = straightLegs.hip
    const rotation = (target.thigh - straight) * advance / travel
    const thigh = lerp(legs.hip, straight, push) + rotation
    pose.hip = thigh - tilt
    // Keep the rib cage over the pelvis through the leg drive. The
    // small residual extension softens as the legs finish pointing.
    if (direction === 'backward') {
      pose.lean = tilt - rotation + (target.hip - straight) * rise + (start.pose.lean - pitchOf(start)) * (1 - push)
    } else if (longFront) {
      // In play the arm sweep and ribs lead the turn. Extend the hips
      // with the knees and leave the fold to the player's shape key.
      const extended = lerp(start.pose.hip + start.pose.lean, straight, push)
      pose.lean = extended - straight * t * t - pose.hip
    } else pose.lean = tilt + target.lean * turn
    pose.ankle = thigh - pose.knee - flatPitch + roll
    // The heel is free to round into the cuff before the toes unload.
    return {...frame, displayPose: undefined, pose, planted: i < lift, plantX: start.plantX + facing(start) * advance,
      forefootPoint: smoothstep(pose.ankle, 18, extension)}
  })
}

// Fit the live sheet first, then transfer the load to the planted ankle.
// Share this placement between the scrubbed study and the playable cut.
export function placeContact(state, rig, support, minY, heightAt, sit) {
  if (state.approachX !== undefined) state.x = state.approachX
  if (state.stanceX !== undefined) state.x = state.stanceX
  if (state.plantX !== undefined) state.x = state.plantX - rig.joints.ankle.matrixWorld.elements[12]
  const contact = support(state, minY)
  if (state.plantX !== undefined) return {height: contact.height + (state.planted ? 0 : state.clearance)}
  if (state.flightWeight === 1) return {height: Math.max(contact.height, state.airY)}
  if (state.flightWeight) {
    const free = springPlacement(state, rig.joints, heightAt, sit, contact)
    return {height: lerp(free.height, Math.max(contact.height, state.airY), state.flightWeight),
      plant: free.plant * (1 - state.flightWeight)}
  }
  if (state.approachY !== undefined) {
    // The last millimetre of sock clearance can close again as the
    // sheet rises. Keep that pressure until the toe separates cleanly.
    const gap = Math.max(0, state.approachY - contact.height)
    const lift = state.v > 0 ? smoothstep(gap, .001, .003) : 1
    const height = contact.height + gap * lift
    // On cancellation the next support can be the pelvis or the back.
    // Join its actual sheet height before returning to regular placement.
    if (state.freeWeight != null) {
      const free = springPlacement(state, rig.joints, heightAt, sit, contact)
      return {height: lerp(height, free.height, state.freeWeight), plant: free.plant * state.freeWeight}
    }
    return {height}
  }
  // The visible sheet can fall away before the last predicted toe key.
  // Carry the clearance at the sock rather than dropping with the bed
  // and then catching up to the flight in a single tick.
  if (state.stanceX !== undefined && state.phase === 'air') {
    return {height: Math.max(contact.height, (state.supportLevel ?? contactLevel(state.hullY)) + contact.extent)}
  }
  return springPlacement(state, rig.joints, heightAt, sit, contact)
}

export function contactTake(take, athlete) {
  const options = take.id === 'entry' ? entries : take.id === 'exit' ? exits : null
  if (!options || !Object.hasOwn(options, take.direction)) throw RangeError('Unknown contact study')
  const rig = castRig(athlete)
  if (take.id === 'entry') return approvedEntry(take, rig)
  const entry = approvedEntry(take.entry, rig)
  return {...take, frames: reboundFrames(take.frames, take.direction, rig, entry),
    arch: take.direction === 'backward' ? take.lift : undefined}
}
