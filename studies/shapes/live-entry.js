import {MathUtils} from 'three'
import {feetBend} from '../../web/spring-flight.js'
import {bodyMeter} from '../../web/flight.js'
import {contactLevel} from '../../web/visuals/contact.js'
import {fittedPose} from '../../web/visuals/positions.js'
import {blendPose} from '../../web/visuals/spring-frame.js'
import {ankleTravel, approvedEntry, backRoll, flatHip, flatPitch, pitchOf} from './contact-pose.js'
import {entries, recordings} from './motion.js'

const {clamp, degToRad, lerp, radToDeg, smoothstep} = MathUtils

// Measure the shoulder relative to the hip. The whole athlete is still
// descending, so world height cannot tell us if the chest is coming up.
function chestAngle(rig, frame) {
  rig.root.rotation.set(0, -frame.yaw, frame.visualAngle, 'ZYX')
  rig.applyPose(frame.pose, true)
  const hip = rig.joints.hip.matrixWorld.elements
  const shoulder = rig.joints.shoulder.matrixWorld.elements
  return Math.sign(Math.cos(frame.yaw)) * radToDeg(Math.atan2(shoulder[12] - hip[12], shoulder[13] - hip[13]))
}

// The studio singles are two pose tracks. Only look up their joint angles,
// never their position, spring state, or launch velocity.
export function entryTracks(rig) {
  const read = recordings()
  return Object.fromEntries(entries.map(side => {
    const {frames, contact} = approvedEntry(read('entry', side), rig)
    const sign = side === 'visible' ? 1 : -1
    const angles = frames.slice(0, contact + 1).map(frame => sign * pitchOf(frame))
    return [side, {frames, contact, sign, angles}]
  }))
}

// Find the closest two samples of the *last* turn and interpolate between
// them. Beyond contact, continue at the incoming angular rate. The bed
// arrests the reference turn, so its later angles can't identify a phase.
export function matchingFrame(angles, angle) {
  let i = 1
  while (i < angles.length - 1 && angles[i] < angle) i++
  return i - 1 + (angle - angles[i - 1]) / (angles[i] - angles[i - 1])
}

// Measure from the upright of the final turn, even when a high jump
// still has more than 180° to go. Keep the gate, key and readout aligned.
export function entryAngle(frame, touch) {
  return pitchOf(touch) + Math.sign(Math.cos(touch.yaw)) * radToDeg(frame.visualAngle - touch.visualAngle)
}

// recordApproach starts a new forecast at the first unheld tick.
export function entryStart(frames, contact, step, time, maxAngle) {
  const ticks = Math.ceil(time / (step * 1000)) - 1
  for (let i = Math.max(0, contact - ticks); i < contact; i++) {
    if (Math.abs(entryAngle(frames[i], frames[contact])) < maxAngle) return i
  }
  return contact
}

function sample(frames, index) {
  const a = frames[Math.floor(index)], b = frames[Math.ceil(index)]
  return {pose: blendPose(a.pose, b.pose, index % 1), pitch: lerp(pitchOf(a), pitchOf(b), index % 1)}
}

// Keep the live tilt error visible instead of rotating every landing to
// the same world-space pose. Move the thigh and trunk together so that
// the hip fold stays intact. Level the sock as the sheet takes the load.
function fit(source, tilt, residual, knee, flat) {
  const turn = source.pitch - tilt + residual + .49 * (knee - source.pose.knee)
  const hip = source.pose.hip + turn
  return {...source.pose, knee, hip, lean: source.pose.lean - turn,
    ankle: lerp(source.pose.ankle, hip + tilt - knee - flatPitch, flat)}
}

function foot(meter, frame) {
  return meter.sole(frame.pose, -frame.yaw, frame.visualAngle, (rig, center, sole) => {
    const m = rig.joints.ankle.matrixWorld.elements
    return {dx: m[12] - center.x, depth: center.y - m[13], height: sole.height}
  })
}

