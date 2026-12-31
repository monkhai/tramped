import {MathUtils} from 'three'
import {bodyMeter, poses} from '../../web/flight.js'
import {blendTime} from '../../web/release-flight.js'
import {trampolineSettings} from '../../web/spring-flight.js'
import {castRig} from '../../web/visuals/rig.js'
import {armReach, contactLevel} from '../../web/visuals/contact.js'
import {blendPose, previewFlight} from '../../web/visuals/spring-frame.js'
import {ankleTravel, flatHip, flatPitch, pitchOf, placeContact, reboundFrames} from './contact-pose.js'
import {entryTracks, fitRelease, matchEntry, openingFold, standingEntry} from './live-entry.js'
import {liveTwist} from './live-twist.js'
import {entrySide, lowest} from './motion.js'

const {clamp, degToRad, lerp, radToDeg, smoothstep} = MathUtils

// One front and two backs, using only the same buttons as a live player.
// Both entry directions therefore feed a backward takeoff in a single run.
export const contactRun = {
  settings: trampolineSettings, speed: trampolineSettings.speed, seconds: 7.75,
  label: 'Front → Back → Back',
  input(game) {
    const tick = Math.round(game.total / game.stepSize)
    if (!tick) game.press('Space')
    if (tick === 31) game.press('ArrowRight')
    if (tick === 113) game.release('ArrowRight')
    if (tick === 400 || tick === 820) game.press('ArrowLeft')
    if (tick === 469 || tick === 888) game.release('ArrowLeft')
  }
}

// Two reproducible approaches on either side of a full back. The next
// charge compensates for the remaining angle, just as a player would.
function backPair(label, first, second) {
  return {...contactRun, label, seconds: 5.3, input(game) {
    const tick = Math.round(game.total / game.stepSize)
    if (!tick) game.press('Space')
    if (tick === 31 || tick === 382) game.press('ArrowLeft')
    if (tick === 31 + first || tick === 382 + second) game.release('ArrowLeft')
  }}
}

// Two back fulls. The first two taps are queued on the bed. The next
// pair comes on the rise, far enough apart to keep the elbows straight.
// Hold layout briefly after each wrap and open before landing.
const twists = {...contactRun, label: 'Bent arms', seconds: 4.75,
  labelAt: jump => jump < 2 ? 'Bent arms' : 'Straight arms',
  input(game) {
    const tick = Math.round(game.total / game.stepSize)
    if (!tick) game.press('Space')
    if (tick === 10 || tick === 380) game.press('ArrowLeft')
    if (tick === 113 || tick === 483) game.release('ArrowLeft')
    if ([115, 130, 510, 540].includes(tick)) game.press('ArrowUp')
    if ([120, 135, 515, 545].includes(tick)) game.release('ArrowUp')
    if (tick === 136 || tick === 546) game.press('KeyF')
    if (tick === 280 || tick === 630) game.release('KeyF')
  }
}

export const examples = {
  contact: contactRun,
  twist: twists,
  under: backPair('Under-rotated back', 78, 75),
  over: backPair('Over-rotated back', 87, 66)
}

// Measure rotation separately from the small bend in the set. A straight
// pose at this angle has the same ankle-to-shoulder line as the draft.
function bodyLine(rig, pose) {
  rig.root.rotation.set(0, 0, 0)
  rig.applyPose(pose, true)
  const a = rig.joints.ankle.matrixWorld.elements
  const b = rig.joints.shoulder.matrixWorld.elements
  return radToDeg(Math.atan2(a[12] - b[12], b[13] - a[13]))
}

// Until a flip is committed, push vertically over the same toe pad.
// A foot already behind the hips can extend farther than one out in
// front. Finish the point in the air once the foot is free to travel.
function verticalPush(exit, rig, upright, standing, air) {
  const first = exit[0], last = exit.at(-1)
  const advance = Math.sign(Math.cos(first.yaw)) * (last.x - first.plantX)
  // Leave a little heel speed at toe-off even with no flip queued.
  const roll = t => smoothstep(t, .35, 1.045) / smoothstep(1, .35, 1.045)
  let lo = 19, hi = poses.takeoff.ankle + flatPitch
  for (let i = 0; i < 10; i++) {
    const angle = (lo + hi) / 2
    if (ankleTravel(rig.joints.toe.position, angle) < advance) lo = angle
    else hi = angle
  }
  hi *= air
  const frames = exit.map((frame, i) => {
    if (!i) return first
    const t = i / (exit.length - 1)
    const u = roll(t)
    const pose = {...blendPose(first.pose, upright, standing ? smoothstep(t, 0, .68) : u)}
    if (standing) {
      for (const key of ['shoulder', 'spread', 'elbow']) pose[key] = frame.pose[key]
    }
    // Use the same leg drive in both paths, including on a late input.
    pose.hip += .49 * (frame.pose.knee - pose.knee)
    pose.knee = frame.pose.knee
    pose.ankle = pose.hip + upright.lean - pose.knee - flatPitch + hi * u
    return {...frame, visualAngle: first.visualAngle, pose}
  })
  fitRelease(frames, rig, roll, air)
  return frames
}

