import test from 'node:test'
import assert from 'node:assert/strict'
import { Flight, bodyMeter, poses, tick } from './flight.js'
import {puckWithStraightArms} from './puck.js'

import { twistRun, runSeconds } from './twist-routine.js'

const inertia = bodyMeter()

function replay(fps, speed = 1) {
  const state = new Flight({speed,legacyPuck:true}, inertia)
  const jumps = []
  function input(s) {
    assert.notEqual(s.phase, 'miss', s.notice)
    if (s.phase === 'air' && s.t === 0) {
      jumps.push({ start: s.total, yaw: s.yaw, taps: 0, overlap: 0, maxHip: 0 })
    }
    const jump = jumps.at(-1)
    if (s.phase === 'air') {
      if (s.t < .06) assert.ok(s.pose.shoulder > 175, 'Reach overhead on takeoff')
      jump.maxHip = Math.max(jump.maxHip, s.pose.hip)
      const change = Math.abs(s.yaw - jump.yaw)
      if (change > 0 && !s.twistPoseChange) {
        if (s.twistShape === 'puck') {
          assert.deepEqual(s.pose, poses.puck, 'Keep puck locked while turning')
        } else {
          assert.equal(s.twistShape, 'straight')
          for (const part of ['lean', 'lumbar', 'middle', 'chest', 'hip', 'knee']) {
            assert.equal(s.pose[part], 0, 'Finish opening before turning')
          }
        }
      }
      if (jump.taps === 2 && s.twist > .4 && s.twist < .6) {
        assert.ok(change > .01, 'A linked full twist should keep turning through halfway')
      }
      if (Math.abs(s.rotation) > 1 && change > .005) jump.overlap += tick
      jump.yaw = s.yaw
    }
    if (s.phase === 'bed' && s.t === 0 && s.count) {
      jump.end = s.total
      jump.turn = s.lastTurn
      jump.hip = s.pose.hip
      jump.knee = s.pose.knee
      jump.landing = s.lastLanding
    }
    const up = s.keys.has('ArrowUp')
    const held = s.heldShape
    twistRun(s)
    if (!up && s.keys.has('ArrowUp')) {
      jump.taps++
      if (s.count === 10 || s.count === 11) {
        const shape = s.count === 10 ? 'puck' : 'pike'
        const at = s.count === 10 ? .50 : .64
        assert.equal(held, shape)
        assert.deepEqual(s.pose, shape === 'puck' ? puckWithStraightArms : poses[shape], 'Reach the complete saved fold before tapping Up')
        assert.ok(s.t >= at - 1e-9 && s.t < at + tick)
      }
    }
    if (held && !s.heldShape) jump.releasedDuringTwist = s.twisting
  }
  // Include the last fractional frame, even at slow playback speeds.
  const seconds = runSeconds / speed
  for (let i = 0; i < Math.ceil(seconds * fps); i++) {
    state.advance(Math.min(1 / fps, seconds - i / fps), input)
  }
  assert.equal(state.keys.size, 0)
  assert.equal(state.phase, 'bed')
  return jumps
}

test('each Up tap adds a half turn and both twisting somersaults open for landing', () => {
  const jumps = replay(60)
  const flips = [0, 0, 0, 0, 0, 0, 1, -1, 1, 0, 0]
  assert.deepEqual(jumps.map(j => j.taps), [0, 1, 0, 2, 1, 1, 0, 1, 1, 1, 1])
  assert.deepEqual(jumps.map(j => j.landing.twistShape),
    ['', 'straight', '', 'straight', 'straight', 'straight', '', 'puck', 'puck', 'straight', 'straight'])
  for (const [i, jump] of jumps.entries()) {
    assert.ok(jump.end > jump.start)
    assert.ok(Math.abs(jump.hip) < .01 && Math.abs(jump.knee) < .01, 'Legs extended at touchdown')
    assert.ok(Math.abs(jump.turn - flips[i]) < .01, 'Finish within 3.6° of upright, jump '+(i+1)+' got '+jump.turn)
    assert.ok(jump.landing.ok)
    assert.equal(jump.landing.jump, i + 1)
    assert.equal(jump.landing.twist, jump.taps / 2)
  }
  assert.equal(jumps[4].landing.shape, 'puck')
  assert.equal(jumps[5].landing.shape, 'pike')
  assert.ok(jumps[5].maxHip > 95, 'Show a full pike before opening for the turn')
  assert.equal(jumps[6].landing.direction, 'front')
  for (const jump of jumps.slice(7, 9)) {
    assert.ok(jump.maxHip >= poses.puck.hip)
    assert.equal(jump.landing.direction, 'back')
    assert.ok(jump.overlap > .3, 'Twist and somersault must visibly overlap')
  }
  assert.deepEqual(jumps.slice(9).map(j => j.landing.shape), ['puck', 'pike'])
  assert.ok(jumps.slice(9).every(j => j.releasedDuringTwist))
})

test('twist run reproduces the same jumps at different frame rates and playback speeds', () => {
  const reference = replay(60)
  for (const fps of [24, 30, 144]) assert.deepEqual(replay(fps), reference)
  assert.deepEqual(replay(60, .73), reference)
})