function rotate(pose, angle, roll = 0) {
  pose.hip += angle
  pose.lean -= angle
  pose.ankle += angle * (1 - roll)
}

// Measure rotation separately from the small bend in the set. A straight
// pose at this angle has the same ankle-to-shoulder line as the draft.
export function bodyLine(rig, pose) {
  rig.root.rotation.set(0, 0, 0)
  rig.applyPose(pose, true)
  const a = rig.joints.ankle.matrixWorld.elements
  const b = rig.joints.shoulder.matrixWorld.elements
  return radToDeg(Math.atan2(a[12] - b[12], b[13] - a[13]))
}

// Close the horizontal chain from the foot to the mass centre. Preserve
// the joint fold and use the ankle for the last few degrees of balance.
function balanceAt(frame, meter, facing, offset, weight = 1) {
  const {dx, depth} = foot(meter, frame)
  const target = (frame.plantX - frame.x - offset) / Math.hypot(dx, depth)
  const angle = Math.asin(clamp(target, -1, 1)) - Math.atan2(dx, depth)
  rotate(frame.pose, weight * clamp(facing * radToDeg(angle), -9, 9))
}

// Integrate a positive speed between the incoming turn and the first
// supported key. Keep both end speeds, even if there is very little
// angle left to cover. A hard angle cap would leave a visible pause.
function smoothTurn(angles, contact, blind, correct) {
  // A front can lose most of its speed in one tick at the end of the
  // opening clip. Bridge the sudden slowdown as well as any reversal.
  const dip = angles.findIndex((a, i) => i && (a >= angles[i - 1] ||
    (blind && i >= 2 && a - 2 * angles[i - 1] + angles[i - 2] > .4)))
  if (dip < 0 || dip >= contact) return
  let from = Math.max(0, dip - 5)
  while (from > 0 && angles[from] < angles[contact] + .15 * (contact - from)) from--
  let to = contact
  // Leave at least 50 ms for a fast front to slow into the next key.
  while (to > dip + (blind ? 10 : 0) && angles[to - 1] < angles[from] - .28 * (to - from)
      && angles[to - 1] > angles[to]) to--
  const span = to - from
  const distance = angles[from] - angles[to]
  if (distance <= 0) {
    // Already past upright. Settle to the actual landing instead of
    // returning to the arch at the beginning of the recorded entry.
    for (let i = 1; i < contact; i++) correct(i, lerp(angles[0], angles[contact], smoothstep(i, 0, contact)))
    return
  }
  const incoming = Math.max(0, from ? angles[from - 1] - angles[from] : angles[0] - angles[1]) * span
  const outgoing = Math.max(0, angles[to] - angles[to + 1]) * span
  const power = Math.max(5, 1.7 * (incoming + outgoing) / distance)
  const cruise = (power * distance - incoming - outgoing) / (power - 2)
  for (let i = from + 1; i < to; i++) {
    const t = (i - from) / span
    const travel = cruise * t + (incoming - cruise) * (1 - (1 - t) ** power) / power
      + (outgoing - cruise) * t ** power / power
    correct(i, angles[from] - travel)
  }
}