// Use a private spring checkpoint to find first touch, maximum depth and
// unloading. Never feed a draft pose or a predicted input to the controller.
function project(game, rig, tracks, previous, priorPlant = previous?.priorPlant) {
  if (Math.abs(Math.cos(game.yaw)) < .999) return
  const sim = previewFlight(game)
  const step = game.stepSize
  // A charge changes the final few supported ticks, after the solver
  // starts rotation but before the socks clear the bed. Reuse the
  // approach and replace only the portion after the input.
  const count = previous?.count ?? game.count
  const time = previous?.time ?? game.total
  const prefix = Math.round((game.total - time) / step)
  const frames = previous ? previous.frames.slice(0, prefix) : []
  let touch = previous?.touch < prefix ? previous.touch : undefined
  // A new push can compress the sheet twice. Budget a full forecast
  // after the input, excluding frames already shown to the player.
  while ((frames.length - prefix) * step < .95) {
    sim.step()
    if (sim.phase === 'miss' || (sim.phase === 'bed' && sim.support !== 'feet')) return
    frames.push(sim.previousFrame)
    // Use the displayed foot crossing, on the same clock as the studio.
    // The collision grid can be above the quiet sheet on a return.
    if (touch == null && sim.previousFrame.hullY <= 0) touch = frames.length - 1
    // On a very low bounce the sheet can follow the feet to the apex.
    if (sim.count > count && (sim.previousFrame.hullY > 0 || sim.v <= 0)) break
  }
  if (touch == null || sim.count === count) return
  const low = lowest(frames, touch, frames.length - 1)
  if (low < touch || low >= frames.length - 2) return
  const landing = sim.lastLanding
  const lead = Math.min(touch, Math.round(.215 / step))
  let first = touch - lead
  let entry
  if (landing?.ok && landing.jump === count && landing.to === 'feet' &&
      landing.flip >= .5 && Number.isInteger(landing.twist * 2) && lead * step >= .07 && low > touch) {
    const direction = entrySide(landing)
    // A front can unfold almost completely before the studio window.
    // Catch that motion at release, while the legs are still moving.
    const opening = direction === 'blind' ? frames[0] : frames[first]
    if (openingFold(opening.pose, direction)) first = 0
    entry = matchEntry({direction, step, contact: touch - first, frames: frames.slice(first, low + 1)}, tracks[direction], rig)
  }
  if (!entry && low > touch && (!count || landing?.flip < .05) &&
      Math.abs(pitchOf(frames[touch])) < 12 && frames[touch].pose.knee < 3) {
    const reach = blendPose(poses.straight, poses.takeoff, armReach(sim))
    entry = standingEntry(frames.slice(first, low + 1), lead, rig, reach, touch <= 1 ? priorPlant : undefined)
  }
  // As unpowered bounces die out, there may be too little airtime to
  // point and flatten again. Scale both halves of that movement together.
  const coast = entry?.direction === 'straight' && !sim.flipped
  const air = coast ? smoothstep(sim.v, .1, 1.9) : 1
  if (coast && sim.activeShape === 'open' && sim.nextShape === 'open') {
    entry.reach = frames.at(-1).pose
  }
  // Leave the last few degrees for the first airborne frames. The
  // standalone exit ends at toe-off and shows the complete point.
  const exit = reboundFrames(frames.slice(low), 'backward', rig, entry, poses.takeoff.ankle - 2.8)
  const last = exit.at(-1)
  fitRelease(exit, rig)
  const line = bodyLine(rig, last.pose)
  const previousFrame = exit.at(-2)
  const turning = line + pitchOf(last) - bodyLine(rig, previousFrame.pose) - pitchOf(previousFrame)
  const impulse = Math.abs(radToDeg(last.spin * step))
  const lag = impulse > 0 ? clamp(1 - turning / impulse, 0, .8) : 0
  const tilt = entry ? pitchOf(exit[0]) : 0
  const neutral = {...poses.takeoff, hip: flatHip * (1 - air) - tilt, lean: tilt}
  const push = entry && verticalPush(exit, rig, neutral, entry.direction === 'straight', air)
  const upright = push ? push.at(-1).pose : neutral
  // The sheet can still be accelerating when the sock releases.
  // Carry its last relative speed briefly into the free flight.
  const gap = frame => contactLevel(frame.hullY) - frame.airY
  const liftRate = clamp((gap(last) - gap(previousFrame)) / step, -1, 2)
  return {entry, exit, count, time, frames, touch, line, lag, priorPlant, start: time + first * step, bottom: time + low * step,
    lift: time + (frames.length - 1) * step, push, upright, liftRate, air, coast}
}

