import {MathUtils} from 'three'
import {bodyMeter, poses} from '../../web/flight.js'
import {Fall} from '../../web/fall.js'
import {blendTime} from '../../web/release-flight.js'
import {feetApproachLimit, landingSurface, trampolineSettings} from '../../web/spring-flight.js'
import {castRig} from '../../web/visuals/rig.js'
import {reach} from '../../web/film/reach.js'
import {frontView} from '../../web/visuals/front.js'
import {armReach, contactLevel, contactSheet, patchRadiusSquared, pikeSupport} from '../../web/visuals/contact.js'
import {seatPosture, seatView} from '../../web/visuals/seat.js'
import {blendPose, entryFade, exitAmount, previewFlight, setOpening, springFrame} from '../../web/visuals/spring-frame.js'
import {TRAMPOLINE} from '../trampoline/dimensions.js'
import {figure, measurementBed} from './figure.js'
import {ankleTravel, exitPose, flatHip, flatPitch, pitchOf, placeContact, reboundFrames} from './contact-pose.js'
import {bodyLine, entryStart, entryTracks, fitRelease, matchEntry, openingFold, standingEntry} from './live-entry.js'
import {entryControls, trialInput} from './entry-settings.js'
import {liveTwist} from './live-twist.js'
import {liveFolds} from './live-fold.js'
import {duration, shapePose} from './takeoff-pose.js'
import {entrySide, lowest} from './motion.js'

const {clamp, degToRad, lerp, radToDeg, smoothstep} = MathUtils
const followTime = .54
const sheetRelease = .055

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

// Four successive feet-to-feet jumps. Use the same shape holds and
// releases as the pads, including a layout requested on the rise.
const shapes = {...contactRun, label: 'Pike', seconds: 9.25,
  labelAt: jump => ['Pike', 'Tuck', 'Straight', 'Twist'][Math.min(3, jump - 1)],
  input(game) {
    const tick = Math.round(game.total / game.stepSize)
    if (!tick) game.press('Space')
    if ([14, 385, 800, 1244].includes(tick)) game.press('ArrowLeft')
    if ([109, 478, 895, 1334].includes(tick)) game.release('ArrowLeft')
    if (tick === 109) game.press('KeyD')
    if (tick === 344) game.release('KeyD')
    if (tick === 478) game.press('KeyS')
    if (tick === 664) game.release('KeyS')
    if (tick === 936 || tick === 1356) game.press('KeyF')
    if (tick === 1163 || tick === 1500) game.release('KeyF')
    if (tick === 1335 || tick === 1350) game.press('ArrowUp')
    if (tick === 1340 || tick === 1355) game.release('ArrowUp')
  }
}

// Build height on two ordinary bounces, hold the back set for 155 ms,
// then tap into a half, tuck and tap again on opening. No preset spin.
const triff = {...contactRun, label: 'Build height', seconds: 7.15,
  labelAt: jump => jump < 3 ? 'Build height' : 'Triff half in half out',
  input(game) {
    const tick = Math.round(game.total / game.stepSize)
    if (!tick) game.press('Space')
    if (tick === 810) game.press('ArrowLeft')
    if (tick === 900) {
      game.release('ArrowLeft')
      game.press('Shift')
    }
    if (tick === 968) {
      game.release('Shift')
      game.press('KeyS')
    }
    if (tick === 1204) game.release('KeyS')
    if (tick === 953 || tick === 1204) game.press('ArrowUp')
    if (tick === 960 || tick === 1211) game.release('ArrowUp')
  }
}

// Hold Set through a single front and its rebound.
const forwardSet = {...contactRun, label: 'Forward set', seconds: 2.8,
  input(game) {
    const tick = Math.round(game.total / game.stepSize)
    if (!tick) game.press('Space')
    if (tick === 40) game.press('ArrowRight')
    if (tick === 110) {
      game.release('ArrowRight')
      game.press('Shift')
    }
  }
}

export const examples = {
  contact: contactRun,
  set: forwardSet,
  exit: forwardSet, // Older bookmarks
  shapes,
  triff,
  twist: twists,
  under: backPair('Under-rotated back', 78, 75),
  over: backPair('Over-rotated back', 87, 66)
}

export function entryExample(sample) {
  return {...contactRun, seconds: sample === 'layout' ? 4.85 : 2.75,
    label: sample === 'layout' ? 'Late layout release' : 'Visible entry', input: game => trialInput(game, sample)}
}

// Open the forward set from visible toe-off, keeping the arms in their
// exit position. The landing matcher starts from the finished hold.
const forwardOpening = .16
const forwardBend = ['hip', 'lean', 'lumbar', 'middle', 'chest', 'neck']
function normalizedExit(rig, direction, age = forwardOpening, set = 1) {
  const pose = exitPose(direction)
  if (direction === 'forward') {
    pose.lean = -pose.hip
    const bend = set * (1 - smoothstep(age, 0, forwardOpening))
    for (const key of forwardBend) pose[key] *= bend
  }
  // The spring supplies the flip. Recenter each sample on the same
  // ankle-to-shoulder line so straightening adds no extra rotation.
  const line = bodyLine(rig, pose)
  return {...pose, hip: pose.hip - line, lean: pose.lean + line}
}

// Keep a little heel speed at toe-off even with no flip queued.
const verticalRoll = t => smoothstep(t, .35, 1.045) / smoothstep(1, .35, 1.045)

