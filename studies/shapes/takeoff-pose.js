import {MathUtils, PlaneGeometry} from 'three'
import {castRig} from '../../web/visuals/rig.js'
import {blendPose} from '../../web/visuals/spring-frame.js'
import {freeBed} from '../../web/visuals/free-bed.js'
import {bodySampler, moments} from '../rotation/body.js'
import {gravity} from '../rotation/contact.js'
import {bindBedMesh} from '../trampoline/bed.js'
import {TRAMPOLINE} from '../trampoline/dimensions.js'
import {contactTake} from './contact-pose.js'
import {figure} from './figure.js'
import {isTakeoff, keyStep, maxKeyMs, validKeyTime, validTwistArms} from './motion.js'

const {lerp, smoothstep: ease} = MathUtils
export const duration = {straight: .270, pike: .310, tuck: .245}

function arc(t, start, peak, end) {
  return ease(t, start, peak) - ease(t, peak, end)
}

// The set unwinds on its own until the key. Change the release rate
// from the extension already left and keep its slope at the press. A
// late press can never pull the ribs back into the takeoff arch.
function extension(age, t, normal, pressed) {
  const progress = (age / normal) ** 2 + t ** 2 * (1 / pressed ** 2 - 1 / normal ** 2)
  return 1 - ease(Math.sqrt(progress), 0, 1)
}

function setPose(start, carry, arch) {
  return {...start, lean: start.lean * carry, hip: start.hip * carry,
    middle: start.middle * arch, chest: start.chest * arch, neck: start.neck * arch}
}

// age is time in flight, t is time since the key press. Close the hips
// and knees independently of the reach so the hands clear the shins.
export function shapePose(name, start, end, t, age, forward = false) {
  const length = duration[name]
  if (t >= length) return end
  const pike = name === 'pike', tuck = name === 'tuck'
  // The longer lever in pike needs a more gradual close. Let the hips
  // turn up under the straight legs as the hands reach under the calves.
  // In tuck the bent knees can gather more quickly toward the hands.
  const gather = arc(t / length, 0, .60, .94)
  const close = t + (tuck ? .027 : pike ? .010 : 0) * gather
  const reach = pike ? close : t
  const folding = pike || tuck
  // A held key starts gathering on the very first airborne tick. Only
  // the elbow bend waits for the hands to sweep past the shoulders.
  const fold = ease(close, 0, length)
  const trunk = ease(close, 0, length - .01)
  // A forward set is already flexed. Carry that flexion into the
  // reach instead of opening it like a back arch and closing again.
  const carry = forward ? 1 - fold : extension(age, t, .270, pike ? .055 : tuck ? .090 : .125)
  const arch = forward ? 1 - trunk : extension(age, t, .235, folding ? .060 : .085)
  if (!t) return setPose(start, carry, arch)
  const swing = ease(reach, 0, length)
  const bend = ease(reach, pike ? .083 : .105, length)
  const pose = {...end}
  for (const key of ['lean', 'lumbar', 'middle', 'chest', 'neck', 'hip']) {
    const legs = key === 'hip' || key === 'lean'
    pose[key] = start[key] * (legs ? carry : arch) + end[key] * (legs ? fold : trunk)
  }
  pose.knee = end.knee * fold
  const sweep = Math.sin(Math.PI * swing)
  pose.shoulder = lerp(start.shoulder, end.shoulder, swing)
  pose.spread = lerp(start.spread, end.spread, swing) + (pike ? 16 : tuck ? 9 : 32) * sweep
  pose.elbow = end.elbow * bend + (pike ? 6 : tuck ? 14 : 5) * sweep
  if (pike) {
    const around = arc(reach / length, .18, .75, 1)
    pose.shoulder -= 32 * around
    pose.spread += 17 * around
  }
  if (tuck) pose.shoulder += 7 * arc(reach / length, .35, .735, 1)
  for (const key of ['shoulderTwist', 'elbowSide', 'elbowTwist', 'wrist', 'wristSide', 'wristTwist']) {
    pose[key] = end[key] * bend
  }
  return pose
}

// Accelerate the hands into the quarter, sweep at constant speed
// through it, then brake into the grip. Integrate that speed profile
// over the first half turn so neither end has a velocity jump.
function armSweep(turn, accelerate, brake) {
  const speed = 2 / (1 + brake - accelerate)
  if (turn < accelerate) return speed * turn ** 2 / (2 * accelerate)
  if (turn > brake) return 1 - speed * (1 - turn) ** 2 / (2 * (1 - brake))
  return speed * (turn - accelerate / 2)
}

// Quarter-twist block. Carry the upper-back curve into the turn and
// close it by 90°. A late tap can only use what is left of the set.
function twistPose(start, end, arms, age, action, length, yaw) {
  const turn = yaw / Math.PI
  const block = 1 - ease(turn, 0, .5)
  const pose = setPose(start, (1 - ease(age, 0, .270)) * block, extension(age, action, .235, .300) * block)
  if (!action) return pose
  const sweep = twistSweep(pose, end, arms, action, length, yaw)
  return arms === 'straight' ? sweep : blendPose(sweep, end, ease(turn, .78, 1))
}