// The player can release on the rise, even if no frame of the last
// contact was drawn. Supply just the airborne follow-through. It must
// never pull the gymnast back to a spring position we didn't observe.
function airborneExit(game, frame, rig) {
  const lift = game.total - game.t
  const start = {...frame, angle: game.startAngle, visualAngle: game.startAngle, yaw: game.startYaw}
  const exit = reboundFrames([start, start], 'backward', rig)
  return {start: lift, bottom: lift, lift, exit, line: bodyLine(rig, exit.at(-1).pose),
    upright: poses.takeoff, airborne: true}
}

// Sample at the same fractional tick as Free Play. In particular, don't
// switch to the rebound on the controller's later confirmation of it.
function sample(frames, index) {
  const i = clamp(index, 0, frames.length - 1)
  const a = frames[Math.floor(i)], b = frames[Math.ceil(i)]
  const u = i % 1
  return {pose: blendPose(a.pose, b.pose, u), tilt: lerp(pitchOf(a), pitchOf(b), u),
    offset: lerp(a.offset ?? 0, b.offset ?? 0, u)}
}

function incoming(plan, frame, pose, step) {
  const {entry, start} = plan
  if (!entry || frame.time < start) return
  const {frames, contact, levels} = entry
  const i = (frame.time - start) / step
  const next = sample(frames, i)
  const load = i - contact + 1
  if (levels && load >= 0 && load < levels.length - 1) {
    frame.supportLevel = lerp(levels[Math.floor(load)], levels[Math.ceil(load)], load % 1)
  }
  if (i < contact - 1e-7) {
    frame.approachY = frame.airY + entry.correction * smoothstep(i, 0, contact)
    // Both somersault entries already include the live approach.
    return entry.direction === 'straight' ? blendPose(pose, next.pose, smoothstep(i, 0, entry.blend)) : next.pose
  }
  frame.planted = true
  frame.plantX = frames[contact].plantX
  return next.pose
}

function setWeight(run, time) {
  const {plan: {entry, bottom, lift}, armedAt, strength} = run
  if (armedAt == null) return 0
  if (entry && armedAt <= bottom) return strength
  const duration = entry ? lerp(.06, .12, smoothstep(armedAt - lift, -.10, 0)) : .10
  // If a late release leaves only part of a set, ease to that amount
  // at toe-off. Only the local shape can keep blending in flight.
  if (time < lift && armedAt + duration > lift) {
    if (time <= armedAt) return 0
    return strength * smoothstep(lift - armedAt, 0, duration) * smoothstep(time, armedAt, lift)
  }
  return strength * smoothstep(time - armedAt, 0, duration)
}

// A late change of charge or shape can move the predicted final contact
// by several ticks. Start from the phase already shown on the old clock.
function pushProgress(plan, time) {
  const t = (time - plan.bottom) / (plan.lift - plan.bottom)
  if (plan.retime === undefined) return t
  return t + plan.retime * (1 - smoothstep(time, plan.changedAt, plan.lift))
}

// Join the speed at the toe to the solver's airborne rate. Integrate
// the missing fraction of speed, (1-t)^2, over the first 65 ms. Give
// the lost angle back gradually to avoid a second kick after release.
function turnLag(turn, age, lag = 1) {
  if (age <= 0 || age >= .31) return 0
  const t = Math.min(1, age / .065)
  const delay = .065 * t * (1 - t + t * t / 3)
  return lag * radToDeg(turn) * delay / age * (1 - smoothstep(age, .065, .31))
}