function liftChest(rig, matched, contact, sign) {
  // In either direction, the remaining angle decreases towards upright.
  const blind = sign < 0
  const chest = [], line = [], leg = []
  for (let i = 0; i <= contact + 1; i++) {
    const frame = matched[i]
    const angle = sign * chestAngle(rig, frame)
    const hip = rig.joints.hip.matrixWorld.elements
    const shoulder = rig.joints.shoulder.matrixWorld.elements
    const ankle = rig.joints.ankle.matrixWorld.elements
    const facing = Math.sign(Math.cos(frame.yaw))
    const dx = sign * facing * (hip[12] - ankle[12]), dy = hip[13] - ankle[13]
    leg.push({dx, dy, torso: Math.hypot(shoulder[12] - hip[12], shoulder[13] - hip[13])})
    chest.push(angle)
  }
  smoothTurn(chest, contact, blind, (i, angle) => {
    matched[i].pose.lean += sign * (angle - chest[i])
    chest[i] = angle
  })
  const past = chest[0] <= 0 && chest[0] < chest[contact]
  const settle = past ? 1 : 1 - smoothstep(Math.abs(chest[contact]), 2, 5)
  if (settle) {
    // When the chest is already upright, balancing over the ankle
    // can carry it past the finish and back. Settle in one motion.
    const end = matched.length - 1
    const finish = sign * chestAngle(rig, matched[end])
    for (let i = contact + 1; i < end; i++) {
      const target = lerp(chest[contact], finish, smoothstep(i, contact, end))
      const current = sign * chestAngle(rig, matched[i])
      matched[i].pose.lean += sign * settle * (target - current)
      if (i === contact + 1) chest[i] = lerp(current, target, settle)
    }
  }
  // On a nearly upright return the feet can overtake the rising chest
  // and then swing back. Keep the ankle-to-shoulder turn continuous by
  // rotating the free leg around the hip, without changing knee flexion.
  for (const [i, {dx, dy, torso}] of leg.entries()) {
    const tilt = degToRad(chest[i])
    line.push(radToDeg(Math.atan2(dx + torso * Math.sin(tilt), dy + torso * Math.cos(tilt))))
  }
  smoothTurn(line, contact, blind, (i, angle) => {
    const {dx, dy, torso} = leg[i]
    const across = torso * Math.sin(degToRad(chest[i] - angle)) / Math.hypot(dx, dy)
    const turn = sign * (radToDeg(Math.atan2(dx, dy) + Math.asin(clamp(across, -1, 1))) - angle)
    // The grip fit depends on thigh pitch. Preserve the arm path as
    // the hands leave the shins, even on a last-moment tuck release.
    const pose = matched[i].pose
    const shoulder = fittedPose(pose).shoulder
    pose.hip += turn
    pose.ankle += turn * smoothstep(i / contact, .65, 1)
    pose.shoulder += shoulder - fittedPose(pose).shoulder
  })
}

// On a front, even a small remaining fold can turn the legs quickly.
// A back already brings them forward, except in a deep pike.
export function openingFold({hip, lean, knee}, direction) {
  if (direction === 'blind') return smoothstep(hip + lean, 1, 14)
  return knee < 3 ? smoothstep(hip + lean, 24, 49) : 0
}

function unfold(live, touch, contact, i) {
  const first = live[0]
  const t = i / contact
  // Cubic in world space. Carry the incoming rotation at the start
  // and half the mean opening speed into the first supported key.
  const u = t * t * (2.5 - 1.5 * t)
  const facing = Math.sign(Math.cos(first.yaw))
  const delta = frame => facing * radToDeg(frame.visualAngle - first.visualAngle)
  const angle = delta(touch) * u + delta(live[1]) * i * (1 - t) ** 2
  const pose = {...blendPose(first.pose, touch.pose, u)}
  const turn = angle - delta(live[i])
  pose.hip += turn
  pose.lean -= turn
  pose.ankle = lerp(first.pose.ankle, touch.pose.ankle, smoothstep(t, .18, 1))
  const straighten = first.pose.knee > 20 ? smoothstep(t, 0, 1) : smoothstep(t, .35, .96)
  pose.knee = lerp(first.pose.knee, touch.pose.knee, straighten)
  pose.shoulder = lerp(first.pose.shoulder, touch.pose.shoulder, t * t)
  return pose
}

