import assert from 'node:assert/strict'
import {leanPeriod, normalAngle} from './takeoff.js'

// Start every physics fixture through the same two presses as a player.
// Step in simulation ticks so this also works at a changed playback speed.
export function lock(g, degrees=normalAngle(g.start), hold=false) {
  g.press('Space')
  g.release('Space')
  assert.equal(g.phase,'lean')
  while (g.takeoffAngle !== degrees && g.t < leanPeriod) g.step()
  assert.equal(g.takeoffAngle,degrees)
  g.press('Space')
  if (!hold) g.release('Space')
  assert.equal(g.phase,g.start.spring ? 'walk' : 'push')
  assert.equal(g.lift,null)
}