function departureHeight(plan, rig, launchWeight, age, settle) {
  const {exit} = plan
  const last = exit.at(-1)
  // Fit the actual mix at toe-off once. Interpolating two heights
  // misses the rounded sole between them on a late commitment.
  if (plan.liftWeight !== launchWeight) {
    const pose = blendPose(plan.upright, last.pose, launchWeight)
    const angle = lerp(exit[0].visualAngle, last.visualAngle, launchWeight)
    const {height} = bodyMeter(rig).sole(pose, -last.yaw, angle)
    plan.liftWeight = launchWeight
    plan.height = height + contactLevel(last.hullY) - last.airY
  }
  const rise = plan.liftRate * age * Math.max(0, 1 - age / .04) ** 2
  return plan.height * settle + rise
}

function followThrough(run, frame, ordinary, rig, weight, open) {
  const {plan} = run
  const {entry, lift, exit} = plan
  const time = frame.time
  const age = time - lift
  const base = entry?.frames.at(-1)
  // Keep the alignment reached at full compression without turning
  // a landing error into a new rotation request.
  const tilt = plan.upright.lean
  // A late impulse may already be turning on the last supported tick.
  // Limit how much of that angle can be spent on the first air draw.
  const last = exit.at(-1)
  // The controller accumulates full turns. Wrapping at 360 degrees
  // would briefly replay the exit during a fast tuck or layout.
  const turn = frame.angle - last.angle
  // Use a single clock through changes of inertia. Keep an uncommitted
  // bounce vertical long enough for a late input to initiate the turn.
  const launchWeight = plan.airborne ? 0 : setWeight(run, lift)
  // Keep the last toe alignment through the initial rise. A late release
  // can otherwise lose a little of its turn just before the impulse.
  const fade = plan.coast ? 1 - smoothstep(age, .04, .2) : 1 - smoothstep(age, .17 * (1 - launchWeight), .54)
  const settle = 1 - (plan.air ?? 1) * smoothstep(age, 0, .18)
  if (!fade && !settle && age >= .31 && !plan.coast) return
  const pose = {...ordinary}
  // The foot can stay supported for several ticks after the solver
  // awards the flip. Ease into the airborne rate as the toes unload.
  // If the release came after the forecast, part of the actual turn
  // is already on screen. Never unwind it on the first airborne draw.
  const airborne = Math.sign(turn) * Math.min(Math.abs(turn), Math.abs(last.spin) * age)
  const carry = (run.onRise ? 0 : launchWeight) * turnLag(airborne, age, plan.lag)
  // Only carry the alignment earned before the feet left the sheet.
  // A late key can change the shape, but can't add another takeoff.
  const alignment = fade * lerp(-tilt, plan.line, launchWeight)
  // Keep the flip in world space even as a twist changes which way
  // the gymnast faces. Only the shape bends with the local skeleton.
  frame.visualAngle += degToRad(Math.sign(Math.cos(exit[0].yaw)) * alignment - carry)
  if (base || launchWeight) {
    frame.approachY = frame.airY + departureHeight(plan, rig, launchWeight, age, settle)
  }
  if (base) {
    // Only a late or neutral release still needs this much ankle travel.
    // Let the foot clear the rising bed before the point gains speed.
    const reach = plan.air * MathUtils.smootherstep(age, 0, .125)
    pose.ankle -= (poses.takeoff.ankle - plan.upright.ankle) * (1 - launchWeight) * (1 - reach)
    pose.hip += flatHip * (1 - plan.air) * (1 - launchWeight)
  }
  // Hand the body back to the existing shape clip as it folds. Do
  // not carry the takeoff arch into a finished tuck.
  const release = Math.max(lift, run.armedAt ?? lift)
  const amount = weight * open * (1 - smoothstep(time - release, 0, .16))
  if (!amount) return pose
  const rest = entry?.reach ?? poses.takeoff
  for (const key in poses.takeoff) pose[key] += amount * (last.pose[key] - rest[key])
  // Only the arch already present at toe-off can carry into flight.
  // A late input still finishes the point around the same body line.
  const arch = launchWeight * open * (1 - smoothstep(age, 0, .16))
  let line = amount * plan.line
  if (amount > arch) {
    const flat = {...last.pose, lumbar: 0, middle: 0, chest: 0, neck: 0}
    for (const key of ['lumbar', 'middle', 'chest', 'neck']) {
      pose[key] -= (amount - arch) * (last.pose[key] - flat[key])
    }
    plan.flatLine ??= bodyLine(rig, flat)
    line += (amount - arch) * (plan.flatLine - plan.line)
  }
  // Ease the ankle to rest as the toes clear the bed.
  const remaining = poses.takeoff.ankle - last.pose.ankle
  pose.ankle += amount * remaining * (1 - Math.max(0, 1 - age / .014) ** 3)
  pose.hip -= line
  pose.lean += line
  frame.forefootPoint = amount * smoothstep(pose.ankle, 18, poses.takeoff.ankle)
  return pose
}