// Match the shoulder independently on a late shape release. If the arms
// are still down, keep the reach going through compression instead of
// racing up to a near-overhead arrival in the remaining few air ticks.
function approachPose(matched, live, contact, blend, direction) {
  const blind = direction === 'blind'
  const folded = openingFold(live[0].pose, direction)
  // The calf grip changes the visible shoulder angle in a tuck or pike.
  // Account for the grip fading as the legs unfold.
  const start = fittedPose(live[0].pose).shoulder
  const speed = (matched[contact].pose.shoulder - start) / contact
  const late = blind ? smoothstep(speed, 2.6, 4) : smoothstep(speed, 3.3, 4.6)
  const bottom = matched.length - 1
  // A smoothstep reaches 1.5 times the mean rate. Allow the arms to
  // use the whole compression on a short approach (about 7.5°/tick).
  const swing = Math.abs(matched[bottom].pose.shoulder - start)
  const end = Math.min(bottom, Math.max(contact + (blind ? .68 : .6) * (bottom - contact), swing / 5))
  const finish = Math.min(14, bottom)
  for (const [i, frame] of matched.entries()) {
    if (i < contact) {
      const pose = blendPose(live[i].pose, frame.pose, smoothstep(i, 0, blend))
      frame.pose = folded ? blendPose(pose, unfold(live, matched[contact], contact, i), folded) : {...pose}
    }
    // Continue a very late opening on the loaded sheet. Do this before
    // fitting the shoulder so the arm swing only accelerates once.
    if (contact < finish && i > 0 && i < finish) {
      frame.pose = blendPose(live[Math.min(i, contact - 1)].pose, frame.pose, smoothstep(i, 0, finish))
    }
    if (late) {
      const reach = lerp(start, matched.at(-1).pose.shoulder, smoothstep(i, 0, end))
      frame.pose.shoulder += late * (reach - fittedPose(frame.pose).shoulder)
    }
  }
}

// A straight bounce already has its own leg and arm swing. Flatten
// the foot on approach and keep the ankle where that foot arrived.
export function standingEntry(source, contact, rig, reach, priorPlant) {
  const meter = bodyMeter(rig)
  const touch = source[contact]
  const facing = Math.sign(Math.cos(touch.yaw))
  const frames = source.map((frame, i) => {
    // During a second compression the controller may still be reporting
    // a previous arm upswing. Follow actual depression through the stroke.
    const bend = smoothstep(touch.airY - frame.airY, 0, .94)
    const pose = {...(i < contact ? frame.pose : blendPose(touch.pose, feetBend, bend))}
    const u = i >= contact ? 1 : smoothstep(i, Math.max(0, contact - 33), contact)
    pose.hip += (flatHip - pitchOf(frame)) * u
    pose.lean += pitchOf(frame) * u
    pose.ankle = lerp(pose.ankle, pose.hip + pitchOf(frame) - pose.knee - flatPitch, u)
    return {...frame, pose}
  })
  const {height, dx} = foot(meter, frames[contact])
  const correction = contactLevel(touch.hullY) + height - touch.airY
  for (let i = contact; i < frames.length; i++) {
    frames[i].plantX = priorPlant ?? touch.x + dx
    if (i > contact || priorPlant !== undefined) balanceAt(frames[i], meter, facing, 0)
  }
  return {direction: 'straight', frames, contact, correction, blend: contact, reach}
}

// The collision shape can still be unfolding when the matched feet land.
// Join the descending centre to the loaded stroke with the velocity at
// each end. Subtract the posed sole height to get the visible sheet level.
function loadSheet(frames, contact, step, meter) {
  const touch = frames[contact], last = frames[contact - 1]
  const span = Math.min(Math.round(.08 / step), frames.length - contact - 2)
  const samples = frames.slice(contact, contact + span + 2)
  const soles = samples.map(frame => foot(meter, frame).height)
  const y = samples.map((frame, i) => contactLevel(frame.hullY) + soles[i])
  if (span < 2) return {correction: y[0] - touch.airY}
  const incoming = touch.airY - last.airY
  const outgoing = y[span + 1] - y[span]
  // Keep a few millimetres under the sock on the last airborne key.
  // Let the cloth start moving between keys as the gap closes.
  const lastSole = foot(meter, last).height
  const start = clamp(lastSole + .004 + incoming, y[0], soles[0])
  const correction = start - touch.airY
  const gap = last.airY + correction * smoothstep(contact - 1, 0, contact) - lastSole
  const levels = [clamp(gap - .001, 0, last.hullY)]
  for (let i = 0; i <= span; i++) {
    const t = i / span
    const height = lerp(start, y[span], smoothstep(t, 0, 1)) +
      i * (1 - t) ** 2 * incoming - (span - i) * t ** 2 * outgoing
    levels.push(Math.min(0, height - soles[i]))
  }
  return {correction, levels}
}

