import test from 'node:test'
import assert from 'node:assert/strict'
import { createAthlete } from './athlete.js'
import { initial } from './poses.js'

const rig = createAthlete()
const body = rig.root.children.find(mesh => mesh.geometry?.attributes.bindPoint)
const { position, normal } = body.geometry.attributes
const raised = { ...initial.straight, shoulder: 180, elbow: 0, spread: -3 }

function greatestMotion(before) {
  const p = position.array
  let max = 0
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - before[i], y = p[i + 1] - before[i + 1], z = p[i + 2] - before[i + 2]
    max = Math.max(max, x * x + y * y + z * z)
  }
  return Math.sqrt(max)
}

test('the clavicles lift together, retain their length and reset on a low reach', () => {
  for (const shoulder of [0, 65, 125, 180, 65]) {
    rig.applyPose({ shoulder }, true)
    for (const side of rig.sides) {
      const { x, y, z } = side.shoulder.position
      assert.equal(x, 0)
      assert.ok(Math.abs(Math.hypot(y, z) - Math.hypot(.16, .188)) < 1e-10)
      if (shoulder <= 65) {
        assert.equal(y, .16)
        assert.equal(z, .188 * side.s)
      } else {
        assert.ok(y > .16 && z * side.s < .188)
      }
    }
  }
})

test('the skin follows the arm continuously through the entire overhead arc', () => {
  rig.applyPose({ ...raised, shoulder: 65 })
  for (let shoulder = 70; shoulder <= 225; shoulder += 5) {
    const before = position.array.slice()
    rig.applyPose({ ...raised, shoulder })
    // The fingertips travel about 66 mm in five degrees. A flipped
    // shoulder blend used to displace skin by over 230 mm at 180°.
    assert.ok(greatestMotion(before) < .075, 'skin jump at ' + shoulder + '°')
  }
  for (const extra of [{}, { chest: 19, chestTwist: 22, shoulderTwist: 25, spread: 12 }]) {
    for (const angle of [65, 125, 175, 180, 190]) {
      rig.applyPose({ ...raised, ...extra, shoulder: angle - .01 })
      const before = position.array.slice()
      rig.applyPose({ ...raised, ...extra, shoulder: angle + .01 })
      assert.ok(greatestMotion(before) < .0004, 'skin jump near ' + angle + '°')
    }
  }
})

test('scrubbing away from overhead restores every lower pose exactly', () => {
  for (const pose of [{}, ...Object.values(initial), { ...raised, shoulder: 65 }]) {
    rig.applyPose(pose)
    const p = position.array.slice(), n = normal.array.slice()
    rig.applyPose(raised)
    rig.applyPose(pose)
    assert.deepEqual(position.array, p)
    assert.deepEqual(normal.array, n)
  }
})