function outgoing(run, frame, ordinary, rig) {
  const {plan} = run
  const {entry, lift, exit} = plan
  const time = frame.time
  const age = time - lift
  const base = entry?.frames.at(-1)
  // A late release can start a turn only from its actual commit time.
  // On a plain bounce, let the live push carry the arms up into the draft.
  const weight = setWeight(run, time)
  // A held shape starts on the controller's first airborne tick, which
  // can precede the last visible toe contact. Use one blend on both sides.
  const open = run.foldAt == null ? 1 : 1 - smoothstep(time - run.foldAt, 0, blendTime)
  if (!weight && !base) return
  if (age > 1e-7) return followThrough(run, frame, ordinary, rig, weight, open)
  // Forward exits return to the usual overhead
  // takeoff without replaying the old arm downswing after compression.
  const progress = pushProgress(plan, time)
  const index = progress * (exit.length - 1)
  const target = sample(exit, index)
  const normal = base ? sample(plan.push, index).pose : ordinary
  frame.planted = age < -1e-7 && !(frame.phase === 'air' && frame.clearance > .0001)
  // Unload the stance constraint on the spring, never in free flight.
  // The ballistic centre at release is exactly the controller's x.
  frame.stanceX = frame.planted ? frame.x + target.offset * (base ? 1 : weight) : frame.x
  const pose = {...blendPose(normal, target.pose, weight)}
  if (entry) {
    // Retime the pose in world space. The actual turn can be several
    // ticks ahead of the key when the player changes the projected lift.
    const retimed = weight * (target.tilt - pitchOf(frame))
    pose.hip += retimed
    pose.lean -= retimed
  } else {
    // Off a plain bounce the arms are still coming up and the heels
    // can already be raised. Don't repeat either movement on commit.
    const join = weight * smoothstep(progress, .72, 1)
    for (const key of ['shoulder', 'elbow', 'spread', 'wrist']) {
      pose[key] = lerp(ordinary[key], target.pose[key], join)
    }
    pose.ankle = Math.max(ordinary.ankle, pose.ankle)
  }
  if (open < 1) {
    // A held shape can start folding before the last supported tick.
    // Fade the set around its current axis, preserving the rotation
    // already reached instead of blending back to the vertical.
    const set = base ? pose : blendPose(poses.takeoff, target.pose, weight)
    const line = bodyLine(rig, set)
    const ankle = set.ankle
    for (const key in poses.takeoff) pose[key] = ordinary[key] + open * (set[key] - poses.takeoff[key])
    pose.hip += (1 - open) * line
    pose.lean -= (1 - open) * line
    pose.ankle = ankle
  }
  frame.forefootPoint = weight * open * smoothstep(pose.ankle, 18, poses.takeoff.ankle)
  return pose
}

// A short straight bounce can be flattening for its next contact
// before the previous release has finished pointing the foot.
function followCoast(run, frame, ordinary, pose, rig, step) {
  const {start, entry} = run.plan
  const end = start + entry.contact * step
  const u = smoothstep(frame.time, start, end)
  if (u >= 1) return pose
  const air = {...frame}
  const from = outgoing(run.coast, air, ordinary, rig)
  if (!from) return pose
  const touch = entry.frames[entry.contact].pose
  const next = {...pose}
  for (const key of ['hip', 'lean', 'ankle']) next[key] = lerp(from[key], touch[key], u)
  // On a low return the controller can switch to its support pose while
  // the feet are still clear. Finish the short arm swing on the cloth.
  if (entry.frames[entry.contact].phase === 'bed') {
    for (const key of ['shoulder', 'spread', 'elbow']) next[key] = lerp(entry.frames[0].pose[key], touch[key], u)
  }
  frame.visualAngle = lerp(air.visualAngle, frame.visualAngle, u)
  frame.approachY = lerp(air.approachY ?? frame.airY, frame.airY + entry.correction, u)
  return next
}

