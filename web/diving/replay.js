import {Dive} from './dive.js'

export function frame(g) {
  const {phase, start, pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    twist, impact, hand, charge, armed, keys} = g
  return {phase, start, pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    twist, impact, hand, charge, armed, keys:new Set(keys)}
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
  1:   {shape:'KeyD', open:480},
  3:   {shape:'KeyS', open:800},
  5:   {shape:'KeyA', open:580, half:280, back:true},
  7.5: {shape:'KeyD', open:1230, half:450},
  10:  {shape:'KeyS', open:1470, half:450}
}
export function example(height, meter, clips) {
  const game = new PracticeDive({height}, meter, clips)
  const {shape, open, half, back} = routines[game.start.height]
  const arrow = back ? 'ArrowLeft' : 'ArrowRight'
  game.press(arrow)
  game.press('Space')
  while (!game.settled) {
    if (game.phase === 'air') {
      const ms = Math.round(game.t*1000)
      if (!ms) {
        game.release(arrow)
        game.press(shape)
      }
      if (ms === half) game.press('ArrowUp')
      if (ms === half + 65) game.release('ArrowUp')
      if (ms === open) game.release(shape)
    }
    game.step()
  }
  return game.replay()
}
