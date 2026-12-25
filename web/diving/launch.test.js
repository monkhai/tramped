import test from 'node:test'
import assert from 'node:assert/strict'
import {poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {inputClock} from '../input-clock.js'
import {freeBoard, startAt, canLift, dipTime, pushTime, maxAngle} from './takeoff.js'
import {divingMeter} from './twist.js'
import {PracticeDive} from './replay.js'
import {edgeContact} from './edge.js'
import {contactPoint} from './entry.js'

const meter = divingMeter()
const clips = session(poses,await savedClips()).clips
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-8, a+' ≈ '+b)
function begin(height,takeoffAngle,arrow,speed=1) {
  const g = new PracticeDive({height,takeoffAngle,speed},meter,clips)
  if (arrow) g.press(arrow)
  g.press('Space')
  g.release('Space')
  return g
}

test('75% play and a mid-dive speed change preserve the same input ticks and path', () => {
  const normal = new PracticeDive({height:5},meter,clips)
  assert.equal(normal.timeScale,.75)
  normal.press('Space')
  normal.release('Space')
  normal.advance(.54)
  close(normal.t,dipTime)
  normal.press('Space')
  normal.release('Space')
  normal.settings.speed = .25
  normal.advance(2)
  const real = begin(5)
  real.advance(dipTime)
  real.press('Space')
  real.release('Space')
  real.advance(.5)
  assert.equal(real.lift.power,1)
  assert.deepEqual(normal.replay(),real.replay())
})

test('a platform uses the timestamp of the knee dip even if the tap arrives on the way up', () => {
  const g = begin(7.5)
  const clock = inputClock(dt => g.advance(dt),() => g,canLift)
  clock.at(0)
  clock.at(380)
  clock.at(600)
  assert.ok(clock.tap(g,'Space',405))
  assert.equal(g.lift.power,1)
  assert.equal(g.replay().find(f => f.lift).pose.knee,77)
  assert.ok(!clock.tap(g,'Space',615))
  clock.at(700)
  assert.equal(g.phase,'air')
  assert.equal(g.depth,0)
  assert.equal(g.boardSpeed,0)
  assert.equal(g.spin,0)
})

test('angle trades height for clearance without adding speed, flip or twist', () => {
  for (const height of [3,10]) {
    const launch = angle => {
      const g = begin(height,angle,'ArrowRight')
      let preview
      while (!g.count && g.total<3) {
        if (canLift(g) && ['load','push'].includes(g.phase) && g.t>=g.bottomTime) {
          g.press('Space')
          preview = g.projection()
        }
        g.step()
      }
      assert.equal(g.lift.power,1)
      close(preview.v,g.v)
      close(preview.vx,g.vx)
      return g
    }
    const high = launch(0), far = launch(maxAngle)
    assert.equal(high.vx,0)
    close(far.v,far.vx)
    close(high.v,Math.hypot(far.v,far.vx))
    assert.ok(high.gain>far.gain)
    assert.equal(high.spin,far.spin)
    assert.equal(far.twist,0)
    const x = far.x, vx = far.vx
    far.aim(0)
    far.advance(.2)
    assert.equal(far.takeoffAngle,maxAngle)
    close(far.x,x+.2*vx)
    assert.equal(far.replay().at(-1).takeoffAngle,maxAngle)
  }
})

test('aim and rotation can both change on the last tick of the platform push', () => {
  const g = begin(10,60,'ArrowRight')
  assert.equal(g.takeoffAngle,maxAngle)
  g.advance(pushTime-.005)
  g.aim(13)
  g.release('ArrowRight')
  g.step()
  assert.equal(g.phase,'air')
  close(Math.atan2(g.vx,g.v)*180/Math.PI,13)
  assert.ok(g.spin<0)
  assert.equal(g.replay().at(-2).takeoffAngle,13)
  g.aim(30)
  assert.equal(g.takeoffAngle,13)
})

test('the lip has a top, a face, an underside and finite width', () => {
  const platform = startAt(10)
  const contact = (x,y) => edgeContact(platform,0,x,y,.05)
  close(contact(-.2,10.05).gap,0)
  close(contact(.05,9.85).nx,1)
  close(contact(-.1,9.61).ny,-1)
  assert.ok(contact(-.1,9.55).gap>0)
  assert.ok(contact(.04,10.04).gap>0)
  assert.ok(contact(.03,10.03).gap<0)
  const board = startAt(1), depth = freeBoard(.06,3)
  assert.ok(edgeContact(board,depth,0,1-depth,.03).gap<0)
  assert.ok(!edgeContact(board,depth,0,1-depth,.03,.34))
  assert.ok(edgeContact(board,depth,0,1-depth,.03,.30).gap<0)
})

test('actual hand and foot hits interrupt play, fall into water and replay identically', () => {
  for (const [height,angle,part] of [[10,14,'toe'],[3,6,'hand']]) {
    const g = begin(height,angle,'ArrowLeft')
    while (!g.strike && g.total<5) g.step()
    assert.equal(g.phase,'fall')
    assert.equal(g.strike.part,part)
    assert.ok(Math.abs(g.strike.gap)<.0002)
    assert.equal(g.impact,null)
    close(g.fall.x,g.x)
    close(g.fall.y,g.airY)
    close(g.fall.body.vy,g.v)
    close(g.fall.angle,g.angle)
    const before = g.pose
    for (const key of ['ArrowLeft','ArrowUp','Space','KeyS']) g.press(key)
    assert.equal(g.keys.size,0)
    g.advance(.22)
    assert.equal(g.pose.ragdoll,1)
    const joint = part==='hand' ? 'shoulder' : 'knee'
    assert.ok(Math.abs(g.pose[joint]-before[joint])>20)
    g.advance(4)
    assert.ok(g.settled)
    assert.equal(g.phase,'water')
    assert.equal(g.impact.ok,false)
    assert.equal(g.impact.score,0)
    assert.ok(g.impact.splash>0)
    const frames = g.replay()
    assert.ok(frames.filter(f => f.phase==='fall').every(f => !f.impact && f.strike))
    assert.equal(frames.find(f => f.strike).pose,before)
    const entry = frames.find(f => f.impact)
    const contact = meter.sole(entry.pose,entry.yaw,entry.angle,contactPoint)
    assert.ok(Math.abs(entry.airY-contact.height)<.0003)
    const repeat = begin(height,angle,'ArrowLeft')
    while (!repeat.settled && repeat.total<10) repeat.advance(1/37)
    assert.deepEqual(frames,repeat.replay())
    g.reset()
    assert.equal(g.fall,null)
    assert.equal(g.strike,null)
    assert.equal(g.phase,'ready')
  }
})

test('a fall that settles on the deck finishes once without a phantom splash', () => {
  const g = begin(5,0,'ArrowRight')
  g.advance(8)
  assert.equal(g.phase,'rest')
  assert.ok(g.settled && g.airY>5)
  assert.equal(g.impact.message,'Platform hit')
  assert.equal(g.impact.splash,0)
  assert.equal(g.impact.score,0)
  const last = g.replay().at(-1)
  g.advance(5)
  assert.deepEqual(g.replay().at(-1),last)
})