function carryLaunch(run, game, frame, input) {
  const {plan} = run
  // Ramp the portion of the impulse that isn't carried by the toe
  // roll. A late release can start turning before there's any
  // weight on the draft pose, even on the first bounce.
  const start = run.onRise ? input.time : game.total - game.t
  const angle = run.onRise ? input.angle : game.startAngle
  const portion = run.onRise ? 1 : 1 - setWeight(run, Math.min(frame.time, plan.lift))
  // The controller can be on the rise while the sock is still
  // loaded. Carry the rotation earned in that interval into flight
  // without dragging the foot across the sheet.
  const age = frame.time - Math.max(start, plan.lift)
  const turn = frame.angle - angle
  const held = start < plan.lift ? plan.exit.at(-1).angle - angle : 0
  const withheld = age <= 0 ? turn : held * (1 - smoothstep(age, .065, .31)) +
    degToRad(turnLag(turn - held, age))
  frame.visualAngle -= portion * withheld
}

// A new shape or twist cancels this approach. Start the fade at the
// last predicted pose on the input clock, even if it wasn't drawn.
function interrupt(run, time, frame, ordinary, step) {
  const plan = run?.plan
  if (!plan || time < plan.start) return
  const u = smoothstep(frame.time - time, 0, .09)
  if (u === 1) return
  if (run.interruption?.time !== time) {
    const key = plan.frames[Math.round((time - plan.time) / step)]
    if (!key) return
    const at = {...key, time}
    const pose = incoming(plan, at, at.pose, step)
    if (!pose) return
    run.interruption = at.planted && run.support ? {...run.support, time} :
      {time, pose, dy: (at.approachY ?? at.airY) - at.airY}
  }
  const last = run.interruption
  frame.approachY = frame.airY + last.dy * (1 - u)
  if (last.dx && !frame.clearance) frame.stanceX = frame.x + last.dx * (1 - u)
  frame.pose = blendPose(last.pose, ordinary, u)
  return {pose: frame.pose, place: placeContact}
}

function display(run, frame, pose) {
  frame.pose = pose
  if ((!frame.planted && frame.time < run.plan.bottom) || frame.time > run.plan.lift + 1e-7) {
    return {pose, place: placeContact}
  }
  // The dressed foot is fitted to the sampled, moving sheet by the
  // renderer. Save only its displacement, never the mesh or the frame.
  return {pose, place(state, ...args) {
    const x = state.x
    const result = placeContact(state, ...args)
    run.support = {time: state.time, pose, dx: state.x - x, dy: result.height - state.airY}
    return result
  }}
}

