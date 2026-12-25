import {Dive} from './dive.js'

export function frame(g) {
  const {phase, start, pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    twist, impact, strike, hand, charge, armed, keys, stride, bottomTime, loadTime, lift, gain, takeoffAngle} = g
  return {phase, start, pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    twist, impact, strike, hand, charge, armed, keys:new Set(keys), stride, bottomTime, loadTime, lift, gain, takeoffAngle}
}

// Only the automatic approach can be sampled between input ticks.
// At takeoff, hand control straight back to the recorded flight poses.
export function renderFrame(game, s, remainder) {
  if (!remainder) return s
  const t = s.t+remainder
  const sample = game.approachAt(s.phase,t)
  return sample ? {...s,...sample,t,total:s.total+remainder} : s
}

// Store exactly what happened on each 5 ms tick, including interrupted
// holds. A late input can rewind the input clock to an earlier tail without
// modifying a previous checkpoint. Waiting at the edge costs no frames.
export class PracticeDive extends Dive {
  reset() {
    super.reset()
    this.tail = null
  }
  step(dt) {
    if (this.phase !== 'ready' && !this.settled) {
      this.tail = {data:frame(this), previous:this.tail}
    }
    super.step(dt)
  }
  replay() {
    const frames = [frame(this)]
    for (let node=this.tail; node; node=node.previous) frames.push(node.data)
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
export function example(height, meter, clips) {
  const game = new PracticeDive({height}, meter, clips)
  const {shape, open, taps=[], back, charge=1} = routines[game.start.height]
  const arrow = back ? 'ArrowLeft' : 'ArrowRight'
  game.press(arrow)
  game.press('Space')
  game.release('Space')
  while (!game.settled) {
    if (game.charge >= charge) game.release(arrow)
    if (game.phase === 'load' || game.phase === 'push') {
      if (!game.lift && game.t >= game.bottomTime) game.press('Space')
      if (game.t > game.bottomTime+.065) game.release('Space')
    }
    if (game.phase === 'air') {
      const ms = Math.round(game.t*1000)
      if (!ms) game.press(shape)
      if (taps.includes(ms)) game.press('ArrowUp')
      if (taps.includes(ms-65)) game.release('ArrowUp')
      if (ms === open) game.release(shape)
    }
    game.step()
  }
  return game.replay()
}
