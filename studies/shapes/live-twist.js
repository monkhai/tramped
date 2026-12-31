import {MathUtils} from 'three'
import {poses} from '../../web/flight.js'
import {armReach} from '../../web/visuals/contact.js'
import {blendPose, previewFlight} from '../../web/visuals/spring-frame.js'
import {continuousTurn, roundBack, twistSweep} from './takeoff-pose.js'

const {lerp, smoothstep} = MathUtils

// A tap requests only a half. On a private copy, continue through the
// boundary to get its outgoing rate even if a second tap hasn't arrived.
// The live game alone decides whether the gymnast keeps turning.
function forecast(input, lift) {
  const step = input.stepSize
  const start = input.total - step
  const press = Math.max(0, Math.round((lift - start) / step))
  const sim = previewFlight(input)
  sim.turns = input.turns.slice()
  if (sim.twistGoal === .5) sim.requestTwist()
  const flight = []
  const direction = Math.sign(Math.cos(input.startYaw))
  let half
  while (sim.phase === 'air') {
    const {visualAngle, spin, yaw} = sim.previousFrame
    flight.push({visualAngle: direction * visualAngle, spin: direction * spin, yaw: yaw - input.startYaw})
    if (half != null) break
    if (yaw - input.startYaw >= Math.PI) half = flight.length - 1
    sim.step()
  }
  if (half == null || flight.length !== half + 2 || half <= press + 2) return
  const {pitch, yaw} = continuousTurn(flight, press, half, step)
  const correction = pitch.map((angle, i) => direction * (angle - flight[i].visualAngle))
  const length = (half - press) * step
  return (frame, set, ordinary) => {
    const tick = Math.max(0, (frame.time - start) / step)
    if (tick >= half - 1e-7) return roundBack(ordinary, ordinary.twistPull)
    const sample = values => lerp(values[Math.floor(tick)], values[Math.ceil(tick)], tick % 1)
    const angle = sample(yaw)
    frame.yaw = input.startYaw + angle
    frame.visualAngle += sample(correction)
    const block = 1 - smoothstep(angle, 0, Math.PI / 2)
    const pose = {...set}
    for (const key of ['hip', 'lean', 'middle', 'chest', 'neck']) pose[key] *= block
    const action = Math.max(0, tick - press) * step
    // Follow the game's continuous elbow pull once it starts. Reading
    // the latest tap time here would restart the sweep on every tap.
    const pull = ordinary.twistPull ?? 0
    // Most of the bend needs to be in place at the quarter twist.
    const bend = 1 - (1 - pull) ** 3
    const straight = twistSweep({...pose, twistPull: 0}, poses.straight, 'straight', action, length, angle)
    if (!bend) return straight
    const bent = twistSweep(pose, ordinary, 'bent', action, length, angle)
    const sweep = blendPose(straight, bent, bend)
    const close = smoothstep(angle / Math.PI, .78, 1)
    const curl = lerp(bend * smoothstep(angle, Math.PI / 2, Math.PI), pull, close)
    return roundBack(blendPose(sweep, ordinary, close), curl)
  }
}

// Use the fitted takeoff already on screen, including partial sets and
// the ankle point. A replayed input invalidates only this turn's forecast.
export function liveTwist(run, game) {
  const input = game.twistInput
  if (!input || input.count !== game.count || game.phase !== 'air' || input.v <= 0 ||
      input.liftoffSupport !== 'feet' || armReach(input) < 1) return
  if (run.twistInput !== input) {
    run.twistInput = input
    run.turn = forecast(input, run.plan.lift)
  }
  return run.turn
}