export function contactMotion(athlete) {
  const rig = castRig(athlete)
  const tracks = entryTracks(rig)
  const runs = new WeakMap()

  function refresh(run, source) {
    const old = run.plan
    const time = source.total
    if (old && time >= old.lift - 1e-7) return
    const next = project(source, rig, tracks, old)
    run.armed = source.armed
    if (!old) {
      run.plan = next
      return
    }
    // A jump during a coasting rebound can send the bed back down.
    // Carry the displayed stance into the second compression.
    if (next && time > old.bottom && time <= next.bottom) {
      // A dropped draw cannot change how far the arms had already
      // swung. Sample the old push at the actual instant of the input.
      const i = Math.round((time - old.time) / source.stepSize)
      const key = old.frames[i]
      if (old.push && key) {
        const prior = {...key, time}
        const pose = outgoing(run, prior, key.pose, rig)
        run.returning = {time, pose, dx: prior.stanceX - prior.x}
      } else run.returning = run.support
    }
    if (next && Math.max(old.bottom, next.bottom) < time && time < Math.min(next.lift, old.lift)) {
      next.changedAt = time
      next.retime = pushProgress(old, time) - pushProgress(next, time)
    }
    run.plan = next
  }

  function begin(source, before) {
    const coast = before?.plan?.coast && before.count + 1 === source.count && !source.flipped &&
      source.total < before.plan.lift + .54
    // When the sheet never leaves the foot, keep the same ankle anchor.
    const priorPlant = coast && !before.plan.air ? before.plan.push.at(-1).plantX : undefined
    const plan = project(source, rig, tracks, undefined, priorPlant)
    const run = {count: source.count, plan, armed: source.armed, cursor: 1, last: source}
    if (coast && plan?.entry?.direction === 'straight') {
      run.coast = {count: before.count, plan: before.plan}
    }
    return run
  }

  return (game, frame, ordinary, enabled = true) => {
    if (game.phase === 'ready' || game.fall || game.outBounce) {
      runs.delete(game)
      return
    }
    const inputs = game.contactInputs
    let run = runs.get(game)
    if (inputs) {
      // A delayed key release can replace a suffix of the input clock.
      // Resume only if the last checkpoint is still on that clock.
      if (!run?.cursor || inputs[run.cursor - 1] !== run.last) {
        run = begin(inputs[0], run)
        runs.set(game, run)
      }
      while (run.cursor < inputs.length) {
        run.last = inputs[run.cursor++]
        refresh(run, run.last)
      }
    }
    if (game.contactStop != null) {
      return enabled && interrupt(run, game.contactStop, frame, ordinary, game.stepSize)
    }
    if (run?.coast && frame.time < run.plan?.start) run = run.coast
    const bed = game.phase === 'bed' && game.support === 'feet'
    const input = (game.flipped || game.queuedFlip) && game.flipInput
    const facing = Math.cos(game.startYaw)
    const backward = input && Math.abs(facing) > .999 && input.request * facing > 0
    if (backward && game.phase === 'air' && game.v > 0 && game.t < .24 && game.liftoffSupport === 'feet' &&
        (!run?.plan || run.count !== game.count - 1)) {
      run = {count: game.count - 1, cursor: inputs?.length, last: inputs?.at(-1), plan: airborneExit(game, frame, rig)}
      runs.set(game, run)
    }
    const plan = run?.plan
    if (!plan || game.count > run.count + 1 || frame.time < plan.start) return
    // Use the facing and release of this push, even after a half twist
    // or a late input replay. Never borrow the incoming flip.
    const launched = game.count === run.count + 1 && game.flipped
    const twist = launched && backward && liveTwist(run, game)
    if (!twist && frame.time >= plan.lift + .54) return
    const committed = bed ? game.queuedFlip : launched
    // A release between the last bed draw and the first air draw leaves
    // a neutral forecast. Keep its stance and add only an airborne set.
    const earliest = launched && !run.armed ? plan.lift : plan.bottom
    run.armedAt = committed && backward ? Math.max(earliest, input.time) : undefined
    run.strength = backward ? smoothstep(Math.abs(input.request), 0, .4) : 0
    run.onRise = committed && input.airborne
    if (launched && !twist && game.action !== 'takeoff' && run.foldAt == null) {
      run.foldAt = game.total - (game.activeShape === 'open' ? game.blendElapsed : game.t)
    }
    if (!enabled) return
    if (game.phase === 'bed' && game.support !== 'feet') return
    let pose = frame.time <= plan.bottom
      ? incoming(plan, frame, ordinary, game.stepSize)
      : outgoing(run, frame, twist ? poses.takeoff : ordinary, rig)
    if (run.coast && plan.entry?.direction === 'straight' && !frame.planted) {
      pose = followCoast(run, frame, ordinary, pose, rig, game.stepSize)
    }
    if (run.returning && pose) {
      const last = run.returning
      const u = smoothstep(frame.time - last.time, 0, .08)
      if (u < 1) {
        pose = blendPose(last.pose, pose, u)
        frame.plantX = undefined
        frame.stanceX = frame.x + last.dx * (1 - u)
      }
    }
    if (launched && (pose || backward)) carryLaunch(run, game, frame, input)
    if (twist && frame.time > plan.lift) pose = twist(frame, pose ?? poses.takeoff, ordinary)
    if (!pose) return
    return display(run, frame, pose)
  }
}

export function installPreview(look, athlete, invalidate) {
  const preview = contactMotion(athlete)
  const modes = document.querySelectorAll('#contactMode button')
  let active = true
  look.previewContact = (game, frame, pose) => preview(game, frame, pose, active)
  for (const mode of modes) mode.onclick = () => {
    active = mode === modes[1]
    for (const button of modes) button.setAttribute('aria-pressed', String(mode === button))
    invalidate()
  }
}
