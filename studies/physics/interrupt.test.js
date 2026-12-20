import test from 'node:test'
import assert from 'node:assert/strict'
import {Flight, poses, tick} from './flight.js'
import {fps, sample} from '../../transition/motion.js'

function beginFold(key, ticks) {
  const flight = new Flight({}, () => 1)
  flight.press('Space')
  while (flight.count < 6) flight.step()
  flight.press(key)
  for (let i = 0; i < ticks; i++) flight.step()
  return flight
}

for (const [key, shape] of [['KeyS', 'tuck'], ['KeyD', 'pike']]) {
  test('releasing a partial ' + shape + ' opens directly from the current pose', () => {
    // Include the first few ticks, before the hips have started to bend.
    const takeoff = beginFold(key, 0).clips['takeoff-' + shape]
    for (let ticks = 1; ticks < Math.round(takeoff.frames / fps / tick); ticks++) {
      const f = beginFold(key, ticks)
      assert.ok(f.curve)
      const clip = f.clips[shape + '-straight']
      f.release(key)
      for (let i = 0; i < Math.round(clip.frames / fps / tick); i++) {
        const before = f.pose
        f.step()
        for (const [joint, goal] of Object.entries(poses.straight)) {
          assert.ok(Math.abs(f.pose[joint] - goal) <= Math.abs(before[joint] - goal) + 1e-9,
            joint + ' reversed after releasing ' + shape + ' at tick ' + ticks)
        }
      }
      assert.deepEqual(f.pose, poses.straight)
    }
  })

  test('a complete ' + shape + ' keeps its authored opening curve', () => {
    const f = beginFold(key, 66)
    assert.deepEqual(f.pose, poses[shape])
    const clip = f.clips[shape + '-straight']
    f.release(key)
    for (let time = tick; time <= clip.frames / fps; time += tick) {
      f.step()
      assert.deepEqual(f.pose, sample(clip, time * fps))
    }
  })
}