export function twistSweep(pose, end, arms, action, length, yaw) {
  const turn = yaw / Math.PI
  // The hands start high together. Most of the sweep follows the turn.
  const path = arms === 'straight' ? armSweep(turn, .44, .73) : armSweep(turn, .50, .80)
  const sweep = .13 * ease(action, 0, length) + .87 * path
  // Leave room between the elbows as the hands cross the face. With
  // narrow elbows the diagonal wrap turns the fists against the twist
  // before the quarter, then has to snap them back around.
  const wide = Math.sin(Math.PI * sweep)
  pose.spread = lerp(pose.spread, end.spread, sweep) + (arms === 'straight' ? 16 : 24) * wide
  if (arms === 'straight') {
    pose.shoulder = lerp(pose.shoulder, end.shoulder, sweep)
    pose.elbow = end.elbow * sweep + 3 * wide
    return pose
  }
  pose.shoulder = lerp(pose.shoulder, 17, sweep)
  pose.elbow = lerp(pose.elbow, 150, sweep)
  // fitArms squares the pull. Ease into that diagonal early, then
  // settle into the exact recorded pose as the fists come together.
  pose.twistPull = 1 - (1 - sweep) ** 2.4
  return pose
}

// Let the upper ribs follow the hands forward. Keep the hips long
// and release with the game's arm hold.
export function roundBack(pose, curl) {
  return curl ? {...pose, middle: 4 * curl, chest: 4 * curl, upperChest: 4 * curl, neck: -3 * curl} : pose
}

// Use the same flip for the body and the twist. A centered 50 ms
// average spreads the game's one-tick flip boost across both motions.
export function continuousTurn(flight, press, half, step) {
  const pitch = flight.map(f => f.visualAngle)
  const radius = Math.round(.025 / step)
  for (let i = press + radius; i <= half - radius; i++) {
    // Only average windows that contain the boost. The first angular
    // step in the window ends one tick after its first sample.
    if (flight[i + radius].spin <= flight[i - radius + 1].spin) continue
    let sum = 0
    for (let j = i - radius; j <= i + radius; j++) sum += flight[j].visualAngle
    pitch[i] = sum / (2 * radius + 1)
  }

  // Measure twist per radian of flip. Ease in over the first 10 ms
  // of flip travel, then increase that ratio as the arms come in.
  // Smoothstep averages the two endpoint ratios, so we can solve for
  // the starting ratio and meet the game's angle and speed at halfway.
  const yaw = flight.map(f => f.yaw)
  const ramp = pitch[press + Math.round(.010 / step)] - pitch[press]
  const span = pitch[half] - pitch[press] - ramp / 2
  const final = (yaw[half + 1] - yaw[half - 1]) / (pitch[half + 1] - pitch[half - 1])
  const initial = 2 * yaw[half] / span - final
  for (let i = press + 1; i < half; i++) {
    const travel = pitch[i] - pitch[press]
    const flip = travel < ramp ? travel ** 2 / (2 * ramp) : travel - ramp / 2
    const p = flip / span
    // Integral of the smoothstep ratio over the flip so far.
    yaw[i] = flip * lerp(initial, final, p * p * (1 - p / 2))
  }
  return {pitch, yaw}
}

function twistMotion(flight, release, arms, delay, step) {
  const half = flight.findIndex(f => f.yaw >= Math.PI)
  const full = flight.findIndex(f => f.yaw >= 2 * Math.PI)
  if (!(delay < half && half < full)) throw Error('Incomplete backward twist')
  const {pitch: flip, yaw: turn} = continuousTurn(flight, delay, half, step)
  const eighth = turn.findIndex(yaw => yaw >= Math.PI / 4)
  const quarter = turn.findIndex(yaw => yaw >= Math.PI / 2)
  const length = (half - delay) * step
  const end = flight[half].pose
  // The exit follows a whole preceding flip. Express its posture in
  // the launch frame of the new jump without rotating the shoulders
  // or legs in world space. Ease out this pitch offset over 70 ms.
  const turns = Math.round((release.visualAngle - flight[0].visualAngle) / (2 * Math.PI)) * 2 * Math.PI
  const offset = release.visualAngle - turns - flight[0].visualAngle
  const pitch = MathUtils.radToDeg(offset)
  const start = {...release.pose, hip: release.pose.hip + pitch, lean: release.pose.lean - pitch}
  return {eighth, quarter, half, full, at(tick, t, action) {
    const f = flight[tick]
    let pose = tick < half ? twistPose(start, end, arms, t, action, length, turn[tick]) : f.pose
    if (arms === 'bent' && tick >= quarter) {
      const curl = tick < half ? ease(turn[tick], Math.PI / 2, Math.PI) : f.pose.twistPull
      pose = roundBack(pose, curl)
    }
    const weight = 1 - ease(t, 0, .070)
    if (weight) {
      pose.hip -= pitch * weight
      pose.lean += pitch * weight
    }
    return {pose, spin: f.spin, yaw: f.yaw, visualYaw: turn[tick], angle: f.angle + turns,
      visualAngle: flip[tick] + turns + offset * weight}
  }}
}

