import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera, Vector3} from 'three'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {poses, bodyMeter} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {releaseTick} from '../release-flight.js'
import {boardMotion, flex, freeBoard, hopSpeed, starts, startAt} from './takeoff.js'
import {contactPoint} from './entry.js'
import {PracticeDive, example} from './replay.js'
import {focus, views} from './camera.js'

const meter = bodyMeter()
const clips = session(poses, await savedClips()).clips
const ready = height => new PracticeDive({height, speed:1}, meter, clips)
const close = (a,b,tolerance=1e-8) => assert.ok(Math.abs(a-b) <= tolerance, a+' ≈ '+b)
function launch(height=10, arrow) {
  const g = ready(height)
  if (arrow) g.press(arrow)
  g.press('Space')
  g.release('Space')
  while (g.phase !== 'air' && g.total < 2) g.step()
  assert.equal(g.phase, 'air')
  if (arrow) g.release(arrow)
  return g
}
function finish(g) {
  g.advance(4)
  assert.ok(g.settled)
  return g.impact
}

test('two springboards and three platforms with the high platform as the default', () => {
  assert.deepEqual(starts.filter(s => s.spring).map(s => s.height), [1,3])
  assert.deepEqual(starts.filter(s => !s.spring).map(s => s.height), [5,7.5,10])
  assert.equal(startAt('7.5').height, 7.5)
  for (const height of [undefined, null, -3, 'bad']) assert.equal(startAt(height).height, 10)
})

test('the hop loads a flexible tip, rebounds and rings down after toe-off', () => {
  const g = ready(3)
  close(boardMotion(0,g.gravity).depth, 0)
  close(boardMotion(0,g.gravity).speed, hopSpeed)
  close(flex(-2.8), 0)
  close(flex(0), 1)
  assert.ok(flex(-1) > flex(-2))
  g.press('Space')
  const phases = new Set()
  while (g.phase !== 'air' && g.total < 2) {
    phases.add(g.phase)
    if (g.onBoard) {
      const toe = meter.sole(g.pose,0,0,(rig,center) => rig.joints.toe.matrixWorld.elements[12]-center.x)
      close(g.x + toe, -.05)
      close(g.airY - g.sole.height, 3 - g.depth*flex(g.x+toe))
    }
    g.step()
  }
  assert.deepEqual([...phases], ['push','hop','load'])
  assert.ok(g.bottom > .2 && g.bottom < .25)
  close(g.depth, 0)
  assert.ok(g.boardSpeed > 0 && g.boardSpeed < hopSpeed)
  const platform = launch(5)
  close(platform.depth, 0)
  close(platform.boardSpeed, 0)
  close(g.v - platform.v, g.boardSpeed)
  assert.ok(g.total > platform.total)
  assert.ok(freeBoard(.05,g.boardSpeed) < 0)
  assert.ok(freeBoard(.15,g.boardSpeed) > 0)
  close(freeBoard(1,g.boardSpeed), 0, .001)
})

test('a straight dive reaches the water hands first at all five heights', () => {
  for (const {height} of starts) {
    const g = launch(height)
    const {airY, v, vx, x} = g
    const hit = finish(g)
    assert.equal(hit.part, 'hand')
    assert.equal(hit.direction, 'Forward')
    assert.equal(hit.message, 'Rip entry')
    close(hit.roll, 180, 3)
    close(hit.speed, g.gravity*hit.time-v)
    const entry = g.replay().find(s => s.impact)
    close(entry.x, x + vx*hit.time)
    close(entry.airY, airY + (v-g.gravity*hit.time/2)*hit.time)
    const low = meter.sole(entry.pose, entry.yaw, entry.angle, contactPoint).height
    assert.ok(entry.airY <= low && low-entry.airY < .0001)
    const top = meter.sole(g.pose, g.yaw, g.angle+Math.PI, contactPoint).height
    assert.ok(g.airY + top < 0, 'The diver should be submerged at '+height+' m')
    assert.equal(g.count, 1)
    assert.equal(g.keys.size, 0)
  }
})

test('the first charged release sets one signed impulse and the air cannot supply a second', () => {
  const partial = ready(10)
  partial.press('ArrowLeft')
  partial.advance(.255)
  partial.release('ArrowLeft')
  close(partial.armed, .5)
  partial.press('ArrowRight')
  partial.press('Space')
  partial.advance(.52)
  const front = launch(10, 'ArrowRight'), back = launch(10, 'ArrowLeft')
  close(front.rotation, -back.rotation)
  assert.ok(partial.spin > Math.abs(launch().spin) && partial.spin < back.spin)
  const before = partial.spin
  partial.press('ArrowRight')
  partial.advance(.55)
  partial.release('ArrowRight')
  assert.ok(partial.spin > .999*before && partial.spin < before)
  assert.equal(partial.hand, 0)
  assert.equal(partial.pendingSpin, 0)
})