// The single can run out of keys when the gymnast opens past upright or
// turns farther than the recorded compression. Keep the arm and knee
// motion, but centre the body on the live turn until the bed takes over.
function carryThroughContact(frames, contact, loaded, weight, rig) {
  const touch = frames[contact], tilt = pitchOf(touch)
  const start = bodyLine(rig, frames[0].pose)
  // Even the legs can already be past the final pitch on a steep back.
  // Leave enough of that lean to keep turning as the body straightens.
  const travel = tilt - entryAngle(frames[0], touch)
  const lead = chestAngle(rig, frames[0]) < 0 ? Math.max(0, start - travel / 2) : 0
  const speed = tilt - entryAngle(frames[contact - 1], touch)
  const duration = Math.max(1, loaded - contact)
  for (let i = 1; i < frames.length - 1; i++) {
    const frame = frames[i]
    // Integrate a linear slowdown about the planted foot while the
    // controller confirms contact. Only then can the stance recover.
    const t = Math.min(1, (i - contact) / duration)
    const target = i < contact ? lerp(start, lead, smoothstep(i, 0, contact))
      : lead + tilt + speed * duration * t * (1 - t / 2) - pitchOf(frame)
    rotate(frame.pose, weight(i) * (target - bodyLine(rig, frame.pose)), 1 - smoothstep(i / contact, .65, 1))
  }
}

