import {MathUtils} from 'three'
import {castRig} from '../../web/visuals/rig.js'
import {blendPose} from '../../web/visuals/spring-frame.js'
import {bodySampler, moments} from '../rotation/body.js'

// Straight has one tick of lead-in. Set shows the held exit before the switch.
export const foldStart = take => take.setRelease ?? 1
export const halfway = take => Math.round((foldStart(take) + (take.arrival ?? take.frames.length - 1)) / 2)

function closeFold(start, grip, t, {pike, fromSet, backward}) {
  // Give the fold a longer, almost even middle so the leading segment
  // can keep turning as the grip closes. Both ends have zero velocity.
  const pulse = (4 * t * (1 - t)) ** 2
  const phase = 2 * t - 1
  // Keep the pike open a little longer while the straight legs
  // carry the most inertia. The hands travel outside both knees.
  const travel = MathUtils.smoothstep(t, 0, 1) + pulse * (phase * (.1 * phase - .15) - (pike ? .05 : 0))
  const pose = blendPose(start, grip, travel)
  const around = Math.sin(Math.PI * t * t) ** 2
  if (fromSet) {
    // Reach down from the held arms. Let the knees come up inside
    // the hands in tuck, or sweep wider to clear the straight legs.
    pose.shoulder += (pike ? -10 : 15) * pulse
    pose.elbow -= (pike ? 22 : 10) * pulse
    pose.spread += (pike ? 16 : 2) * around
    // Let the thighs rise while the overhead arch unwinds.
    if (backward) pose.hip += 18 * pulse
  } else {
    pose.shoulder += 5 * pulse
    if (pike) pose.elbow -= 18 * pulse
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
    pose.knee += 16 * pulse
    pose.shinGrip = MathUtils.smoothstep(t, .5, 1)
  }
  pose.twistPull = 0
  return pose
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
  const arrival = fromSet ? first + Math.round((pike ? .230 : .180) / step) : frames.length - 1
  const sample = bodySampler(castRig(athlete))
  let body = sample(start.pose)
  // The held exit still carries a small visual turn from the push.
  // Measure its speed over the last two held samples.
  const rate = fromSet ? (start.visualAngle - frames[first - 1].visualAngle) / step : start.spin
  const momentum = rate * moments(body).I.elements[8]
  let angle = fromSet ? start.visualAngle : start.angle
  const result = frames.slice(0, first + 1)
  for (let i = first + 1; i < frames.length; i++) {
    const t = (i - first) / (arrival - first)
    const pose = i >= arrival ? end.pose : closeFold(start.pose, end.pose, t, fold)
    // The same hip closure carries its own angular momentum in either
    // direction. Subtract it from the signed incoming momentum. In a
    // front the chest comes over the legs, in a back the legs come up.
    const next = i > arrival ? body : sample(pose)
    const {I, A} = moments(body, next, step)
    const spin = (momentum - A.z) / I.elements[8]
    angle += spin * step
    result.push({...frames[i], pose, displayPose: undefined, spin, angle, visualAngle: angle})
    body = next
  }
  return {...take, frames: result, arrival}
}