// The planted ankle and the actual sock mesh set the displayed centre.
// The unmodified controller's x and airY belong to a different posture.
function launch(athlete, previous, release, step) {
  // Measure against the render triangles without baking a second fabric.
  const bed = bindBedMesh(TRAMPOLINE, (w, h, nx, nz) => ({
    geometry: new PlaneGeometry(w, h, nx, nz).rotateX(-Math.PI / 2)
  }))
  const actor = figure(castRig(athlete), bed)
  const before = actor.place(previous).position.x
  const {x, y} = actor.place(release).position
  bed.bed.geometry.dispose()
  return {x, y, vx: (x - before) / step}
}

// Keep the launch and fitted rig while the reviewer moves the key.
// Each take owns its flight. No slider value can modify the push.
export function backwardTakeoffs(read, athlete) {
  const exit = contactTake(read('exit', 'backward'), athlete)
  const {frames, step} = exit
  const [previous, release] = frames.slice(-2)
  const rig = castRig(athlete)
  const sample = bodySampler(rig)
  const origin = launch(athlete, previous, release, step)
  const rebound = {time: -release.hullY / release.v, speed: release.v, x: release.x}

  const initial = sample(release.pose)
  const setMomentum = moments(sample(previous.pose), initial, step).A.z
  const inertia = moments(initial).I.elements[8]
  return (id, keyMs = 0, arms = id === 'takeoff-twist' ? 'bent' : undefined) => {
    if (!isTakeoff(id) || !validKeyTime(keyMs)) throw RangeError('Invalid takeoff or key time')
    if (arms !== undefined && !validTwistArms(id, 'backward', arms)) throw RangeError('Invalid twist arms')
    const recording = read(id, 'backward')
    const name = id.split('-')[1]
    const end = recording.frames.at(-1).pose
    // The exit ends before the controller reports its flip. Keep the
    // straight set's own turn. Pike, tuck and twist share the recorded
    // launch spin before any shape boost, even on a late press.
    const momentum = name === 'straight' ? setMomentum : recording.frames[recording.lift + 1].spin * inertia
    const releaseRateChange = (momentum - setMomentum) / inertia
    const delay = keyMs / keyStep
    const frames = exit.frames.slice()
    // The twist window includes the opening, even on a late press.
    // Moving the key never stretches the filmstrip or the turn.
    const window = arms ? 1 : duration[name] + maxKeyMs / 1000
    const ticks = Math.round(window / step)
    const twist = arms && twistMotion(read.twist(arms, delay, ticks), release, arms, delay, step)
    const arrival = exit.lift + (twist ? twist.half : delay + Math.round(duration[name] / step))
    let body = initial
    let angle = release.visualAngle
    for (let tick = 1; tick <= ticks; tick++) {
      const t = tick * step
      const action = Math.max(0, tick - delay) * step
      let motion
      if (twist) {
        motion = twist.at(tick, t, action)
      } else {
        const pose = shapePose(name, release.pose, end, action, t)
        const next = sample(pose)
        const {I, A} = moments(body, next, step)
        const spin = (momentum - A.z) / I.elements[8]
        angle += spin * step
        motion = {pose, angle, visualAngle: angle, yaw: 0, spin}
        body = next
      }
      const rise = (release.v - gravity * t / 2) * t
      const airY = origin.y + rise
      // Match the last supported angular velocity at the toes, then join
      // the flight with zero remaining offset, velocity and acceleration.
      // Only the drawing eases into the turn. The momentum stays fixed.
      motion.visualAngle -= releaseRateChange * t * Math.max(0, 1 - t / .070) ** 3
      const frame = {
        phase: 'air', t, ...motion,
        x: origin.x + origin.vx * t, airY, approachY: airY, v: release.v - gravity * t,
        hullY: release.hullY + rise, forefootPoint: 1 - ease(t, .035, .095),
        surface: {...release.surface, heights: release.surface.heights.slice()}
      }
      freeBed(frame, 'feet', rebound, t)
      frames.push(frame)
    }
    const take = {...exit, id, frames, arrival, arms, keyMs, keyFrame: exit.lift + delay}
    if (twist) {
      take.eighthTwist = exit.lift + twist.eighth
      take.quarterTwist = exit.lift + twist.quarter
      take.fullTwist = exit.lift + twist.full
    }
    return take
  }
}
