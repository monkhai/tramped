import {Dive,streamline} from './dive.js'
import {contactPoint} from './entry.js'
import {forecast, openingMeter} from './timing.js'
import {leanPeriod, normalAngle} from './takeoff.js'
import {plantTime} from './hurdle.js'

export function frame(g) {
  const {phase, start, pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    twist, twistGoal, impact, strike, hand, charge, armed, keys, stride, bottomTime, loadTime, lift, gain, takeoffAngle, lockTime} = g
  return {phase, start, pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    shape:g.heldShape, liftTuck:g.liftTuck, takeoffCharge:g.takeoffCharge,
    forecast:g.forecast, opened:g.opened, lastPass:g.lastPass,
    twist, twistGoal, impact, strike, hand, charge, armed, keys:new Set(keys), stride, bottomTime, loadTime, lift, gain, takeoffAngle, lockTime}
}

// Only the automatic approach can be sampled between input ticks.
// At takeoff, hand control straight back to the recorded flight poses.
export function renderFrame(game, s, remainder) {
  if (!remainder) return s
  const t = s.t+remainder
  const sample = game.approachAt(s.phase,t,s.lockTime)
  return sample ? {...s,...sample,t,total:s.total+remainder} : s
}

// Store exactly what happened on each 5 ms tick, including interrupted
// holds. A late input can rewind the input clock to an earlier tail without
// modifying a previous checkpoint. Waiting at the edge costs no frames.
export class PracticeDive extends Dive {
  reset() {
    super.reset()
    this.opened = this.lastPass = null
    this.tail = this.previousLean = null
    this.nextCut = leanPeriod/2
  }
  launch() {
    super.launch()
    const hands = this.inertia.sole(streamline,0,Math.PI,contactPoint).height
    this.entryAt = (this.v + Math.sqrt(this.v**2 + 2*this.gravity*(this.airY-hands))) / this.gravity
  }
  get forecast() { return forecast(this,this.tail?.data.forecast) }
  press(key,amount) {
    const shape = this.heldShape
    super.press(key,amount)
    if (this.heldShape !== shape || this.turns.length) this.opened = this.lastPass = null
  }
  release(key) {
    const shape = this.heldShape
    const point = this.forecast
    super.release(key)
    if (this.heldShape && this.heldShape !== shape) this.lastPass = null
    if (point && !this.heldShape) this.opened = {...point,at:this.t}
  }
  step(dt) {
    if (this.phase !== 'ready' && !this.settled) {
      // The player can rock indefinitely. Keep the current and previous
      // half-cycle without mutating any list held by the input clock.
      if (this.phase === 'lean' && this.t >= this.nextCut-1e-9) {
        this.previousLean = this.tail
        this.tail = null
        this.nextCut += leanPeriod/2
      }
      const data = frame(this)
      // Remember the last reachable pass even if the player stays
      // folded long enough for the opening guide to disappear.
      const mark = data.forecast && openingMeter(data.forecast)
      if (mark?.inside && !mark.another) this.lastPass = mark.target
      this.tail = {data, previous:this.tail}
    }
    super.step(dt)
  }
  replay() {
    const frames = [frame(this)]
    for (const head of [this.tail,this.previousLean]) {
      for (let node=head; node; node=node.previous) frames.push(node.data)
    }
    return frames.reverse()
  }
}

// Script ordinary button presses, never a trajectory. The opening is timed
// from the moment the toes leave the board, in simulation milliseconds.
const routines = {
  1:   {shape:'KeyD', open:370, charge:.8},
  3:   {shape:'KeyS', open:1435},
  5:   {shape:'KeyA', open:520, taps:[235], back:true},
  7.5: {shape:'KeyD', open:1205, taps:[75,190]},
  10:  {shape:'KeyS', open:1290, taps:[425,540,655,770]}
}
// The introductory 2½ holds the third press instead of using S. Use
// measured release times so the demonstration also checks the guide.
const firstRelease = {1:550, 3:435, 5:695, 7.5:610, 10:530}
export function example(height, meter, clips, lesson=false) {
  const game = new PracticeDive({height}, meter, clips)
  const {shape, open, taps=[], back, charge=1} = lesson
    ? {shape:'Space', open:firstRelease[game.start.height]}
    : routines[game.start.height]
  const arrow = back ? 'ArrowLeft' : 'ArrowRight'
  const intro = []
  game.press(arrow)
  // Only the lesson records standing at the edge. Finish charging and
  // show the release before asking the player to follow the marker.
  if (lesson) {
    while (game.total < .8) {
      if (game.charge === 1) game.release(arrow)
      intro.push(frame(game))
      game.step()
    }
  }
  game.press('Space')
  game.release('Space')
  while (!game.settled) {
    if (game.charge >= charge) game.release(arrow)
    // Plant on the last step. On platforms show the first swing in
    // the lesson and a return swing in the advanced examples.
    const plant = game.phase === 'walk' && game.lockTime == null && game.t >= plantTime-1e-9
    const lock = game.phase === 'lean' && (lesson || game.t >= leanPeriod/2) && game.takeoffAngle === normalAngle(game.start)
    if (plant || lock) {
      game.press('Space')
      game.release('Space')
    }
    if (game.phase === 'load' || game.phase === 'push') {
      if (!game.lift && game.t >= game.bottomTime) game.press('Space')
      if (!lesson && game.t > game.bottomTime+.065) game.release('Space')
    }
    if (game.phase === 'air') {
      const ms = Math.round(game.t*1000)
      if (!lesson && !ms) game.press(shape)
      if (taps.includes(ms)) game.press('ArrowUp')
      if (taps.includes(ms-65)) game.release('ArrowUp')
      if (ms === open) game.release(shape)
    }
    game.step()
  }
  return intro.concat(game.replay())
}
