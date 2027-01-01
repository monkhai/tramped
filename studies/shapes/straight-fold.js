import {MathUtils} from 'three'
import {castRig} from '../../web/visuals/rig.js'
import {blendPose} from '../../web/visuals/spring-frame.js'
import {foldDuration} from '../../web/visuals/fold-input.js'
import {bodySampler, moments} from '../rotation/body.js'

// Straight has one tick of lead-in. Set shows the held exit before the switch.
export const foldStart = take => take.setRelease ?? 1
export const halfway = take => Math.round((foldStart(take) + (take.arrival ?? take.frames.length - 1)) / 2)

export function carryGrip(pose, start, weight) {
  if (pose === start || (start.tuckFit == null && start.pikeFit == null)) return pose
  // Keep the existing contact while the same grip tightens again.
  // On a switch, fade that contact as the other hand fit takes over.
  const grip = key => (pose[key] ?? 0) + (start[key] ?? 0) * (pose[key] == null ? weight : 1 - pose[key])
  return {...pose,
    tuckFit: (pose.tuckFit ?? 0) + weight * (start.tuckFit ?? 0),
    pikeFit: (pose.pikeFit ?? 0) + weight * (start.pikeFit ?? 0),
    shinGrip: grip('shinGrip'), calfGrip: grip('calfGrip')}
}

export function closeFold(start, grip, t, {pike, fromSet, backward}) {
  if (t <= 0) return start
  if (t >= 1) return grip
  // Give the fold a longer, almost even middle so the leading segment
  // can keep turning as the grip closes. Both ends have zero velocity.
  const pulse = (4 * t * (1 - t)) ** 2
  const phase = 2 * t - 1
  // Keep the pike open a little longer while the straight legs
  // carry the most inertia. The hands travel outside both knees.
  const travel = MathUtils.smoothstep(t, 0, 1) + pulse * (phase * (.1 * phase - .15) - (pike ? .05 : 0))
  const pose = blendPose(start, grip, travel)
  // At a release edge, travel can round to 1 even when t is just
  // below it. blendPose returns the shared endpoint in that case.
  if (pose === start || pose === grip) return pose
  // A partial opening has already used part of the sweep.
  const amount = Math.max(0, 1 - (start.tuckFit ?? 0) - (start.pikeFit ?? 0))
  const around = Math.sin(Math.PI * t * t) ** 2 * amount
  const lift = pulse * amount
  if (fromSet) {
    // Reach down from the held arms. Let the knees come up inside
    // the hands in tuck, or sweep wider to clear the straight legs.
    pose.shoulder += (pike ? -10 : 15) * lift
    pose.elbow -= (pike ? 22 : 10) * lift
    pose.spread += (pike ? 16 : 2) * around
    // Let the thighs rise while the overhead arch unwinds.
    if (backward) pose.hip += 18 * lift
  } else {
    pose.shoulder += 5 * lift
    if (pike) pose.elbow -= 18 * lift
    pose.spread += (pike ? 6 : 2) * around
  }
  pose.elbowSide += 10 * around
  if (pike) {
    pose.pikeFit = travel
    pose.calfGrip = MathUtils.smoothstep(t, 2 / 3, 1)
  } else {
    // Coordinate the ribs with the hips so the knee bend doesn't
    // suddenly trigger a second, opposing movement of the chest.
    pose.tuckFit = travel
    pose.knee += 16 * lift
    pose.shinGrip = MathUtils.smoothstep(t, .5, 1)
  }
  pose.twistPull = 0
  return carryGrip(pose, start, 1 - travel)
}

// Studio and live play use the same fitted body, including the direction
// of the arm sweep. Integrate on the simulation ticks, never the draws.
export function foldPath(sample, start, grip, rate, step, ticks, fold) {
  let body = sample(start)
  const momentum = rate * moments(body).I.elements[8]
  let angle = 0
  const path = [{pose: start, angle, spin: rate}]
  for (let i = 1; i <= ticks; i++) {
    const pose = closeFold(start, grip, i / ticks, fold)
    // Subtract the motion of the limbs from the incoming momentum.
    const next = sample(pose)
    const {I, A} = moments(body, next, step)
    const spin = (momentum - A.z) / I.elements[8]
    angle += spin * step
    path.push({pose, spin, angle})
    body = next
  }
  return {path, heldSpin: momentum / moments(body).I.elements[8]}
}

export function straightFold(take, athlete) {
  const {frames, step} = take
  const first = foldStart(take)
  const start = frames[first], end = frames.at(-1)
  const fromSet = take.setRelease !== undefined
  const pike = take.id.endsWith('-pike')
  const fold = {pike, fromSet, backward: take.direction === 'backward'}
  // The hands have farther to travel from Set than from a layout.
  // Continue turning in the grip through the final Free Play sample.
  const ticks = Math.round(foldDuration(pike ? 'pike' : 'tuck', fromSet) / step)
  const arrival = first + ticks
  const sample = bodySampler(castRig(athlete))
  // The held exit still carries a small visual turn from the push.
  // Measure its speed over the last two held samples.
  const rate = fromSet ? (start.visualAngle - frames[first - 1].visualAngle) / step : start.spin
  const {path, heldSpin} = foldPath(sample, start.pose, end.pose, rate, step, ticks, fold)
  let angle = fromSet ? start.visualAngle : start.angle
  const result = frames.slice(0, first + 1)
  for (let i = first + 1; i < frames.length; i++) {
    const {pose, spin} = path[i - first] ?? {pose: end.pose, spin: heldSpin}
    angle += spin * step
    result.push({...frames[i], pose, displayPose: undefined, spin, angle, visualAngle: angle})
  }
  return {...take, frames: result, arrival}
}