// Until a flip is committed, push vertically over the same toe pad.
// A foot already behind the hips can extend farther than one out in
// front. Finish the point in the air once the foot is free to travel.
function footRoll(first, last, rig, air, frontAt) {
  const advance = Math.sign(Math.cos(first.yaw)) * (last.x - first.plantX)
  let lo = 19, hi = poses.takeoff.ankle + flatPitch
  for (let i = 0; i < 10; i++) {
    const angle = (lo + hi) / 2
    if (ankleTravel(rig.joints.toe.position, angle) < advance) lo = angle
    else hi = angle
  }
  if (frontAt == null) return {angle: hi * air, roll: verticalRoll}
  // A long front has no fold to counter a full roll onto the toes.
  // Keep the heel lift already earned, then ease out the remaining
  // travel. This matches the incoming speed even on a late release.
  const start = hi * verticalRoll(frontAt)
  const limit = 5
  const heel = t => {
    const angle = hi * verticalRoll(t)
    return angle <= start ? angle : start + limit * (1 - Math.exp((start - angle) / limit))
  }
  const angle = heel(1)
  return {angle, roll: t => heel(t) / angle}
}

function verticalPush(exit, rig, upright, reach, {angle, roll}, point) {
  const first = exit[0]
  const frames = exit.map((frame, i) => {
    if (!i) return first
    const t = i / (exit.length - 1)
    const pose = {...blendPose(first.pose, upright, reach ? smoothstep(t, 0, .68) : verticalRoll(t))}
    if (reach) {
      const swing = smoothstep(t, 0, .8)
      for (const key of ['shoulder', 'spread', 'elbow']) pose[key] = lerp(first.pose[key], reach[key], swing)
    }
    // Use the same leg drive in both paths, including on a late input.
    pose.hip += .49 * (frame.pose.knee - pose.knee)
    pose.knee = frame.pose.knee
    pose.ankle = pose.hip + upright.lean - pose.knee - flatPitch + angle * roll(t)
    return {...frame, visualAngle: first.visualAngle, pose}
  })
  fitRelease(frames, rig, roll, point)
  return frames
}

