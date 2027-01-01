import {MathUtils} from 'three'
import {castRig} from '../../web/visuals/rig.js'
import {blendPose} from '../../web/visuals/spring-frame.js'
import {bodySampler, moments} from '../rotation/body.js'

// Frame zero is the previous tick. The new key starts on frame one.
export const foldStart = 1
export const halfway = take => Math.round((foldStart + (take.arrival ?? take.frames.length - 1)) / 2)

function closeFold(straight, grip, t, pike) {
  // Give the fold a longer, almost even middle so the leading segment
  // can keep turning as the grip closes. Both ends have zero velocity.
  const pulse = (4 * t * (1 - t)) ** 2
  const phase = 2 * t - 1
  // Keep the pike open a little longer while the straight legs
  // carry the most inertia. The hands travel outside both knees.
  const travel = MathUtils.smoothstep(t, 0, 1) + pulse * (phase * (.1 * phase - .15) - (pike ? .05 : 0))
  const pose = blendPose(straight, grip, travel)
  const around = Math.sin(Math.PI * t * t) ** 2
  pose.shoulder += 5 * pulse
  pose.spread += (pike ? 6 : 2) * around
  pose.elbowSide += 10 * around
  if (pike) {
    pose.pikeFit = travel
    // Reach with a soft elbow until the calf is close enough to grip.
    pose.elbow -= 18 * pulse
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
  const start = frames[foldStart], end = frames.at(-1)
  const sample = bodySampler(castRig(athlete))
  let body = sample(start.pose)
  const momentum = start.spin * moments(body).I.elements[8]
  let angle = start.angle
  const result = frames.slice(0, foldStart + 1)
  for (let i = foldStart + 1; i < frames.length; i++) {
    const t = (i - foldStart) / (frames.length - 1 - foldStart)
    const pose = t === 1 ? end.pose : closeFold(start.pose, end.pose, t, take.id === 'straight-pike')
    // The same hip closure carries its own angular momentum in either
    // direction. Subtract it from the signed incoming momentum. In a
    // front the chest comes over the legs, in a back the legs come up.
    const next = sample(pose)
    const {I, A} = moments(body, next, step)
    const spin = (momentum - A.z) / I.elements[8]
    angle += spin * step
    result.push({...frames[i], pose, displayPose: undefined, spin, angle, visualAngle: angle})
    body = next
  }
  return {...take, frames: result, arrival: result.length - 1}
}
