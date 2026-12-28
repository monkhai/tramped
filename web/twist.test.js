import test from 'node:test'
import assert from 'node:assert/strict'
import {Flight, bodyMeter, poses, tick} from './flight.js'
import {puckWithStraightArms} from './puck.js'


const inertia = bodyMeter()
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`)

// Watch the angle itself at 120 Hz. Checking only the "twisting" state
// would miss the terminal tick when the last fraction of the turn finishes.
function step(f) {
  const yaw = f.yaw
  f.step()
  if (f.yaw === yaw) return
  assert.equal(f.preparing, false)
  assert.ok(f.twistShape === 'straight' || f.twistShape === 'puck')
  if (f.twistPoseChange) return
  const goal = poses[f.twistShape]
  for (const k of ['hip', 'knee', 'ankle', 'lean', 'lumbar', 'middle', 'chest']) {
    assert.ok(Math.abs(f.pose[k] - goal[k]) < 1e-9,
      `${f.twistShape} yaw at ${f.t}s with ${k}=${f.pose[k]}, expected ${goal[k]}`)
  }
}

function until(f, ready) {
  for (let i = 0; i < 20 / tick; i++) {
    if (ready()) return
    step(f)
  }
  assert.fail(`Timed out on jump ${f.count}, ${f.phase}, ${f.notice}`)
}
function launch(options) {
  const f = new Flight({...options,legacyPuck:true}, inertia)
  f.press('Space')
  until(f, () => f.count === 6)
  return f
}
function tap(f, amount) {
  f.press('ArrowUp', amount)
  f.release('ArrowUp')
}

test('a first airborne quarter twist survives a half twist request that won’t fit', () => {
  const f = new Flight({twist: .75}, inertia)
  f.press('Space')
  until(f, () => f.phase === 'air')
  tap(f, .25)
  tap(f)
  assert.equal(f.twistGoal, .25)
  assert.equal(f.notice, 'Twist earlier')
  until(f, () => f.lastLanding)
  assert.ok(f.lastLanding.ok)
  assert.equal(f.lastLanding.twist, .25)
  near(f.yaw, Math.PI / 2)
})

test('a quarter twist from puck retains the puck fold with extended elbows', () => {
  const f = launch({})
  f.press('KeyA')
  until(f, () => f.pose === puckWithStraightArms)
  tap(f, .25)
  until(f, () => f.twist > 0)
  while (f.twist < .25) {
    assert.equal(f.twistShape, 'puck')
    assert.equal(f.pose.elbow, poses.straight.elbow)
    assert.equal(f.puckWeight, 0)
    step(f)
  }
  assert.equal(f.twist, .25)
})

test('upright turns ease in and out, fold the arms, and follow the power setting', () => {
  for (const twist of [0.5, 1, 1.6]) {
    const f = launch({twist})
    tap(f)
    const increments = []
    let elbow = 0
    until(f, () => {
      if (increments.length) assert.ok(f.yaw >= increments.at(-1))
      increments.push(f.yaw)
      elbow = Math.max(elbow, f.pose.elbow)
      return !f.twisting
    })
    const rates = increments.slice(1).map((v, i) => v - increments[i])
    const fastest = Math.max(...rates)
    assert.ok(rates[0] < fastest / 10 && rates.at(-1) < fastest / 10)
    assert.ok(elbow > 90 && f.pose.elbow < 10)
    near(f.t, .46 / twist, tick)
    near(f.twist, .5)
    near(f.yaw, Math.PI)
  }
})

test('a tucked or piked athlete opens before any yaw, then resumes the hold', () => {
  for (const [key, held, turn] of [['KeyS', 'tuck', 'straight'], ['KeyD', 'pike', 'straight']]) {
    const f = launch({jump: 1.4, twist: 1.6})
    f.press(key)
    until(f, () => f.pose.hip === poses[held].hip && !f.curve)
    tap(f)
    assert.ok(f.preparing && !f.twisting)
    step(f)
    near(f.yaw, 0)
    assert.ok(f.pose.hip < poses[held].hip && f.pose.hip > poses[turn].hip)
    until(f, () => !f.preparing && !f.twisting)
    near(f.twist, .5)
    assert.equal(f.twistShape, turn)
    until(f, () => f.phase !== 'air' || f.pose.hip === poses[held].hip)
    assert.equal(f.phase, 'air')
    assert.deepEqual(f.pose, poses[held])
  }
})

test('a new fold waits through a straight turn and only starts if the key is still down', () => {
  for (const key of ['KeyS', 'KeyD']) for (const release of [false, true]) {
    const f = launch()
    tap(f)
    until(f, () => f.twist > .05)
    f.press(key)
    until(f, () => f.twist > .3)
    if (release) f.release(key)
    until(f, () => !f.twisting)
    assert.equal(f.twistShape, 'straight')
    near(f.pose.hip, 0)
    until(f, () => f.t > 1.05)
    const goal = release ? poses.straight : key === 'KeyS' ? poses.tuck : poses.pike
    near(f.pose.hip, goal.hip)
    near(f.pose.knee, goal.knee)
  }
})

test('a second tap while preparing links both halves and releasing A opens during yaw', () => {
  const f = launch({jump: 1.4})
  f.press('KeyA')
  tap(f)
  step(f)
  assert.ok(f.preparing)
  tap(f)
  assert.equal(f.twistGoal, 1)
  until(f, () => f.twist > .1)
  f.release('KeyA')
  until(f, () => !f.twisting)
  near(f.twist, 1)
  assert.equal(f.twistShape, 'straight')
  near(f.pose.hip, 0)
  until(f, () => f.phase !== 'air')
  assert.ok(f.lastLanding.ok)
  assert.equal(f.lastLanding.twistShape, 'straight')
  near(f.pose.hip, 0)
})

test('a second puck tap must leave room to open for landing even if the turn itself fits', () => {
  const f = launch()
  f.press('KeyA')
  tap(f)
  assert.ok(f.turns[0].end + f.turns[0].cruise < f.duration)
  tap(f)
  assert.equal(f.twistGoal, .5)
  assert.equal(f.notice, 'Twist earlier')
  until(f, () => f.twist > .1)
  f.release('KeyA')
  until(f, () => f.phase !== 'air')
  assert.ok(f.lastLanding.ok)
  assert.equal(f.lastLanding.twist, .5)
  near(f.pose.hip, 0)
})

test('releasing A opens during a linked turn and pike resumes afterward', () => {
  const f = launch({jump: 1.4, twist: 1.6})
  f.press('KeyA')
  tap(f)
  until(f, () => f.twist > .42)
  f.release('KeyA')
  f.press('KeyD')
  tap(f)
  assert.equal(f.twistQueued, 1)
  until(f, () => !f.preparing && !f.twisting)
  assert.equal(f.twistShape, 'straight')
  near(f.twist, 1)
  near(f.pose.hip, 0)
  until(f, () => f.phase !== 'air' || f.pose.hip === poses.pike.hip)
  assert.deepEqual(f.pose, poses.pike)
})

test('interrupted folds never leak into yaw, including the first and last moving tick', () => {
  for (const key of ['KeyS', 'KeyD']) for (const frames of [1, 12, 13, 24, 60]) {
    const f = launch({twist: 1.6})
    f.press(key)
    for (let n = 0; n < frames; n++) step(f)
    if (key === 'KeyS') f.release(key)
    const shape = 'straight'
    tap(f)
    until(f, () => !f.preparing && !f.twisting)
    near(f.twist, .5)
    assert.equal(f.twistShape, shape)
    const shoulder = f.pose.shoulder
    step(f)
    assert.ok(Math.abs(f.pose.shoulder - shoulder) < 15, 'Arm snapped after interrupted fold')
  }
})

test('late taps that only leave time for yaw cannot skip the shape change or leak into the next jump', () => {
  for (const key of ['KeyS', 'KeyD']) {
    const f = launch()
    f.press(key)
    until(f, () => f.duration - f.t < .55)
    assert.ok(f.pose.hip > 90)
    tap(f)
    assert.ok(f.notice && !f.preparing && !f.twisting)
    near(f.twistGoal, 0)
    f.release(key)
    until(f, () => f.count === 7)
    assert.equal(f.lastLanding.twist, 0)
    assert.equal(f.twistQueued, 0)
    near(f.yaw, 0)
  }
})

test('paired taps chain through the halfway point without a pause or second arm swing', () => {
  const f = launch()
  tap(f)
  until(f, () => f.t > .1)
  tap(f)
  assert.equal(f.twistQueued, 1)
  until(f, () => f.twist >= .5)
  const half = f.twist
  assert.equal(f.twistQueued, 0)
  assert.ok(f.twisting && f.pose.elbow > 90)
  step(f)
  assert.ok(f.twist > half + tick)
  until(f, () => f.phase === 'bed')
  assert.equal(f.lastLanding.twist, 1)
  assert.equal(f.lastLanding.facing, 'right')
  near(f.yaw, 2 * Math.PI)
})

test('a tap during braking starts a separate turn and a changed power cannot strand it', () => {
  const f = launch()
  tap(f)
  until(f, () => f.t >= .4)
  tap(f)
  f.settings.twist = .5
  assert.equal(f.twistQueued, 1)
  until(f, () => f.phase !== 'air')
  assert.equal(f.lastLanding.ok, true)
  assert.equal(f.lastLanding.twist, 1)
  assert.equal(f.twisting, false)
})

test('only taps within the airborne timing window affect a jump', () => {
  const f = new Flight({}, inertia)
  tap(f)
  f.press('Space')
  tap(f)
  assert.equal(f.twistQueued, 0)
  assert.equal(f.twisting, false)
  until(f, () => f.phase === 'air')
  assert.equal(f.twistGoal, 0)
  tap(f)
  assert.equal(f.twistGoal, .5)
  until(f, () => f.phase === 'bed')
  const result = f.lastLanding
  assert.ok(Object.isFrozen(result) && result.ok)
  assert.equal(result.twist, .5)
  assert.equal(result.facing, 'left')
  assert.equal(f.twistQueued, 0)
  until(f, () => f.phase === 'air' && f.duration - f.t < .1)
  assert.equal(f.lastLanding, result)
  assert.equal(f.notice, '')
  tap(f)
  assert.ok(f.notice)
  assert.equal(f.twistGoal, 0)
  until(f, () => f.count === 3 && f.v < 0)
  assert.equal(f.lastLanding.twist, 0)
  assert.equal(f.facing, 'left')
  near(f.yaw, Math.PI)
  near(f.yawGoal, f.yaw)
})

test('a missed twist combination records takeoff direction and actual shape until reset', () => {
  for (const faceLeft of [true, false]) {
    const f = launch()
    if (faceLeft) tap(f)
    f.press('ArrowLeft')
    until(f, () => f.phase === 'bed')
    f.release('ArrowLeft')
    f.press('KeyS')
    until(f, () => f.phase === 'air')
    tap(f)
    const peak = f.peak
    until(f, () => f.phase !== 'air')
    const landing = f.lastLanding
    assert.equal(f.phase, 'miss')
    assert.ok(!landing.ok && landing.reason === f.notice)
    assert.equal(landing.shape, 'tuck')
    assert.equal(landing.peak, peak)
    assert.equal(landing.direction, faceLeft ? 'front' : 'back')
    assert.equal(landing.facing, faceLeft ? 'right' : 'left')
    assert.equal(landing.twist, .5)
    assert.ok(f.lastTurn > 0)
    near(landing.flip, f.lastTurn)
    step(f)
    assert.equal(f.lastLanding, landing)
    f.press('KeyR')
    assert.equal(f.lastLanding, null)
    assert.equal(f.facing, 'right')
    assert.equal(f.twistGoal, 0)
  }
})

test('holding A sets puck without a twist and releasing it opens for landing', () => {
  const f = launch()
  f.press('KeyA')
  until(f, () => f.pose === puckWithStraightArms)
  assert.equal(f.puckWeight, 0)
  for (let i = 0; i < 8; i++) step(f)
  f.release('KeyA')
  until(f, () => f.phase !== 'air')
  assert.equal(f.lastLanding.ok, true)
  assert.equal(f.lastLanding.shape, 'puck')
  assert.equal(f.lastLanding.twist, 0)
})

test('a half twist bends the puck arms and returns them down while A stays held', () => {
  const f = launch({jump: 1.4})
  f.press('KeyA')
  until(f, () => f.pose === puckWithStraightArms)
  tap(f)
  until(f, () => f.twist > 0)
  assert.deepEqual(f.pose, poses.puck)
  assert.equal(f.puckWeight, 1)
  until(f, () => f.pose === puckWithStraightArms)
  assert.equal(f.twist, .5)
  assert.equal(f.puckWeight, 0)
})

test('A can switch a moving twist from puck to straight and back without a pause', () => {
  const f = launch({jump: 1.4})
  f.press('KeyA')
  tap(f)
  tap(f)
  until(f, () => f.twist > .1)
  for (const held of [false, true]) {
    if (held) f.press('KeyA')
    else f.release('KeyA')
    const goal = held ? poses.puck : poses.straight
    for (let i = 0; i < 13; i++) {
      const {pose, yaw} = f
      step(f)
      assert.ok(f.yaw > yaw)
      assert.ok(Math.abs(f.pose.hip - pose.hip) < 15)
    }
    assert.equal(f.pose.hip, goal.hip)
    assert.equal(f.pose.knee, goal.knee)
  }
})