export function matchEntry(take, track, rig) {
  const {contact, frames} = take
  const {angles, sign, frames: keys, contact: hit} = track
  const touch = frames[contact]
  const level = contactLevel(touch.hullY)
  const travel = level - contactLevel(frames.at(-1).hullY)
  if (!(travel > 0)) return
  const tilt = pitchOf(touch)
  const facing = Math.sign(Math.cos(touch.yaw))
  const phase = frame => matchingFrame(angles, sign * entryAngle(frame, touch))
  // Match the angle on entry. Give the clock more weight as the feet
  // approach the bed, leaving room to finish opening during compression.
  const first = Math.max(0, phase(frames[0]))
  const last = phase(touch)
  const expected = lerp(last, hit, .7)
  const angularArrival = clamp(expected, hit - 7, hit + 7)
  const bottom = keys.length - 1
  const meter = bodyMeter(rig)
  // Evaluate the key as it will actually be shown, including the incoming
  // rotation, the bent knees and the correction about the planted ankle.
  function landing(index) {
    const source = sample(keys, index)
    const residual = clamp((tilt - source.pitch) * .4, -7, 7)
    const pose = fit(source, tilt, residual, keys[hit].pose.knee, 1)
    const frame = {...touch, pose}
    const {dx, depth} = foot(meter, frame)
    // On a short return the feet need more room to come under the hips
    // or the toe will have to slide forward as the heel lifts.
    const balance = clamp(-2 / 3 * radToDeg(Math.atan2(dx * facing + .04, depth)), -8, 13)
    return {index, residual, balance, chest: sign * (chestAngle(rig, frame) - balance)}
  }
  let key = landing(angularArrival)
  // Preserve room to keep lifting. Search only forward from the angular
  // match, moving into compression if this athlete is already higher.
  const target = .6 * sign * chestAngle(rig, frames[0])
  while (key.chest > target && key.index < bottom - 1) {
    const next = landing(Math.floor(key.index) + 1)
    if (next.chest <= target) {
      const fraction = (key.chest - target) / (key.chest - next.chest)
      key = landing(lerp(key.index, next.index, fraction))
      break
    }
    key = next
  }
  const {index: arrival, residual, balance} = key
  // A very late opening leaves time to go straight to the next key.
  // Don't replay a full 215 ms fold in the last few ticks of a layout.
  const room = smoothstep(contact, 17, 32)
  const startKey = clamp(lerp(arrival, first, room), 0, arrival)
  const matched = frames.map((frame, i) => {
    let pose
    if (i < contact) {
      const time = i / contact
      const angular = phase(frame)
      const align = smoothstep(time, 0, 1)
      // A fast layout can lose most of its spin as it opens. Measure
      // progress along the remaining turn so the arms never rewind.
      const progress = last > first ? lerp(time, (angular - first) / (last - first), .3) : time
      const index = clamp(lerp(startKey, arrival, progress), startKey, arrival)
      const source = sample(keys, index)
      const flat = smoothstep(time, .65, 1)
      const knee = index >= hit ? keys[hit].pose.knee : lerp(source.pose.knee, keys[hit].pose.knee, flat)
      const pitch = pitchOf(frame)
      // Spread the tilt correction across the approach. Waiting for the
      // heel to flatten can briefly reverse an over-rotated somersault.
      pose = fit(source, pitch, lerp(pitch - source.pitch, residual, align), knee, flat)
    } else {
      const t = (i - contact) / (frames.length - 1 - contact)
      const source = sample(keys, lerp(arrival, bottom, t))
      const knee = sample(keys, lerp(hit, bottom, t)).pose.knee
      const load = clamp((level - contactLevel(frame.hullY)) / travel, 0, 1)
      pose = fit(source, pitchOf(frame), residual * (1 - load), knee, 1)
    }
    return {...frame, pose}
  })
  // Joining a later key can leave a much longer shoulder swing than the
  // original single. Use more of the approach for that transition.
  const swing = Math.abs(matched[Math.floor(.4 * contact)].pose.shoulder - frames[0].pose.shoulder)
  const blend = Math.min(.94 * contact, Math.max(16, .29 * swing))
  for (const [i, frame] of matched.entries()) {
    const reach = i < contact ? smoothstep(i / contact, .22, 1)
      : 1 - clamp((level - contactLevel(frame.hullY)) / travel, 0, 1)
    rotate(frame.pose, balance * reach)
  }
  approachPose(matched, frames, contact, blend, take.direction)
  // A linear stop needs half the angular travel of an unbraked turn.
  // Reserve those keys after the last angle the controller observes.
  const loaded = Math.max(contact, matched.findIndex((frame, i) => i >= contact && frame.phase === 'bed'))
  const confirmed = matched[loaded + 1] ?? touch
  const stop = phase(confirmed) + (loaded - contact) / 2
  const upright = matchingFrame(angles, 0)
  const carry = sign > 0 && tilt > 0 ? Math.max(
    smoothstep(first, hit, upright),
    smoothstep(stop, bottom - (upright - hit), bottom)
  ) : 0
  const weight = i => carry * (1 - smoothstep(i, loaded, matched.length - 1))
  if (carry) carryThroughContact(matched, contact, loaded, weight, rig)
  // Pin the ankle exactly where this approach puts it. There must be no
  // airborne translation to the centre of a different recorded stance.
  const {dx} = foot(meter, matched[contact])
  const plantX = touch.x + dx
  const end = matched.at(-1)
  // Keep some travel through the stance, with zero extra lateral speed
  // at first touch and at maximum load. Carry the balance into rebound.
  const offset = .35 * (plantX - end.x - foot(meter, end).dx)
  for (let i = contact; i < matched.length; i++) {
    const frame = matched[i]
    frame.plantX = plantX
    if (i > contact) balanceAt(frame, meter, facing, offset * smoothstep(i, contact, matched.length - 1), 1 - weight(i))
  }
  const stopAt = carry && loaded + 1 < matched.length ? loaded : contact
  liftChest(rig, matched, stopAt, sign)
  // Carrying an over-rotation through loading can adjust the free leg
  // at first touch. Anchor the finished pose, including that adjustment.
  if (stopAt > contact) {
    const anchor = touch.x + foot(meter, matched[contact]).dx
    for (let i = contact; i < matched.length; i++) matched[i].plantX = anchor
    // The carried turn and the ankle balance both unwind after loading.
    // Their independent fades can swing the centre past its final stance
    // and back. Fit one path between the finished poses about the same foot.
    const displacement = frame => anchor - foot(meter, frame).dx - frame.x
    // Find the reachable bottom stance before blending by carry, so a
    // partial carry applies the same correction at the last two keys.
    const balanced = {...end, pose: {...end.pose}}
    balanceAt(balanced, meter, facing, 0)
    const from = displacement(matched[loaded]), to = displacement(balanced)
    for (let i = loaded + 1; i < matched.length; i++) {
      const u = smoothstep(i, loaded, matched.length - 1)
      balanceAt(matched[i], meter, facing, lerp(from, to, u), carry)
    }
  }
  return {...take, startKey, carry, frames: matched, ...loadSheet(matched, contact, take.step, meter)}
}