// Use a private spring checkpoint to find first touch, maximum depth and
// unloading. Never feed a draft pose or a predicted input to the controller.
function project(game, rig, tracks, previous, priorPlant = previous?.priorPlant) {
  if (Math.abs(Math.cos(game.yaw)) < .999) return
  const sim = previewFlight(game)
  // Forecast every visible feet approach, including misses outside the
  // entire slider range. Only the real spring judges the landing. Stop
  // at the boundary where a front or back drop needs its own surface.
  if (game.settings.entryTime) sim.settings = {...game.settings, entryLimit: feetApproachLimit}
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
    // On a low flip the collision body can stay below the resting sheet
    // until the apex. End the toe roll when the held foot radius starts
    // to give way to the airborne shape (see geometry in spring-frame).
    const released = sim.flipped && sim.previousFrame.phase === 'air' && sim.previousFrame.t >= .04
    if (sim.count > count && (sim.previousFrame.hullY > 0 || sim.v <= 0 || released)) break
  }
  if (touch == null || sim.count === count) return
  const low = lowest(frames, touch, frames.length - 1)
  if (low < touch || low >= frames.length - 2) return
  const landing = sim.lastLanding
  const lead = Math.min(touch, Math.round(.215 / step))
  let first = touch - lead
  // Once the bed has taken the load, changing the next flip must not
  // refit the previous landing with the new direction or exit posture.
  const bottom = time + low * step
  const started = previous?.entry && game.total > previous.start + 1e-7
  const incomingSet = started ? previous.incomingSet : game.exitInput
  let entry = prefix >= touch && previous?.touch === touch && previous.bottom === bottom ? previous.entry : undefined
  if (entry) first = touch - entry.contact
  else if (landing?.ok && landing.jump === count && landing.to === 'feet' &&
      landing.flip >= .5 && Number.isInteger(landing.twist * 2) && lead > 0 && low > touch) {
    const direction = entrySide(landing)
    const {entryTime, entryStart: angle} = game.settings
    if (started) {
      // A revised landing can move by a few ticks. Keep the first
      // key and Set that were already on screen when the player acted.
      first = previous.touch - previous.entry.contact
    } else if (entryTime) {
      first = entryStart(frames, touch, step, entryTime, angle)
    } else {
      // Older recordings used a fixed window extended by an opening fold.
      const opening = direction === 'blind' ? frames[0] : frames[first]
      if (openingFold(opening.pose, direction)) first = 0
    }
    if (first < touch && (entryTime || lead * step >= .07)) {
      const approach = frames.slice(first, low + 1)
      // Match the visible posture, including an interrupted seat reach
      // or an exit hold that is still unwinding when the entry begins.
      const back = game.flipInput?.request * Math.cos(game.startYaw) > 0
      const held = game.flipInput && exitAmount(incomingSet, time + first * step)
        ? normalizedExit(rig, back ? 'backward' : 'forward') : null
      for (let j = 0; j < touch - first; j++) {
        const frame = approach[j]
        let pose = frame.pose
        if (frame.seatWeight) pose = seatPosture(pose, frame.seatWeight)
        if (held) pose = blendPose(pose, held, holdWeight(frame, exitAmount(incomingSet, time + (first + j) * step)))
        if (pose !== frame.pose) approach[j] = {...frame, pose}
      }
      entry = matchEntry({direction, step, contact: touch - first, frames: approach}, tracks[direction], rig)
      if (started && entry && game.total <= previous.bottom + 1e-7) {
        // Follow the old motion through the input edge, then join the
        // new keys by the next support change. This also covers a Jump
        // that deepens compression just before the original low point.
        const old = previous.entry
        const at = prefix - first - (game.contactStop != null ? 1 : 0)
        const plant = Math.min(old.contact, entry.contact)
        const end = Math.min(at + Math.round(entryFade / step), at < plant ? plant : entry.frames.length - 1)
        for (let i = at; i < end; i++) {
          const prior = old.frames[Math.min(i, old.frames.length - 1)]
          const frame = entry.frames[i]
          frame.pose = blendPose(prior.pose, frame.pose, smoothstep(i, at, end))
        }
      }
    }
  }
  // Don't flatten an airborne foot in one tick if a last-moment grip
  // ended on the bed. A coast can already have an established anchor.
  if (!entry && low > touch && (lead > 1 || priorPlant != null || !count) && (!count || landing?.flip < .05) &&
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
  const forward = sim.flipped && sim.flipInput?.request * Math.cos(sim.startYaw) < 0 && !sim.flipInput.airborne
  const lift = time + (frames.length - 1) * step
  // Fit both sides of a late front to the same toe pad. Crossfading
  // separate rolls can drop the heel again halfway through the push.
  const foot = entry && footRoll(entry.frames.at(-1), frames.at(-1), rig, air,
    forward ? (sim.flipInput.time - bottom) / (lift - bottom) : undefined)
  const frontFoot = forward && foot
  const exit = reboundFrames(frames.slice(low), forward ? 'forward' : 'backward', rig, entry,
    {extension: poses.takeoff.ankle - 2.8, longFront: forward, frontFoot})
  const last = exit.at(-1)
  if (frontFoot) fitRelease(exit, rig, frontFoot.roll, 0)
  else fitRelease(exit, rig, forward ? t => smoothstep(t, .36, 1) : undefined)
  const line = bodyLine(rig, last.pose)
  const previousFrame = exit.at(-2)
  const turning = line + pitchOf(last) - bodyLine(rig, previousFrame.pose) - pitchOf(previousFrame)
  const impulse = Math.abs(radToDeg(last.spin * step))
  const lag = impulse > 0 ? clamp(1 - (forward ? -turning : turning) / impulse, 0, .8) : 0
  const tilt = entry ? pitchOf(exit[0]) : 0
  const neutral = {...poses.takeoff, hip: flatHip * (1 - air) - tilt, lean: tilt}
  const push = entry && verticalPush(exit, rig, neutral, entry.reach, foot, forward ? 0 : air)
  const upright = push ? push.at(-1).pose : neutral
  const lowApex = sim.flipped && last.hullY <= 0 ? lift + Math.max(step, last.v / game.gravity) : undefined
  return {entry, exit, forward, count, time, frames, touch, line, lag, priorPlant, incomingSet, tilt: sim.contactTilt,
    start: time + first * step, bottom, lift, lowApex, push, upright, air, coast}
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
  if (!entry || frame.time < start - 1e-7) return
  const {frames, contact, levels} = entry
  const i = (frame.time - start) / step
  const next = sample(frames, i)
  const load = i - contact + 1
  if (levels && load >= 0 && load < levels.length - 1) {
    frame.supportLevel = lerp(levels[Math.floor(load)], levels[Math.ceil(load)], load % 1)
    // A late opening can put the heels well ahead of the centre of
    // mass. Load the sheet at the socks, then spread it into the bed.
    if (entry.carry) {
      frame.supportX = lerp(frames[contact].plantX, frame.x, smoothstep(load, levels.length / 2, levels.length - 1))
    }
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

// Replay the same jumps as the playable page. Cache the raw
// spring stroke, then re-fit only the last part of the turn as the user
// drags. Outside the landing window stop at the first touch, without
// borrowing a successful compression from a different jump.
export function entryTrials(practice, athlete) {
  const rig = castRig(athlete)
  const tracks = entryTracks(rig)
  const trials = new Map()
  function capture(sample) {
    const game = practice()
    Object.assign(game.settings, {controlledTravel: true, entryTime: entryControls.time.max,
      entryStart: entryControls.start.max, entryLimit: entryControls.limit.max})
    const count = sample === 'layout' ? 2 : 1
    const held = []
    while (game.contactInputs?.[0].count !== count) {
      trialInput(game, sample)
      game.step()
      if (game.count === count && game.v < 0 && sample === 'layout') held.push(game.previousFrame)
      if (game.total > 5 || game.fall) throw Error('Could not record visible entry')
    }
    const plan = project(game, rig, tracks)
    const step = game.stepSize
    const end = Math.round((plan.bottom - plan.time) / step)
    const prefix = held.slice(-Math.round(.35 / step))
    return {step, speed: game.timeScale, frames: [...prefix, ...plan.frames.slice(0, end + 1)],
      contact: prefix.length + plan.touch, release: prefix.length, tilt: plan.tilt}
  }
  return ({sample, time, start, limit}) => {
    if (!trials.has(sample)) trials.set(sample, capture(sample))
    const raw = trials.get(sample)
    const {step, frames, contact, tilt, release} = raw
    const accepted = landingSurface(tilt, 0, 'open', 'open', 0, limit).to === 'feet'
    const first = Math.max(release, entryStart(frames, contact, step, time, start))
    const entry = first < contact && matchEntry({
      direction: 'visible', step, contact: contact - first, frames: frames.slice(first)
    }, tracks.visible, rig)
    const plan = {entry, start: first * step}
    const shown = frames.slice(0, accepted && entry ? frames.length : contact + 1).map((source, i) => {
      if (!entry || i < first) return source
      const frame = {...source, time: i * step}
      frame.pose = incoming(plan, frame, source.pose, step) ?? source.pose
      return frame
    })
    return {...raw, id: 'entry', direction: 'visible', lift: null, frames: shown,
      trial: {sample, time, start, limit, first, accepted, matched: !!entry, startKey: entry?.startKey}}
  }
}

function setWeight(run, time) {
  const {plan: {entry, bottom, lift, forward}, armedAt, strength} = run
  if (armedAt == null) return 0
  if (entry && armedAt <= bottom) return strength
  // A late release used to crossfade into an arch already in progress,
  // multiplying two rises and cramming the bend into a handful of ticks.
  // Re-time the bend once, from commitment to toe-off. A short push
  // earns only part of the arch. Only the foot can finish in the air.
  if (entry && !forward && armedAt < lift) {
    const peak = strength * smoothstep(lift - armedAt, 0, .145)
    if (time <= armedAt) return 0
    if (time < lift) return peak * smoothstep(time, armedAt, lift) / smoothstep(time, bottom, lift)
    return lerp(peak, strength, smoothstep(time - lift, 0, .12))
  }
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
  const fade = plan.coast ? 1 - smoothstep(age, .04, .2) : 1 - smoothstep(age, .17 * (1 - launchWeight), followTime)
  if (!fade && age >= .31 && !plan.coast) return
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
  const unload = plan.forward ? .30 : .16
  const set = (plan.forward ? launchWeight : weight) * open
  const amount = set * (1 - smoothstep(time - release, 0, unload))
  if (!amount) return pose
  const rest = entry?.reach ?? poses.takeoff
  // Keep the underlying bend on the 160 ms Set clock after release.
  // Otherwise the 300 ms front can fold the hips again as A fades out.
  // The arms and toe roll still follow their original timing.
  const bend = plan.forward && run.exitWeight
    ? set * (1 - smoothstep(time - release, 0, lerp(unload, forwardOpening, run.exitWeight))) : amount
  for (const key in poses.takeoff) {
    const carry = bend !== amount && forwardBend.includes(key) ? bend : amount
    pose[key] += carry * (last.pose[key] - rest[key])
  }
  // Only the arch already present at toe-off can carry into flight.
  // A late input still finishes the point around the same body line.
  const arch = launchWeight * open * (1 - smoothstep(age, 0, unload))
  let line = bend * plan.line
  if (amount > arch) {
    const flat = {...last.pose, lumbar: 0, middle: 0, chest: 0, neck: 0}
    for (const key of ['lumbar', 'middle', 'chest', 'neck']) {
      pose[key] -= (amount - arch) * (last.pose[key] - flat[key])
    }
    plan.flatLine ??= bodyLine(rig, flat)
    line += (amount - arch) * (plan.flatLine - plan.line)
  }
  // A forward takeoff still has most of its point to make. Start it
  // at toe-off and finish in the air alongside the opening Set.
  const remaining = poses.takeoff.ankle - last.pose.ankle
  const point = plan.forward && base ? smoothstep(age, 0, .10) : 1 - Math.max(0, 1 - age / .014) ** 3
  pose.ankle += amount * remaining * point
  pose.hip -= line
  pose.lean += line
  frame.forefootPoint = amount * smoothstep(pose.ankle, 18, poses.takeoff.ankle)
  return pose
}

function onSheet(frame, age) {
  // The sheet can separate before the last planned toe key. A stored
  // spring key has no mesh clearance until it is drawn.
  return age < -1e-7 && !(frame.clearance > .0001)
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
  const progress = pushProgress(plan, time)
  const index = progress * (exit.length - 1)
  const target = sample(exit, index)
  const normal = base ? sample(plan.push, index).pose : ordinary
  frame.planted = onSheet(frame, age)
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
  // A queued twist can start while the socks still look planted.
  // Its arm sweep is already running on the airborne clock.
  if (!weight && frame.phase === 'air' && frame.turns?.length) {
    for (const key of ['shoulder', 'elbow', 'spread', 'wrist']) pose[key] = ordinary[key]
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

// Recover the supported centre on the input clock, including the ankle
// anchor and sheet depression. The last draw can be several ticks old.
function plantedPosition(meter, frame, pose) {
  const level = Math.min(0, frame.supportLevel ?? contactLevel(frame.hullY))
  return meter.sole(pose, -frame.yaw, frame.visualAngle, (body, center, sole) => {
    const x = frame.plantX - (body.joints.ankle.matrixWorld.elements[12] - center.x)
    return {x, y: sole.height + level, level}
  })
}

// A new shape or twist cancels this approach. Start the fade at the
// last predicted pose on the input clock, even if it wasn't drawn.
function interrupt(run, time, step, meter) {
  const plan = run?.plan
  if (!plan || time < plan.start || run.interruption?.time === time) return
  const key = plan.frames[Math.round((time - plan.time) / step)]
  if (!key) return
  const at = {...key, time}
  const pose = incoming(plan, at, at.pose, step)
  if (!pose) return
  const from = fadeEntry(run.interruption, at, pose, meter)
  const {x, y} = at.plantX != null ? plantedPosition(meter, at, from) :
    {x: at.stanceX ?? at.x, y: at.approachY ?? at.airY}
  run.interruption = {time, pose: from, dx: x - at.x, dy: y - at.airY}
}

// Finish easing away from the old key even when the player has
// released again. The new target can be another entry or free flight.
function fadeEntry(last, frame, pose, meter) {
  if (!last || frame.time >= last.time + entryFade) return pose
  const u = smoothstep(frame.time - last.time, 0, entryFade)
  // The anchor belongs to the new pose. Applying it to partly blended
  // legs moves the entire body sideways. Blend both centres instead.
  if (frame.plantX != null) {
    const {x, y} = plantedPosition(meter, frame, pose)
    frame.plantX = undefined
    frame.stanceX = x
    frame.approachY = y
  } else if (frame.approachY == null && !frame.planted) {
    frame.freeWeight = u
  }
  frame.approachY = lerp(frame.airY + last.dy, frame.approachY ?? frame.airY, u)
  frame.stanceX = lerp(frame.x + last.dx, frame.stanceX ?? frame.x, u)
  const blended = blendPose(last.pose, pose, u)
  if (frame.freeWeight != null) {
    // Replace the ordinary pose's support with the visible legs' reach.
    if (frame.pikeWeight) frame.supportLevel = frame.pikeWeight = undefined
    pikeSupport(frame, meter, blended)
  }
  return blended
}

// Free Play adds the first shape's spin in a single tick. Build part of
// that speed as the arms leave the set, then the rest by the grip. The
// area under these two ramps equals the game's extra turn, so the angles
// and speeds agree again without correcting a player's landing.
function gatherTurn(t, impulse, length) {
  if (t <= 0 || t >= length || impulse <= 0) return 0
  const reach = Math.min(.050, impulse)
  const speed = 1 - (2 * impulse - reach) / length
  const gain = t < reach ? speed * t * t / (2 * reach)
    : speed * (t - reach / 2) + (1 - speed) * (t - reach) ** 2 / (2 * (length - reach))
  return gain - Math.max(0, t - impulse)
}

// Keep the set and foot roll of this particular jump. The Studio clock
// starts at the later of toe-off and the accepted press. A second key
// hands control back to the live transition from the visible partial fold.
function liveShape(game, lift, frame, set, ordinary) {
  const {name, time, stop, boost} = game.shapeInput
  const start = Math.max(lift, time)
  const age = Math.max(0, frame.time - start)
  const elapsed = stop == null ? 0 : clamp(frame.time - stop, 0, age)
  const remaining = duration[name] - (age - elapsed)
  if (remaining <= 1e-7) return ordinary
  // A quick switch can leave the hands overhead while the controller
  // is already in a grip. Allow the remaining travel, slowing the
  // first reach to a stop without ever running its clock backwards.
  const travel = Math.max(blendTime, remaining * .8)
  if (elapsed >= travel) return ordinary
  const join = smoothstep(elapsed, 0, travel)
  const impulse = time + blendTime - game.stepSize - start
  // In layout the legs stay long. Let the arms start down before
  // increasing the rate, and finish the change at shoulder height.
  const turn = name === 'straight' ? gatherTurn(age - .045, impulse - .045, .135)
    : gatherTurn(age, impulse, duration[name])
  frame.visualAngle += boost * turn * (1 - join)
  const t = age - elapsed ** 2 / (2 * travel)
  const forward = game.flipInput.request * Math.cos(game.startYaw) < 0
  const pose = shapePose(name, set, poses[name], t, t, forward)
  return blendPose({...pose, ankle: set.ankle}, ordinary, join)
}

function holdWeight(frame, amount) {
  return amount * (1 - Math.max(frame.frontWeight, frame.backWeight, frame.seatWeight))
}

// On a shallow flip the next approach can start before the usual
// follow-through ends. The shoulders and hips finish by the apex.
function lowRelease(plan, frame, pose, free, angle) {
  const u = smoothstep(frame.time, Math.max(plan.lift, plan.lowApex - .12), plan.lowApex)
  frame.visualAngle = lerp(frame.visualAngle, angle, u)
  return blendPose(pose, free, u)
}

// The collision radius can shrink before the toes are clear. Yield the
// cloth at the actual sock instead of lifting the whole body with it.
function clearFoot(frame, foot, weight) {
  const level = frame.supportLevel ?? contactLevel(frame.hullY)
  // Allow for the rounded sock over the triangles of the moving mesh.
  const limit = foot - .003
  if (limit < level) frame.supportLevel = lerp(level, limit, weight)
}

// A pointed foot and a flat foot put the same mass centre at different
// distances from the sheet. Fit that difference on the rising webbing.
// The spring's flight position already includes the entire push.
function fitPush(plan, frame, pose, meter) {
  // At the end of a coast the spring can turn around without ever
  // freeing the foot. Keep the stance through that change of direction.
  if (plan.coast && plan.exit.at(-1).hullY <= 0) {
    frame.planted = true
    return
  }
  const drive = smoothstep(pushProgress(plan, frame.time), .18, .90)
  if (!drive) return
  if (!frame.planted) frame.flightWeight = 1
  if (frame.airY > 1.6) return
  const level = contactLevel(frame.hullY)
  const sole = meter.sole(pose, -frame.yaw, frame.visualAngle)
  const foot = frame.airY - sole.height
  const age = frame.time - plan.lift
  const release = 1 - smoothstep(age, 0, sheetRelease)
  // Without a matched entry the ankle can be well outside the central
  // patch. Apply pressure under the sock while it carries the stroke.
  if (!plan.entry) frame.supportX = frame.x + drive * release * sole.dx
  const shift = drive * (foot - level) * (1 - smoothstep(level, 0, .32)) * release
  frame.supportLevel = level + shift
  if (!frame.planted) clearFoot(frame, foot, 1)
  if (!shift) return
  // Keep the physics grid untouched, including on a non-interpolated draw.
  const {columns, rows} = frame.surface
  const heights = frame.surface.heights.slice()
  frame.surface = {columns, rows, heights}
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < columns; i++, k++) {
    const dx = Math.abs((i - (columns - 1) / 2) * 4.2 / columns - (frame.supportX ?? frame.x))
    const dz = Math.abs((j - (rows - 1) / 2) * 2 / rows)
    heights[k] += shift / (1 + patchRadiusSquared(dx, dz))
  }
}

export function contactMotion(athlete) {
  const rig = castRig(athlete)
  const tracks = entryTracks(rig)
  const meter = bodyMeter(rig)
  let impact
  const runs = new WeakMap()
  const backHold = normalizedExit(rig, 'backward'), frontHold = normalizedExit(rig, 'forward')

  function refresh(run, source) {
    const old = run.plan
    const time = source.total
    if (source.contactStop != null) {
      // Set still lands on the feet. Keep the approach that led to
      // the current key, even when the new forecast starts at touch.
      // A grip or twist really can change the landing surface.
      const set = source.exitInput?.time === source.contactStop && source.contactStop === time - source.stepSize &&
        old?.entry && source.contactStop >= old.start
      const revised = set && project(source, rig, tracks, old)
      if (revised?.entry) run.plan = revised
      else {
        interrupt(run, source.contactStop, source.stepSize, meter)
        run.plan = project(source, rig, tracks)
      }
      run.armed = source.armed
      return
    }
    if (old && time >= old.lift - 1e-7) return
    const next = project(source, rig, tracks, old)
    run.armed = source.armed
    if (!old) {
      run.plan = next
      return
    }
    // A jump during a coasting rebound can send the bed back down.
    // Carry the displayed stance into the second compression.
    const jump = source.keys.has('Space') && !run.last.keys.has('Space')
    if (next && time > old.bottom + 1e-7 && (time <= next.bottom || (jump && next.lift > old.lift))) {
      // A dropped draw cannot change how far the arms had already
      // swung. Sample the old push at the actual instant of the input.
      const i = Math.round((time - old.time) / source.stepSize)
      const key = old.frames[i]
      if (key) {
        const prior = {...key, time}
        const input = run.last.queuedFlip && run.last.flipInput
        const push = {plan: old, armedAt: input ? Math.max(old.bottom, input.time) : undefined,
          strength: input ? smoothstep(Math.abs(input.request), 0, .4) : 0}
        const pose = outgoing(push, prior, key.pose, rig)
        if (pose) run.returning = {time, pose, dx: prior.stanceX - prior.x}
      }
    }
    if (next && Math.max(old.bottom, next.bottom) < time && time < Math.min(next.lift, old.lift)) {
      next.changedAt = time
      next.retime = pushProgress(old, time) - pushProgress(next, time)
    }
    run.plan = next
  }

  function begin(source, before) {
    const coast = before?.plan?.coast && before.count + 1 === source.count && !source.flipped &&
      source.total < before.plan.lift + followTime
    // When the sheet never leaves the foot, keep the same ankle anchor.
    const priorPlant = coast && !before.plan.air ? before.plan.push.at(-1).plantX : undefined
    const plan = project(source, rig, tracks, undefined, priorPlant)
    const run = {count: source.count, plan, armed: source.armed, cursor: 1, last: source}
    if (coast && plan?.entry?.direction === 'straight') {
      run.coast = {count: before.count, plan: before.plan}
    }
    return run
  }

  function current(game) {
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
        const source = inputs[run.cursor++]
        refresh(run, source)
        run.last = source
      }
    }
    return run
  }

  // Reconstruct the last complete tick independently of the render rate.
  // A last-minute switch can leave the gymnast between two entry poses,
  // or reaching for the bed with the hands instead of the feet.
  function entryFall(game) {
    if (game.previousFrame?.phase !== 'air' || game.notice === 'Off center') return
    const air = Object.assign(Object.create(game), {phase: 'air', buffer: 0})
    const {stroke, count, incomingSpin, vx, v, rotation, gravity, safetyPlatforms} = game
    const frame = springFrame(air)
    if (!impact) {
      const bed = measurementBed()
      impact = {bed, sheet: contactSheet(bed, TRAMPOLINE.height), actor: figure(castRig(athlete), bed)}
    }
    Object.assign(frame, impact.sheet(frame), {time: game.total - game.stepSize, stroke, count, incomingSpin})
    const source = frame.frontWeight ? frontView(frame, impact.bed.heightAt, rig.female) : seatView(frame, impact.bed.heightAt)
    const ordinary = reach(source, frame)
    const draft = draw(air, frame, ordinary)
    if (!draft && game.activeShape === 'open' && game.nextShape === 'open' &&
        !game.turns.length && !game.shortBlend && !frame.seatWeight && !frame.frontWeight && !frame.backWeight) return
    if (!draft) frame.displayPose = ordinary
    const {position} = impact.actor.place(frame, draft?.place, draft?.pose)
    const level = Math.min(0, frame.supportLevel ?? contactLevel(frame.hullY))
    const fall = new Fall({pose: draft?.pose ?? ordinary, angle: frame.visualAngle, yaw: frame.yaw,
      x: position.x, bedX: frame.supportX ?? frame.x, airY: position.y,
      vx, v, rotation, gravity, safetyPlatforms}, null, level)
    fall.matchedEntry = true
    return fall
  }

  function baseDraw(game, frame, ordinary, enabled = true) {
    if (game.phase === 'ready' || game.fall || game.outBounce) {
      runs.delete(game)
      return
    }
    if (enabled && game.setBrake) frame.visualAngle += setOpening(game.setBrake, frame.time)
    // The arrow may still be charged as the feet leave the sheet.
    // Keep the push visible until its direction has been decided.
    if (enabled && game.waitingFold && !game.shapeInput) ordinary = poses.takeoff
    let run = current(game)
    if (run?.coast && frame.time < run.plan?.start) run = run.coast
    const bed = game.phase === 'bed' && game.support === 'feet'
    const drop = game.phase === 'bed' && !bed
    if (game.contactStop != null) interrupt(run, game.contactStop, game.stepSize, meter)
    const fading = enabled && run?.interruption && frame.time < run.interruption.time + entryFade
    const settling = drop || (bed && (fading || game.contactStop != null))
    const input = (game.flipped || game.queuedFlip || settling) && game.flipInput
    const facing = Math.cos(game.startYaw)
    const backward = input && Math.abs(facing) > .999 && input.request * facing > 0
    // Touchdown can clear the flip before a late exit hold has
    // unwound. Finish that arm movement as the sheet takes the load.
    const amount = enabled && input && (game.phase === 'air' || settling) ? exitAmount(game.exitInput, frame.time) : 0
    const held = backward ? backHold : frontHold
    const hold = holdWeight(frame, amount) * (settling ? 1 - smoothstep(frame.t, 0, entryFade) : 1)
    const free = hold ? blendPose(ordinary, held, hold) : ordinary
    // A low flip can already be approaching the next landing during
    // the opening. Hand support back on descent, without a clock cutoff.
    const flight = enabled && game.phase === 'air' && game.count ? 1 - smoothstep(-frame.v, 0, 2) : 0
    function airborne() {
      const released = enabled && drop && frame.v > 0 ? smoothstep(frame.hullY, -.6, 0) : flight
      if (!hold && !fading && !released) return
      const target = game.contactStop != null || bed || (run?.plan && !run.plan.entry) ? ordinary : free
      frame.pose = fading ? fadeEntry(run.interruption, frame, target, meter) : free
      if (released && !fading) {
        frame.flightWeight = released
        if (flight && frame.airY < 1.6) {
          clearFoot(frame, frame.airY - meter.sole(frame.pose, -frame.yaw, frame.visualAngle).height, flight)
        }
      }
      return {pose: frame.pose, place: placeContact}
    }
    if (game.contactStop != null || drop) return airborne()
    // A directional reach already owns the opening from the push.
    // On release join the player's new arms directly. Playing the old
    // takeoff reach underneath it can tug the knees back into a grip.
    // Once the next landing is being drawn it owns the arms again.
    if (enabled && game.phase === 'air' && run?.count !== game.count && game.foldInput?.stop != null &&
        (game.foldInput.weight === 1 || game.foldInput.opening)) return airborne()
    if (backward && game.phase === 'air' && game.v > 0 && game.t < .24 && game.liftoffSupport === 'feet' &&
        (!run?.plan || run.count !== game.count - 1)) {
      const inputs = game.contactInputs
      run = {count: game.count - 1, cursor: inputs?.length, last: inputs?.at(-1), plan: airborneExit(game, frame, rig)}
      runs.set(game, run)
    }
    const plan = run?.plan
    if (!plan || game.count > run.count + 1 || frame.time < plan.start - 1e-7) return airborne()
    // Use the facing and release of this push, even after a half twist
    // or a late input replay. Never borrow the incoming flip.
    const launched = game.count === run.count + 1 && game.flipped
    // A late grip on a short bounce already starts from the live arm
    // swing. Replaying the full overhead reach would snap the arms up.
    const reachInput = launched && (backward || plan.forward) && game.shapeInput
    const shape = plan.lowApex != null && reachInput && reachInput.time + blendTime > plan.lowApex
      ? undefined : reachInput
    const twist = launched && plan.lowApex == null && backward && !shape && liveTwist(run, game)
    if (!twist && frame.time >= plan.lift + followTime &&
        (!shape || frame.time >= shape.time + duration[shape.name] + blendTime)) return airborne()
    const committed = bed ? game.queuedFlip : launched
    // A release between the last bed draw and the first air draw leaves
    // a neutral forecast. Keep its stance and add only an airborne set.
    const earliest = launched && !run.armed ? plan.lift : plan.bottom
    const directed = backward || (plan.forward && input && input.request * facing < 0)
    run.armedAt = committed && directed ? Math.max(earliest, input.time) : undefined
    run.strength = directed ? smoothstep(Math.abs(input.request), 0, .4) : 0
    run.onRise = committed && input.airborne
    run.exitWeight = launched ? Math.max(amount, game.exitInput?.peak ?? 0) : 0
    run.foldAt = game.count === run.count + 1 && !twist && !shape ? game.foldAt : undefined
    if (!enabled) return
    // A renewed push can briefly make the ordinary bend look like an
    // airborne pike. The planted legs already supply their own support.
    if (run.returning && frame.time <= plan.lift && frame.pikeWeight) frame.supportLevel = frame.pikeWeight = undefined
    const angle = frame.visualAngle
    let pose = frame.time <= plan.bottom
      ? incoming(plan, frame, ordinary, game.stepSize)
      : outgoing(run, frame, twist || shape ? poses.takeoff : ordinary, rig)
    if (run.coast && plan.entry?.direction === 'straight' && !frame.planted) {
      pose = followCoast(run, frame, ordinary, pose, rig, game.stepSize)
    }
    if (run.returning && pose) {
      const last = run.returning
      const u = smoothstep(frame.time, last.time, Math.min(plan.lift, last.time + .08))
      if (u < 1) {
        const target = frame.plantX != null ? plantedPosition(meter, frame, pose).x : frame.stanceX ?? frame.x
        pose = blendPose(last.pose, pose, u)
        frame.plantX = undefined
        frame.stanceX = lerp(frame.x + last.dx, target, u)
      }
    }
    if (launched && (pose || backward)) carryLaunch(run, game, frame, input)
    // Preserve the actual toe-off, including a short set on a late
    // commit. During a new reach, use the held exit as its starting pose.
    const age = frame.time - plan.lift
    const set = setWeight(run, plan.lift)
    const remaining = .12 * Math.sqrt(1 - set)
    const reach = age > 1e-7 ? smoothstep(age, 0, remaining) : 0
    const weight = amount * reach
    const returning = weight && shape && shape.time < game.exitInput.time
    const fromHold = shape?.fromExit ? shape.fromExit * reach : returning ? 0 : weight
    const exit = (weight || fromHold) && !backward && age < forwardOpening
      ? normalizedExit(rig, 'forward', age, set) : held
    if (fromHold) {
      const target = pose && age < .12 ? {...exit, ankle: pose.ankle} : exit
      // Use the same starting pose on both sides of the last hold
      // tick. The live shape below already blends toward ordinary.
      pose = blendPose(pose ?? (shape ? poses.takeoff : ordinary), target, fromHold)
    }
    if (twist && frame.time > plan.lift) pose = twist(frame, pose ?? poses.takeoff, ordinary)
    if (shape && frame.time > plan.lift) pose = liveShape(game, plan.lift, frame, pose ?? poses.takeoff, ordinary)
    if (returning) pose = blendPose(pose ?? ordinary, exit, weight)
    if (launched && plan.lowApex != null && age > 0 && pose) {
      pose = lowRelease(plan, frame, pose, free, angle)
    }
    if (fading) pose = fadeEntry(run.interruption, frame, pose ?? ordinary, meter)
    // A grip or twist can interrupt the landing before an entry pose
    // matches. Keep supporting the live feet until the sheet unloads.
    if (!pose && !plan.entry && !plan.airborne && frame.time > plan.bottom && frame.v > 0 && age < sheetRelease) {
      frame.planted = onSheet(frame, age)
      pose = free
    }
    if (!pose) return flight ? airborne() : undefined
    if (frame.time > plan.bottom && !fading && !plan.airborne) {
      if (frame.v > 0) fitPush(plan, frame, pose, meter)
      else if (!frame.planted && frame.time >= plan.lift) frame.approachY ??= frame.airY
    }
    frame.pose = pose
    return {pose, place: placeContact}
  }
  const fold = liveFolds(rig, baseDraw, frontHold, backHold)
  function draw(game, frame, ordinary, enabled = true) {
    const draft = baseDraw(game, frame, ordinary, enabled)
    const input = game.foldInput
    if (!enabled || !input || game.phase !== 'air' || game.fall || game.outBounce ||
        frame.planted || input.start.count !== game.count) return draft
    // Reuse the immutable push forecast if it is still the same one.
    // A seek past a new approach can reconstruct the old one from start.
    const run = runs.get(game)
    if (run?.last && run.last === input.start.contactInputs?.at(-1) && !runs.has(input.start)) {
      runs.set(input.start, {...run})
    }
    const pose = fold(input, frame, draft?.pose ?? ordinary)
    if (!pose) return draft
    frame.pose = pose
    return {pose, place: placeContact}
  }
  return Object.assign(draw, {entryFall})
}

export function installPreview(look, athlete, invalidate) {
  const preview = contactMotion(athlete)
  const modes = document.querySelectorAll('#contactMode button')
  let active = true
  look.previewContact = (game, frame, pose) => preview(game, frame, pose, game.reviewStudio ?? active)
  for (const mode of modes) mode.onclick = () => {
    active = mode === modes[1]
    for (const button of modes) button.setAttribute('aria-pressed', String(mode === button))
    invalidate()
  }
  return game => active ? preview.entryFall(game) : undefined
}
