import {MathUtils} from 'three'
import {poses} from '../../web/flight.js'
import {reach} from '../../web/film/reach.js'
import {foldLead, interruptTime} from '../../web/visuals/fold-input.js'
import {blendPose} from '../../web/visuals/spring-frame.js'
import {bodySampler} from '../rotation/body.js'
import {carryGrip, closeFold, foldPath} from './straight-fold.js'
import {duration as reachDuration} from './takeoff-pose.js'

const {lerp, smoothstep} = MathUtils

// Reconstruct the actual arms and body line at the press, even for a
// seek that starts inside the fold or a grip held through takeoff.
function planFold(input, rig, draw, apply) {
  const {start, name, overhead, duration} = input
  const {frame, time, stroke, incomingSpin, count, stepSize} = start
  function at(source, time) {
    const key = {...source, time, stroke, incomingSpin, count}
    const ordinary = reach(key.pose, key)
    const base = draw(start, key, ordinary)?.pose ?? ordinary
    const pose = start.foldInput ? apply(start.foldInput, key, base) ?? base : base
    return {pose, angle: key.visualAngle}
  }
  const {pose, angle} = at(frame, time)
  // A half twist reverses the local somersault direction. The incoming
  // Set can still carry a little extra turn from the launch.
  const facing = Math.sign(Math.cos(frame.yaw))
  const held = start.prior?.phase === 'air' && frame.t > .065
  const incoming = held ? (angle - at(start.prior, time - stepSize).angle) / stepSize : frame.spin
  const rate = facing * (incoming * frame.spin > 0 ? incoming : frame.spin)
  const fold = {pike: name === 'pike', fromSet: overhead, backward: rate > 0}
  const strength = start.flipped ? smoothstep(Math.abs(frame.spin), 1, 3) : 0
  if (!strength) return {pose, fold, strength}
  const ticks = Math.round(duration / stepSize)
  // Contact checks leave this rig rotated into the last drawn frame.
  // Measure limb momentum in body coordinates, even after a twist.
  rig.root.rotation.set(0, 0, 0)
  const {path} = foldPath(bodySampler(rig), pose, poses[name], rate, stepSize, ticks, fold)
  const turns = [angle - frame.angle]
  for (let i = 1; i <= ticks; i++) {
    // The arms can outweigh a very weak charge. Keep the direction
    // earned by the player even on a second pull after an opening.
    if (path[i].spin / rate < .25) path[i].spin = rate * .25
    turns.push(turns[i-1] + facing * path[i].spin * stepSize * foldLead((i - .5) / ticks))
  }
  return {pose, fold, turns, path, facing, strength}
}

// Integrate a blend of angular velocities, never a blend between two
// diverging angles. Subtract just the turn already paid by the game.
function turnOffset(input, frame, plan, held) {
  const {start, end, duration, angle, earned, recovery} = input
  const {turns, path, facing} = plan
  const tick = MathUtils.clamp(((end?.time ?? frame.time) - start.time) / start.stepSize, 0, turns.length - 1)
  if (!end) {
    const i = Math.floor(tick)
    const turn = lerp(turns[i], turns[i+1] ?? turns[i], tick - i)
    // A fractional screen lies between the last and next solver tick.
    const partial = (frame.angle - angle) * input.partial
    return turn - earned - partial
  }
  const i = Math.round(tick)
  let offset = turns[i] - earned
  // A key change can end the reach early. Carry the difference in
  // speed out of that sample and ease it to rest over 30 ms.
  const excess = (facing * path[i].spin - end.spin) * foldLead(tick * start.stepSize / duration)
  offset += excess * .01 * (1 - (1 - Math.min(1, held / .03)) ** 3)
  const progress = Math.max(Math.abs(frame.angle - angle) / 5, held / recovery)
  return offset * (1 - smoothstep(progress, 0, 1))
}

// On a release start from exactly how far the hands reached. Reverse
// the same arc, bringing the arms to A or F in one movement. A partial
// reach still has a little closing velocity when the key comes up.
function openingPose(input, plan, elapsed, destination) {
  const {name, duration, opening: {length, depth}} = input
  const u = elapsed / length
  if (u >= 1 - 1e-9) return
  const carry = (depth + length / duration) * u * (1-u) ** 4 *
    smoothstep(depth, 0, .1) * (1 - smoothstep(depth, .5, 1))
  const t = depth * (1-u) + carry
  const progress = smoothstep(u, 0, 1)
  const pose = carryGrip(blendPose(plan.pose, destination, progress), plan.pose, 1 - progress)
  return closeFold(pose, poses[name], t, plan.fold)
}

export function liveFolds(rig, draw, frontHold, backHold) {
  const plans = new WeakMap()
  return function apply(input, frame, ordinary) {
    const {start, name, end, stop, duration, weight} = input
    const age = frame.time - start.time
    const released = stop == null ? 0 : Math.max(0, frame.time - stop)
    const held = end ? Math.max(0, frame.time - end.time) : 0
    if (age < -1e-9 || held >= input.recovery) return
    let plan = plans.get(start)
    if (!plan) {
      plan = planFold(input, rig, draw, apply)
      plans.set(start, plan)
    }
    const {pose, fold, strength} = plan
    if (weight * strength < 1 && start.foldInput) apply(start.foldInput, frame, ordinary)
    if (strength) {
      const offset = turnOffset(input, frame, plan, held)
      frame.visualAngle = lerp(frame.visualAngle, frame.angle + offset, weight * strength)
    }
    let target, join = weight
    if (input.opening) {
      const held = start.flipInput?.request * Math.cos(start.startYaw) > 0 ? backHold : frontHold
      const destination = input.opening.set ? held : poses.straight
      target = openingPose(input, plan, released, destination)
      if (input.change != null) join *= 1 - smoothstep(frame.time - input.change, 0, interruptTime)
      if (!target || !join) return ordinary
    } else {
      // A twist or another grip can interrupt the reach before it is
      // complete. Ease back to the ordinary pose as the key takes over.
      const reach = start.shapeInput
      const settled = reach ? Math.max(duration, reach.time + reachDuration[reach.name] - start.time)
        : reachDuration[name]
      if (age - released >= settled - 1e-9) return ordinary
      const travel = interruptTime * (1 - smoothstep((age - released) / duration, .55, 1))
      if (released && released >= travel) return ordinary
      if (released) join *= 1 - smoothstep(released, 0, travel)
      const t = (released ? age - released ** 2 / (2 * travel) : age) / duration
      target = t >= 1 - 1e-9 ? poses[name] : closeFold(pose, poses[name], t, fold)
    }
    if (join === 1) return target
    const blend = {...blendPose(ordinary, target, join), foldWeight: join}
    if (target === poses[name]) {
      if (fold.pike) blend.pikeFit = blend.calfGrip = 1
      else blend.tuckFit = blend.shinGrip = 1
    }
    return blend
  }
}