test('folding changes rotation, preserving the same ballistic path and launch momentum', () => {
  const [tuck,pike,layout,open] = ['KeyS','KeyD','KeyF',null].map(key => {
    const g = launch(10, 'ArrowRight')
    if (key) g.press(key)
    g.advance(.38)
    return g
  })
  assert.ok(tuck.rotation < pike.rotation && pike.rotation < layout.rotation && layout.rotation < open.rotation)
  for (const g of [tuck,pike,layout]) {
    for (const name of ['spin','x','airY','v','vx']) close(g[name], open[name])
    g.clearKeys()
    g.advance(.56)
    assert.ok(Math.abs(g.rotation) < Math.abs(open.rotation)*1.1)
    assert.equal(g.kicks, 0)
  }
})

test('Puck stays folded during a twist until released, while a tuck opens for the turn', () => {
  for (const key of ['KeyA','KeyS']) {
    const g = launch(5,'ArrowLeft')
    g.press(key)
    g.advance(.28)
    for (let i=0;i<2;i++) {
      g.press('ArrowUp')
      g.release('ArrowUp')
    }
    g.advance(.16)
    assert.ok(g.twisting)
    close(g.puckWeight, key === 'KeyA' ? 1 : 0)
    assert.equal(g.pose.hip > 75, key === 'KeyA')
    g.release(key)
    g.advance(.11)
    assert.ok(g.twisting && !g.puckWeight && g.pose.hip < 5)
    g.advance(.4)
    close(g.twist, 1)
    assert.ok(g.pose.shoulder > 170)
  }
})

test('entry feedback distinguishes feet, folded hips, and unfinished twists', () => {
  const feet = launch(10,'ArrowLeft')
  feet.press('KeyF')
  const folded = launch(10,'ArrowLeft')
  folded.press('KeyD')
  const forward = launch(10,'ArrowRight')
  forward.press('KeyD')
  const late = launch()
  late.advance(1.7)
  late.press('ArrowUp')
  const good = finish(launch())
  for (const [g,message] of [[feet,'Feet first'], [folded,'Still folded'],
    [forward,'Still folded'], [late,'Twist unfinished']]) {
    const hit = finish(g)
    assert.equal(hit.message, message)
    assert.ok(!hit.ok && hit.hint && hit.splash > good.splash)
    assert.equal(hit.score, 0)
  }
  assert.equal(folded.impact.part, 'hip')
  assert.equal(forward.impact.part, 'hand')
  assert.ok(late.impact.twist > 0 && late.impact.twist < .5)
})

test('examples use the shared poses and input queue to complete real entries', () => {
  const keys = {Puck:'KeyA', Tuck:'KeyS', Pike:'KeyD'}
  for (const [height,turns,shape] of [[1,1.5,'Pike'],[3,2.5,'Tuck'],[5,1.5,'Puck'],[7.5,2.5,'Pike'],[10,3.5,'Tuck']]) {
    const frames = example(height,meter,clips)
    const hit = frames.at(-1).impact
    assert.equal(frames[0].phase, 'push')
    assert.ok(frames.some(frame => frame.keys.has(keys[shape])))
    assert.equal(hit.direction, height === 5 ? 'Back' : 'Forward')
    assert.equal(hit.shape, shape)
    assert.ok(hit.ok && hit.score >= 9)
    close(hit.twist, height >= 5 ? .5 : 0)
    close(hit.roll, turns*360, 4)
  }
})

test('rewinding a delayed twist produces the same frames without duplicate history', () => {
  function run(delayed) {
    const g = launch()
    const clock = inputClock(dt => g.advance(dt), () => g)
    clock.at(0)
    clock.at(150)
    if (delayed) clock.at(220)
    clock.twist(g,180,.25)
    clock.release(g,'ArrowUp',240)
    clock.at(420)
    finish(g)
    close(g.impact.twist, .25)
    const frames = g.replay()
    assert.equal(frames.length, Math.round(g.total / releaseTick) + 1)
    g.reset()
    g.advance(10)
    assert.equal(g.replay().length, 1)
    assert.equal(g.impact, null)
    assert.equal(g.phase, 'ready')
    return frames
  }
  assert.deepEqual(run(true),run(false))
})

test('all three cameras frame the athlete from the first push to contact in portrait and landscape', () => {
  const camera = new PerspectiveCamera(32,1,.1,115)
  const point = new Vector3()
  for (const {height} of starts) {
    for (const s of example(height,meter,clips)) {
      meter.sole(s.pose,s.yaw,s.angle,(rig,center) => {
        const joints = [rig.joints.head, rig.joints.hip, ...rig.sides.flatMap(
          side => [side.hand,side.elbow,side.knee,side.toe])]
        for (const view of views) for (const ratio of [.44,1.6,3]) {
          camera.aspect = ratio
          focus(camera,s,view)
          camera.updateMatrixWorld()
          for (const joint of joints) {
            point.setFromMatrixPosition(joint.matrixWorld).sub(center)
            point.x += s.x
            point.y += s.airY
            point.project(camera)
            assert.ok(Math.abs(point.x)<.9 && Math.abs(point.y)<.9 && Math.abs(point.z)<1,
              view+' '+height+' m '+s.phase+' '+s.t)
          }
        }
      })
      if (s.impact) break
    }
  }
})