// The planted foot fixes one end of the rebound. The solver's horizontal
// trajectory fixes the other. Solve the small remaining pitch about the
// toe pad, keeping the same hip fold and final point as the studio.
export function fitRelease(exit, rig, rollAt = backRoll, point = 1) {
  const last = exit.at(-1)
  const meter = bodyMeter(rig)
  const {dx, depth} = foot(meter, last)
  const facing = Math.sign(Math.cos(last.yaw))
  const start = exit[0].plantX
  const toe = rig.joints.toe.position
  const extension = last.pose.ankle + flatPitch - last.pose.hip - pitchOf(last)
  let angle = 0
  for (let i = 0; i < 4; i++) {
    const target = facing * (start - last.x) + ankleTravel(toe, extension - point * radToDeg(angle))
    const actual = facing * dx * Math.cos(angle) + depth * Math.sin(angle)
    angle += (target - actual) / (depth + toe.x)
  }
  const correction = clamp(radToDeg(angle), -9, 9)
  const initial = start - exit[0].x - foot(meter, exit[0]).dx
  exit[0].offset = initial
  rotate(last.pose, correction, point)
  const end = foot(meter, last)
  last.plantX = last.x + end.dx
  last.offset = 0
  // A fading bounce may not even separate from the sheet. Reduce
  // the counterbalance along with the speed of the returning bed.
  const shift = .01 * smoothstep(last.v, 1, 2)
  const toeAngle = extension - point * correction
  const residual = start + facing * ankleTravel(toe, toeAngle) - last.plantX
  for (let i = 1; i < exit.length - 1; i++) {
    const frame = exit[i], t = i / (exit.length - 1)
    const roll = rollAt(t)
    const u = smoothstep(t, 0, 1)
    // Keep the weight over the loaded foot until the heel rises.
    // A centimetre of counterbalance lets the knees extend without
    // tipping the chest forward again on a short return.
    const balance = initial + exit[0].x - frame.x - facing * shift * smoothstep(t, 0, .5)
    // Finish the lateral transfer before the last few unloaded ticks.
    frame.offset = balance * (1 - smoothstep(t, .32, .92))
    frame.plantX = start + facing * ankleTravel(toe, toeAngle * roll) - residual * u
    // The toe rolls on the sheet while the centre follows one smooth
    // path. Solve the resulting thigh pitch instead of moving the root
    // a second time when the heel rises.
    frame.pose.ankle -= point * correction * roll
    balanceAt(frame, meter, facing, frame.offset)
  }
}
