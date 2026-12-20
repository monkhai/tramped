import test from 'node:test'
import assert from 'node:assert/strict'
import {Flight, bodyMeter, poses, tick} from './flight.js'

// Share the body measurement rig. Each simulation still owns its controls,
// clock and state, and uses the same pose-dependent moments as the game.
const inertia = bodyMeter()
const flight = options => new Flight(options, inertia)
const close = (a, b, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tolerance, `Expected ${b}, got ${a}`)

function until(f, condition) {
  for (let i = 0; i < 10 / tick; i++) {
    if (condition()) return
    f.step()
  }
  assert.fail(`Timed out at bounce ${f.count}, ${f.phase}, ${f.notice}`)
}

function airborne(count = 1, options) {
  const f = flight(options)
  f.press('Space')
  until(f, () => f.count === count && f.phase === 'air')
  return f
}

test('powered contacts build height, passive contacts lose height and settle', () => {
  const f = airborne()
  const initial = f.peak
  assert.ok(initial > 0)
  for (let i = 0; i < 4; i++) {
    const previous = f.peak
    until(f, () => f.phase === 'bed')
    close(f.incoming, previous)
    assert.ok(f.powered)
    until(f, () => f.phase === 'air')
    assert.ok(f.peak > previous)
  }
  f.release('Space')
  for (let i = 0; i < 40 && f.phase !== 'ready'; i++) {
    const previous = f.peak
    until(f, () => f.phase === 'bed')
    assert.equal(f.powered, false)
    until(f, () => f.phase !== 'bed')
    assert.ok(f.peak >= 0 && f.peak < previous)
  }
  assert.equal(f.phase, 'ready')
  close(f.h, 0)
  close(f.v, 0)
  assert.ok(airborne(1, {jump: 1.25}).peak > initial)
})

test('flight conserves vertical energy and the next contact compresses and releases the bed', () => {
  const f = airborne(3)
  const {v, peak} = f
  let top = 0, dip = 0
  until(f, () => {
    if (f.phase !== 'air') return true
    close(f.h / peak + (f.v / v) ** 2, 1)
    top = Math.max(top, f.h)
    return false
  })
  assert.equal(f.phase, 'bed')
  close(top, peak, 0.001)
  close(f.h, 0)
  until(f, () => {
    if (f.phase !== 'bed') return true
    assert.ok(f.depth >= 0 && f.depth <= f.bottom + 1e-9)
    dip = Math.max(dip, f.depth)
    return false
  })
  assert.ok(dip > 0)
  close(dip, f.bottom, 0.002)
  close(f.depth, 0)
})

test('a Space tap during descent expires, a tap on the bending bed adds power only once', () => {
  const f = airborne(2)
  f.release('Space')
  until(f, () => f.v < 0)
  f.press('Space')
  f.release('Space')
  until(f, () => f.phase === 'bed')
  assert.equal(f.powered, false)
  until(f, () => f.t >= f.duration / 3)
  const {peak, depth} = f
  f.press('Space')
  assert.ok(f.peak > peak)
  close(f.depth, depth)
  const powered = f.peak
  f.release('Space')
  f.press('Space')
  until(f, () => f.phase === 'air')
  close(f.peak, powered)
})

test('a batch and small updates agree across multiple auto jumps and focus changes', () => {
  for (const focus of [true, false]) {
    const options = {auto: true, speed: 0.8, focus}
    const batch = flight(options), small = flight(options)
    const n = Math.round(12 / tick)
    batch.advance(n * tick)
    for (let i = 0; i < n; i++) small.advance(tick)
    assert.ok(batch.count > 2)
    assert.equal(batch.phase, small.phase)
    assert.deepEqual(batch.pose, small.pose)
    for (const k of ['total', 't', 'count', 'buffer', 'h', 'v', 'peak', 'depth', 'duration']) {
      close(batch[k], small[k])
    }
  }
})

test('speed applies throughout, focus slows only contact and preserves takeoff', () => {
  const normal = flight({speed: 1})
  const slow = flight({speed: 0.5})
  const focused = flight({speed: 1, focus: true})
  for (const f of [normal, slow, focused]) {
    f.press('Space')
    f.advance(12 * tick)
    assert.equal(f.phase, 'bed')
  }
  assert.ok(focused.t > 0 && focused.t < normal.t)
  close(slow.t, normal.t / 2)
  for (const f of [normal, slow, focused]) {
    until(f, () => f.phase === 'air')
    f.advance(12 * tick)
  }
  close(focused.t, normal.t)
  close(focused.h, normal.h)
  close(focused.v, normal.v)
  close(slow.t, normal.t / 2)
  close(slow.peak, normal.peak)
})

