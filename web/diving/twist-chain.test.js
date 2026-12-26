import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {poses} from '../flight.js'
import {Dive} from './dive.js'
import {lock} from './test-input.js'

const clips = session(poses, await savedClips()).clips

function launch() {
  const dive = new Dive({height:10, speed:1}, undefined, clips)
  lock(dive)
  while (dive.phase !== 'air' && dive.total < 3) dive.step()
  assert.equal(dive.phase, 'air')
  return dive
}

function tap(dive, amount) {
  dive.press('ArrowUp', amount)
  dive.release('ArrowUp')
}

function stepBounded(dive) {
  const before = dive.twist
  const max = dive.stepSize / (2 * dive.turns[0].cruise)
  dive.step()
  const delta = dive.twist - before
  assert.ok(delta >= -1e-9 && delta <= max + 1e-9,
    `Yaw advanced ${delta * 360}° at ${dive.t}s (limit ${max * 360}°)`)
  return delta
}

for (const [amount, lateTick] of [[.5, 57], [.25, 42]]) {
  test(`a late ${amount}-turn tap resumes smoothly and completes both turns`, () => {
    const dive = launch()
    tap(dive, amount)
    for (let i = 1; i < lateTick; i++) stepBounded(dive)
    const braking = stepBounded(dive)
    const before = dive.twist
    const {end, ramp} = dive.turns[0]
    const left = end - dive.t
    assert.ok(left > 0 && left < ramp)
    tap(dive, amount)
    assert.equal(dive.twist, before)
    assert.equal(dive.turns.length, 1)
    const resumed = stepBounded(dive)
    assert.ok(resumed > 0 && resumed < dive.stepSize / (2 * dive.turns[0].cruise))
    assert.ok(Math.abs(resumed - braking) < 1e-9)
    while (dive.turns.length) stepBounded(dive)
    assert.equal(dive.twist, 2 * amount)
  })
}

test('an early half-turn tap keeps the original cruise and duration', () => {
  const dive = launch()
  tap(dive, .5)
  for (let i = 0; i < 40; i++) stepBounded(dive)
  const {end, cruise} = dive.turns[0]
  tap(dive, .5)
  assert.equal(dive.turns.length, 1)
  assert.equal(dive.turns[0].end, end + cruise)
  assert.ok(Math.abs(stepBounded(dive) - dive.stepSize / (2 * cruise)) < 1e-9)
  while (dive.turns.length) stepBounded(dive)
  assert.equal(dive.twist, 1)
})

test('a late change of arm position starts a separate turn after the original brake', () => {
  for (const [first, next, tick] of [[.5, .25, 57], [.25, .5, 42]]) {
    const dive = launch()
    tap(dive, first)
    for (let i = 0; i < tick; i++) stepBounded(dive)
    const {end, ramp} = dive.turns[0]
    assert.ok(end > dive.t && end - dive.t < ramp)
    tap(dive, next)
    assert.equal(dive.turns.length, 2)
    assert.equal(dive.turns[0].end, end)
    assert.equal(dive.turns[1].from, first)
    assert.ok(dive.turns[1].start > end)
    while (dive.turns.length === 2) stepBounded(dive)
    assert.equal(dive.twist, first)
    while (dive.turns.length) stepBounded(dive)
    assert.equal(dive.twist, first + next)
  }
})
