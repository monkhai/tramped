import test from 'node:test'
import assert from 'node:assert/strict'
import { Flight, poses, tick } from './flight.js'
import { fullFull, settings, jumpNumber } from './full-full.js'
import { Score } from './score.js'

test('full in, full out turns once per back somersault in puck and lands fully open', () => {
  const s = new Flight({...settings,legacyPuck:true})
  const tau = Math.PI * 2
  let taps = 0, midpoint
  for (let n = 0; n < 45 / tick && s.lastLanding?.jump !== jumpNumber; n++) {
    const { angle, yaw } = s
    const pressed = s.keys.has('ArrowUp')
    fullFull(s)
    if (!pressed && s.keys.has('ArrowUp')) taps++
    s.step()
    assert.notEqual(s.phase, 'miss', s.notice)
    if (s.count < jumpNumber) continue
    if (s.phase === 'air' && s.t === 0) assert.deepEqual(s.pose, poses.takeoff)
    if (s.yaw !== yaw) {
      assert.ok(s.yaw > yaw)
      assert.deepEqual(s.pose, poses.puck)
      assert.ok(s.angle > angle)
    }
    if (angle < tau && s.angle >= tau) {
      // Interpolate within the 120 Hz step that crosses one somersault.
      const fraction = (tau - angle) / (s.angle - angle)
      midpoint = (yaw + fraction * (s.yaw - yaw)) / tau
    }
  }
  assert.equal(taps, 4)
  assert.ok(Math.abs(midpoint - 1) * 360 < .1, 'First twist completes with first somersault')
  const landing = s.lastLanding
  assert.equal(landing.jump, jumpNumber)
  assert.ok(landing.ok)
  assert.equal(landing.direction, 'back')
  assert.equal(landing.twistShape, 'puck')
  assert.equal(landing.twist, 2)
  assert.deepEqual(new Score({storage:null}).land(landing), {label:'Full full puck',difficulty:15})
  assert.ok(Math.abs(landing.flip - 2) * 360 < 1)
  assert.deepEqual(s.pose, poses.straight)
  assert.equal(s.keys.size, 0)
})
