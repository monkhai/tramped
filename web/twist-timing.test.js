import test from 'node:test'
import assert from 'node:assert/strict'
import { Flight, bodyMeter, poses, tick } from './flight.js'

const inertia = bodyMeter()
function launch(jump, key) {
  const f = new Flight({legacyPuck:true}, inertia)
  f.press('Space')
  while (f.count < jump && f.total < 30) f.step()
  assert.equal(f.count, jump)
  if (key) f.press(key)
  return f
}

function tap(f) {
  f.press('ArrowUp')
  f.release('ArrowUp')
  return f.turns[0]
}

test('the accepted half twist window never closes and reopens during the first twelve jumps', () => {
  for (let jump = 1; jump <= 12; jump++) {
    for (const [key, start] of [['KeyS', 0], ['KeyS', 37], ['KeyD', 0]]) {
      const f = launch(jump)
      let closed = false, previousStart = 0
      for (let i = 0; f.phase === 'air'; i++, f.step()) {
        if (i < start) continue
        if (i === start) f.press(key)
        if (key === 'KeyD' && i === 65) f.release(key)
        // Ask for a turn on a copy so the next tick still follows the
        // original tuck or pike clip, independent of all earlier requests.
        const copy = Object.assign(new Flight({legacyPuck:true}, inertia), f, {keys:new Set(f.keys), turns:[]})
        const turn = tap(copy)
        if (!turn) {
          closed = true
          continue
        }
        const where = `jump ${jump}, ${key} from ${start}, step ${i}`
        assert.ok(!closed, 'A later tap was accepted after a rejection at ' + where)
        assert.ok(turn.start >= previousStart - 1e-9, 'A later tap moved yaw earlier at ' + where)
        previousStart = turn.start
      }
    }
  }
})

test('both sides of the former timing gaps complete the requested turn and land', () => {
  for (const [jump, key, taps, shape] of [
    [6, 'KeyA', [37, 38, 39], 'puck'],
    [9, 'KeyD', [108, 109, 110], 'straight']
  ]) {
    for (const at of taps) {
      const f = launch(jump, key)
      for (let i = 0; i < at; i++) {
        if (key === 'KeyD' && i === 65) f.release(key)
        f.step()
      }
      const turn = tap(f)
      assert.equal(turn?.shape, shape)
      if (at === 108) assert.ok(turn.delay > 0 && turn.delay <= tick)
      if(shape!=='puck')f.release(key)
      while (f.phase === 'air') {
        const before = f.yaw
        if(shape==='puck'&&!f.turns.length)f.release(key)
        f.step()
        if (f.yaw === before) continue
        assert.ok(f.t >= turn.start || f.phase === 'bed')
        for (const joint of ['hip','knee','ankle','lean','lumbar','middle','chest']) {
          assert.equal(f.pose[joint], poses[shape][joint])
        }
      }
      assert.ok(f.lastLanding.ok)
      assert.equal(f.lastLanding.twist, .5)
    }
  }
})

test('full poses retain their timing and an almost straight body can twist without an arm snap', () => {
  for (const [key, steps, delay] of [['KeyA', 0, .32], ['KeyA', 62, .17], ['KeyS', 62, .24], ['KeyD', 65, .24]]) {
    const f = launch(9, key)
    for (let i = 0; i < steps; i++) f.step()
    assert.ok(Math.abs(tap(f).delay - delay) < 1e-9)
  }
  const f = launch(9, 'KeyD')
  for (let i = 0; i < 13; i++) f.step()
  assert.ok(f.pose.hip > 0 && f.pose.hip < .1)
  const shoulder = f.pose.shoulder
  assert.ok(tap(f).delay < tick)
  f.step()
  assert.ok(f.yaw > 0)
  assert.equal(f.pose.hip, 0)
  assert.ok(Math.abs(shoulder - f.pose.shoulder) < 10)
})
