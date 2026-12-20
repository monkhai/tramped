import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {initial} from '../../pose/poses.js'
import {ids, makeClip, sample, takeoffPose} from '../../transition/motion.js'
import {measure, makeInertiaTable} from './anatomy.js'

const rig = createAthlete()
const at = pose => {
  rig.applyPose(pose, true)
  return measure(rig)
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10,
  `Expected ${expected}, got ${actual}`)

test('arms overhead raise the center and the flip moment, folding reduces it', () => {
  const straight = at(initial.straight)
  const takeoff = at(takeoffPose(initial.straight))
  const tuck = at(initial.tuck), pike = at(initial.pike)
  for (const pose of [straight, takeoff, tuck, pike]) {
    assert.ok(pose.center.isVector3)
    close(pose.center.z, 0)
  }
  assert.ok(takeoff.center.y > straight.center.y)
  assert.ok(takeoff.inertia > straight.inertia)
  assert.ok(straight.inertia > pike.inertia && pike.inertia > tuck.inertia)
  close(takeoff.minY, straight.minY)
  close(takeoff.footX, straight.footX)
})

test('the inertia table reads the supplied angles and normalizes by that straight', () => {
  const poses = structuredClone(initial)
  poses.straight.shoulder = 57
  poses.straight.ankle = 49
  poses.pike.hip = 90
  poses.tuck.knee = 100
  const before = structuredClone(poses)
  const table = makeInertiaTable(poses)
  assert.deepEqual(poses, before)
  assert.equal(table.straight, 1)
  const base = at(poses.straight).inertia
  for (const [name, pose] of Object.entries({...poses, takeoff: takeoffPose(poses.straight)})) {
    close(table[name], at(pose).inertia / base)
  }
})

test('the center follows rigid motion while inertia about its Z axis is invariant', () => {
  const model = createAthlete()
  const pose = {...initial.tuck, spread: 72, leanSide: 13, chestTwist: 30}
  model.applyPose(pose, true)
  const original = measure(model)
  model.root.position.set(-3, 8, 11)
  model.root.rotation.z = 1.35
  model.applyPose(pose)
  const moved = measure(model)
  const expected = original.center.clone().applyMatrix4(model.root.matrixWorld)
  close(moved.center.distanceTo(expected), 0)
  close(moved.inertia, original.inertia)
})

test('sole height follows the lower sock through heel, flat and toe contacts', () => {
  const results = []
  for (const pose of [{ankle:-10}, {}, {ankle:12}, initial.straight,
    {...initial.tuck, leanSide:14, ankleTwist:9}]) {
    const result = at(pose)
    const points = []
    for (const {ankle} of rig.sides) ankle.traverse(mesh => {
      if (!mesh.isMesh) return
      const p = mesh.geometry.attributes.position
      for (let i = 0; i < p.count; i++) {
        points.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld))
      }
    })
    const bottom = Math.min(...points.map(p => p.y))
    close(result.minY, bottom)
    const patch = points.filter(p => p.y - bottom < .002).map(p => p.x)
    assert.ok(result.footX >= Math.min(...patch) && result.footX <= Math.max(...patch))
    results.push(result)
  }
  const [heel, flat, ball, pointed] = results
  assert.ok(heel.footX < 0 && flat.footX > 0 && ball.footX > flat.footX)
  assert.ok(pointed.minY < flat.minY)
  assert.ok(Math.abs(at({ankle:-.001}).footX - at({ankle:.001}).footX) < .001)
})

test('fractional samples stay continuous through every airborne transition', () => {
  for (const id of ids) {
    const clip = makeClip(id, initial)
    for (let t = 0; t <= clip.frames; t += .5) {
      const a = at(sample(clip, t - .00001))
      const b = at(sample(clip, t + .00001))
      assert.ok(a.inertia > 0 && Math.abs(a.inertia - b.inertia) < .00001, id)
      assert.ok(a.center.distanceTo(b.center) < .00001, id)
      assert.ok(Math.abs(a.minY - b.minY) < .00001, id)
      assert.ok(Math.abs(a.footX - b.footX) < .001, id)
    }
  }
})
