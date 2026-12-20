import test from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { createAthlete } from './athlete.js'
import { createDrag } from './drag.js'
import { initial, limits, valid } from './poses.js'

const athlete = createAthlete()

// Exercise real pivots and cameras without a browser or a WebGL context.
function projector(x, y, z) {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  camera.position.set(x, y, z)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  return pose => {
    athlete.applyPose(pose, true)
    const points = {}
    for (const [key, joint] of Object.entries(athlete.joints)) {
      const p = new Vector3().setFromMatrixPosition(joint.matrixWorld).project(camera)
      points[key] = { x: 300 * (1 + p.x), y: 300 * (1 - p.y) }
    }
    return points
  }
}

const side = projector(0, 0, 3)
const oblique = projector(2, 1, -2)
const front = projector(3, 0, 0)

for (const [key, angles] of [
  ['ankle', { hip: 95, knee: 127 }], ['wrist', { shoulder: 21, elbow: 118 }],
  ['lumbar', { lean: 40 }], ['middle', { lumbar: 24 }],
  ['chest', { middle: 20 }], ['shoulder', { chest: 30 }],
  ['neck', { lumbar: 17, chest: 24 }], ['head', { neck: -21 }],
  ['elbow', { shoulder: 78 }], ['hand', { wrist: -18 }],
  ['knee', { hip: 93 }], ['toe', { ankle: -12 }]
]) {
  test('drag ' + key + ' without moving unrelated joints', () => {
    const pose = Object.freeze({ ...initial.straight })
    for (const project of [side, oblique]) {
      let calls = 0
      const drag = createDrag({ key, pose, project: p => { calls++; return project(p) }, limits })
      const target = project({ ...pose, ...angles })[key]
      const result = drag(target.x, target.y)
      const actual = project(result)[key]
      assert.ok(Math.hypot(actual.x - target.x, actual.y - target.y) < 0.5, JSON.stringify(result))
      assert.ok(calls <= 36)
      for (const k in pose) if (!(k in angles)) assert.equal(result[k], pose[k])
    }
  })
}

for (const [key, primary, secondary] of [
  ['elbow', 'spread'], ['wrist', 'spread', 'elbowSide'], ['hand', 'wristSide'],
  ['knee', 'hipSide'], ['ankle', 'hipSide', 'kneeSide'], ['toe', 'ankleSide']
]) {
  test('front drag of ' + key + ' adjusts only lateral angles', () => {
    const pose = Object.freeze({ ...initial.straight })
    const drag = createDrag({ key, pose, project: front, limits, frontal: true })
    const start = front(pose)[key]
    const target = front({ ...pose, [primary]: Math.min(14, limits[primary][1]) })[key]
    assert.ok(Math.abs(start.x - target.x) > 1, 'target must move sideways')
    const result = drag(target.x, target.y)
    const actual = front(result)[key]
    assert.ok(valid(result))
    assert.ok(result[primary] > pose[primary])
    assert.ok(Math.hypot(actual.x - target.x, actual.y - target.y) < 0.5, JSON.stringify(result))
    for (const k in pose) if (k !== primary && k !== secondary) assert.equal(result[k], pose[k])
  })
}

test('dragging the hip does not translate or rotate the body', () => {
  const pose = initial.tuck
  const drag = createDrag({ key: 'hip', pose, project: front, limits, frontal: true })
  assert.deepEqual(drag(0, 0), pose)
})

test('pulling a straight limb outward follows its arc without a sideways kink', () => {
  for (const [key, primary, secondary] of [['wrist', 'spread', 'elbowSide'], ['ankle', 'hipSide', 'kneeSide']]) {
    const pose = initial.straight
    const drag = createDrag({ key, pose, project: front, limits, frontal: true })
    const start = front(pose)[key]
    const direction = Math.sign(front({ ...pose, [primary]: 15 })[key].x - start.x)
    let previous = pose[primary]
    for (const distance of [15, 40, 75, 125]) {
      const p = drag(start.x + direction * distance, start.y)
      assert.ok(valid(p))
      assert.ok(p[primary] > previous)
      assert.ok(Math.abs(p[secondary]) < 5, JSON.stringify(p))
      previous = p[primary]
    }
  }
})

test('bend a straight leg directly inward, then drag beyond reach and back', () => {
  const pose = { ...initial.straight, hip: 0, knee: 0 }
  const drag = createDrag({ key: 'ankle', pose, project: side, limits })
  const { x, y } = side(pose).ankle
  for (const distance of [0, 2, 30, 90, 144, 90, 30, 0, -55, 1]) {
    const p = drag(x, y - distance)
    const foot = side(p).ankle
    assert.ok(valid(p))
    assert.ok(Math.hypot(foot.x - x, foot.y - y + Math.max(0, distance)) < 0.5, JSON.stringify(p))
  }
})

test('a small upward drag bends a knee handle viewed head-on', () => {
  const project = front
  const pose = { ...initial.straight, hip: 0 }
  const drag = createDrag({ key: 'knee', pose, project, limits })
  const { x, y } = project(pose).knee
  const result = drag(x, y - 2)
  assert.ok(Math.abs(project(result).knee.y - (y - 2)) < 0.5)
})

test('keep a tight tuck and pike responsive through small wrist and ankle adjustments', () => {
  for (const pose of [initial.tuck, initial.pike]) {
    for (const [key, a, b] of [['wrist', 'shoulder', 'elbow'], ['ankle', 'hip', 'knee']]) {
      const drag = createDrag({ key, pose, project: oblique, limits })
      for (const delta of [2, 5, 9, 7, 3, 0]) {
        const target = oblique({ ...pose, [a]: pose[a] + delta, [b]: pose[b] + delta / 2 })[key]
        const adjusted = drag(target.x, target.y)
        assert.ok(valid(adjusted))
        const actual = oblique(adjusted)[key]
        assert.ok(Math.hypot(actual.x - target.x, actual.y - target.y) < 0.5)
      }
    }
  }
})