function chargedJump(key = 'ArrowLeft', options, releaseEarly = false) {
  const f = airborne(2, options)
  f.press(key)
  until(f, () => f.v < 0 && f.phase === 'air')
  assert.ok(f.charge > 0)
  if (releaseEarly) f.release(key)
  until(f, () => f.phase === 'bed')
  if (!releaseEarly) f.release(key)
  until(f, () => f.phase === 'air')
  return f
}

test('release on descent discards the flip while release on the bed sets direction and power', () => {
  const early = chargedJump('ArrowLeft', {}, true)
  const left = chargedJump(), right = chargedJump('ArrowRight')
  const stronger = chargedJump('ArrowLeft', {flip: 1.25})
  for (const f of [early, left, right, stronger]) f.step()
  close(early.angle, 0)
  close(early.spin, 0)
  assert.ok(right.angle < 0 && left.angle > 0 && stronger.angle > left.angle)
  close(left.h, right.h)
  close(left.h, stronger.h)
})

test('folding speeds up the same charged flip without changing jump height', () => {
  const [straight, pike, tuck] = ['KeyF', 'KeyD', 'KeyS'].map(key => {
    const f = chargedJump()
    f.step()
    const openRate = f.rotation
    f.press(key)
    f.step()
    until(f, () => f.curve === null)
    assert.equal(f.phase, 'air')
    assert.ok(f.rotation > openRate)
    return f
  })
  for (const [name, f] of Object.entries({straight, pike, tuck})) {
    assert.deepEqual(f.pose, poses[name])
    close(f.peak, straight.peak)
    close(f.spin, straight.spin)
  }
  assert.ok(tuck.rotation > pike.rotation && pike.rotation > straight.rotation)
})

test('a charge held before jumping saturates, and clearing keys cancels it without triggering', () => {
  const f = flight()
  f.press('ArrowRight')
  until(f, () => f.charge >= 1)
  f.step()
  close(f.charge, 1)
  assert.equal(f.phase, 'ready')
  f.press('Space')
  f.clearKeys()
  close(f.charge, 0)
  until(f, () => f.phase === 'air')
  close(f.spin, 0)
})

test('one Up press requests one half twist, repeats are ignored and twist power affects rate', () => {
  const f = airborne(5), fast = airborne(5, {twist: 1.25})
  for (const state of [f, fast]) {
    state.press('ArrowUp')
    state.press('ArrowUp')
    state.step()
    close(state.yawGoal, Math.PI)
    close(state.spin, 0)
  }
  assert.ok(fast.yaw > f.yaw && f.yaw > 0)
  f.release('ArrowUp')
  f.press('ArrowUp')
  close(f.yawGoal, 2 * Math.PI)
  until(f, () => f.yaw >= f.yawGoal)
  close(f.yaw, 2 * Math.PI)
  close(f.angle, 0)
})

// Prescribe lean and position just before touchdown so landing and drift
// checks are independent of changes to flip power or charge timing.
function land(strictness, angle, x = 0) {
  const f = airborne(3, {strictness})
  until(f, () => f.t + tick >= f.duration)
  f.angle = angle
  f.x = x
  f.rotation = 1
  f.step()
  return f
}

test('landing after a full turn retains residual lean, strictness increases travel', () => {
  const lean = 0.15
  const assisted = land(0.1, 2 * Math.PI + lean)
  const strict = land(1, 2 * Math.PI + lean)
  const reverse = land(1, -lean)
  const offset = land(0.1, 0, 0.5)
  for (const f of [assisted, strict, reverse, offset]) {
    assert.equal(f.phase, 'bed')
    close(f.rotation, 0)
    until(f, () => f.phase === 'air')
  }
  assert.ok(strict.vx < assisted.vx && assisted.vx <= 0)
  assert.ok(reverse.vx > 0)
  assert.ok(offset.vx < 0)
})

test('a held tuck misses the landing, opening in time permits another bounce', () => {
  for (const open of [true, false]) {
    const f = airborne(5)
    f.press('KeyS')
    until(f, () => f.v < 0)
    assert.ok(f.pose.hip > 90)
    if (open) f.release('KeyS')
    until(f, () => f.phase !== 'air')
    assert.equal(f.phase, open ? 'bed' : 'miss')
  }
})

test('an inverted or off-bed landing stops play and R returns to center with settings intact', () => {
  for (const f of [land(1, Math.PI), land(1, 0, 4)]) {
    assert.equal(f.phase, 'miss')
    assert.ok(f.notice)
    f.advance(1)
    assert.equal(f.phase, 'miss')
    f.press('KeyR')
    assert.equal(f.phase, 'ready')
    assert.equal(f.settings.strictness, 1)
    assert.equal(f.keys.size, 0)
    for (const k of ['count', 'x', 'vx', 'h', 'v', 'angle', 'spin', 'yaw', 'yawGoal', 'charge', 'buffer']) {
      close(f[k], 0)
    }
    f.press('Space')
    until(f, () => f.phase === 'air')
    assert.equal(f.count, 1)
  }
})
