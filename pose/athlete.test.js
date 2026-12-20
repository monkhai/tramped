import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { createAthlete } from './athlete.js'
import { initial, limits } from './poses.js'

const rig = createAthlete()
const near = rig.sides.find(side => side.s === 1)
const far = rig.sides.find(side => side.s === -1)
const spine = ['hip', 'lumbar', 'middle', 'chest', 'neck', 'head']
const leg = ['thigh', 'knee', 'ankle', 'toe']
const arm = ['shoulder', 'elbow', 'wrist', 'hand']
const mirror = new Matrix4().makeScale(1, 1, -1)
const position = joint => new Vector3().setFromMatrixPosition(joint.matrixWorld)

function close(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-8, label + ': ' + actual + ' vs ' + expected)
}

function checkReflection() {
  for (const link of [...arm, ...leg]) {
    // Reflect the position and both coordinate frames. Comparing matrices
    // catches twists even when the next pivot lies exactly on the twist axis.
    const expected = new Matrix4().multiplyMatrices(mirror, near[link].matrixWorld).multiply(mirror)
    far[link].matrixWorld.elements.forEach((value, i) => close(value, expected.elements[i], link))
  }
}

for (const [link, end, bend, lateral, twist] of [
  ['thigh', 'knee', 'hip', 'hipSide', 'hipTwist'],
  ['knee', 'ankle', 'knee', 'kneeSide', 'kneeTwist'],
  ['ankle', 'toe', 'ankle', 'ankleSide', 'ankleTwist'],
  ['shoulder', 'elbow', 'shoulder', 'spread', 'shoulderTwist'],
  ['elbow', 'wrist', 'elbow', 'elbowSide', 'elbowTwist'],
  ['wrist', 'hand', 'wrist', 'wristSide', 'wristTwist']
]) {
  test(link + ' mirrors all three axes and carries the distal joint with it', () => {
    rig.applyPose({}, true)
    const pivot = position(near[link])
    const rest = position(near[end]).sub(pivot)
    const bendSign = link === 'knee' || link === 'ankle' ? -1 : 1
    for (const [key, axis] of [
      [bend, new Vector3(0, 0, bendSign)],
      [lateral, new Vector3(-1, 0, 0)],
      [twist, new Vector3(0, -1, 0)]
    ]) {
      rig.applyPose({ [key]: 20 }, true)
      checkReflection()
      close(position(near[link]).distanceTo(pivot), 0, key + ' fixed pivot')
      const orientation = new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(20))
      const actual = near[link].getWorldQuaternion(new Quaternion())
      close(Math.abs(actual.dot(orientation)), 1, key + ' rotation')
      const expected = rest.clone().applyQuaternion(orientation).add(pivot)
      close(position(near[end]).distanceTo(expected), 0, key + ' distal position')
      if (key === lateral) assert.ok(expected.z > rest.z + pivot.z, key + ' opens outward')
    }
  })
}

test('compound bends, lateral rotations and twists stay symmetric about the body', () => {
  rig.applyPose({
    ...initial.tuck, hipSide: 16, hipTwist: -13, kneeSide: -8, kneeTwist: 17,
    ankleSide: 12, ankleTwist: -33, spread: 24, shoulderTwist: 25,
    elbowSide: -14, elbowTwist: 12, wristSide: 9, wristTwist: -31
  })
  checkReflection()
})

test('the distance between each pair of pivots stays constant at every pose and angle limit', () => {
  rig.applyPose({}, true)
  const bones = []
  function record(joints, chain) {
    for (let i = 1; i < chain.length; i++) {
      const a = joints[chain[i - 1]], b = joints[chain[i]]
      const length = position(a).distanceTo(position(b))
      assert.ok(length > 0)
      bones.push({ a, b, length, label: chain.slice(i - 1, i + 1).join(' to ') })
    }
  }
  record(rig.joints, spine)
  for (const side of rig.sides) {
    record({ ...side, hip: rig.joints.hip }, ['hip', ...leg])
    record({ ...side, chest: rig.joints.chest }, ['chest', ...arm])
  }
  const extremes = [0, 1].map(i => Object.fromEntries(Object.entries(limits).map(([k, range]) => [k, range[i]])))
  for (const pose of [...Object.values(initial), ...extremes]) {
    rig.applyPose(pose, true)
    for (const { a, b, length, label } of bones) close(position(a).distanceTo(position(b)), length, label)
  }
})

test('each spine bend moves its descendants around its own center and leaves the legs alone', () => {
  const keys = ['lean', 'lumbar', 'middle', 'chest', 'neck']
  const axis = new Vector3(0, 0, 1)
  rig.applyPose({}, true)
  const baseline = Object.fromEntries(Object.entries(rig.joints).map(([name, joint]) => [name, position(joint)]))
  for (const [index, key] of keys.entries()) {
    const pivot = baseline[spine[index]]
    for (const degrees of [25, -15]) {
      rig.applyPose({ [key]: degrees }, true)
      for (const [name, point] of Object.entries(baseline)) {
        const expected = point.clone()
        if (spine.indexOf(name) > index || (arm.includes(name) && key !== 'neck')) {
          expected.sub(pivot).applyAxisAngle(axis, -MathUtils.degToRad(degrees)).add(pivot)
        }
        close(position(rig.joints[name]).distanceTo(expected), 0, key + ' affects ' + name)
      }
    }
  }
})
