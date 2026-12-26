import test from 'node:test'
import assert from 'node:assert/strict'
import {poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {inputClock} from '../input-clock.js'
import {freeBoard, startAt, canLift, canTimePress, dipTime, pushTime, maxAngle, leanPeriod, liftOffset} from './takeoff.js'
import {plantTime,walkTime} from './hurdle.js'
import {divingMeter} from './twist.js'
import {PracticeDive, frame, renderFrame} from './replay.js'
import {edgeContact} from './edge.js'
import {contactPoint} from './entry.js'
import {lock} from './test-input.js'

const meter = divingMeter()
const clips = session(poses,await savedClips()).clips
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-8, a+' ≈ '+b)
function begin(height,degrees,arrow,speed=1) {
  const g = new PracticeDive({height,speed},meter,clips)
  if (arrow) g.press(arrow)
  lock(g,degrees)
  return g
}

test('Walk moves immediately, Plant never restarts the stride and the angle only sweeps once', () => {
  for (const height of [1,3]) {
    const g = new PracticeDive({height,speed:1},meter,clips)
    const x = g.x
    g.press('Space')
    g.release('Space')
    assert.equal(g.phase,'walk')
    g.advance(.15)
    assert.ok(g.x>x)
    const angles = new Set()
    while (g.phase === 'walk') {
      assert.ok(!canLift(g) && canTimePress(g))
      angles.add(g.takeoffAngle)
      g.step()
    }
    assert.deepEqual([...angles],Array.from({length:46},(_,i)=>i))
    assert.equal(g.phase,'hurdle')
    assert.equal(g.lockTime,walkTime)
    assert.equal(g.takeoffAngle,maxAngle)
    assert.ok(canLift(g))
    g.advance(-liftOffset(g))
    g.press('Space')
    assert.equal(g.lift.power,1)
    g.advance(4)
    assert.equal(g.impact.roll,0)
    assert.equal(g.impact.message,'Feet first')
    assert.ok(!g.replay().some(f => f.phase === 'lean'))

    for (const degrees of [0,14,23,34,45]) {
      const dive = begin(height,degrees)
      const t = dive.lockTime
      close(dive.t,t)
      assert.equal(dive.takeoffAngle,degrees)
      const before = dive.approachAt('walk',t,null)
      assert.deepEqual(dive.stride,before.stride)
      close(dive.x,before.x)
      dive.advance(walkTime-t)
      assert.equal(dive.phase,'hurdle')
      assert.equal(dive.takeoffAngle,degrees)
      assert.equal(dive.lift,null)
      close(dive.total,walkTime)
    }
  }
})

test('a late plant event can cross into the hurdle without consuming the lift', () => {
  function play(t,delay) {
    const g = new PracticeDive({height:3,speed:1},meter,clips)
    const clock = inputClock(dt=>g.advance(dt),()=>g,canTimePress)
    g.press('Space')
    g.release('Space')
    for (let i=0;i<t+delay;i+=10) clock.at(i)
    clock.hold(g,'Space',true,t)
    clock.hold(g,'Space',false,t+75)
    clock.at(1800)
    assert.equal(g.phase,'hurdle')
    assert.equal(g.lift,null)
    close(g.lockTime,t/1000)
    clock.at(2160)
    clock.hold(g,'Space',true,2520)
    assert.equal(g.lift.power,1)
    return g.replay()
  }
  for (const t of [plantTime*1000,1340,1545]) {
    assert.deepEqual(play(t,245),play(t,0))
  }
})

test('platforms keep the indefinite, planted lean with no automatic lock or lift', () => {
  for (const height of [5,10]) {
    const g = new PracticeDive({height,speed:1},meter,clips)
    const feet = () => meter.sole(g.pose,0,0,(rig,c) => rig.sides.flatMap(side =>
      ['ankle','toe'].flatMap(part => {
        const p = side[part].matrixWorld.elements
        return [g.x+p[12]-c.x,g.airY+p[13]-c.y]
      })),g.stride)
    const planted = feet(), initial = g.x
    g.advance(1)
    assert.equal(g.phase,'ready')
    assert.equal(g.takeoffAngle,null)
    g.press('Space')
    let low = initial, high = initial
    const degrees = new Set()
    for (let i=0; i<1000; i++) {
      g.step()
      if (i%100 === 0) g.press('Space')
      assert.equal(g.phase,'lean')
      assert.ok(g.onBoard && !canLift(g))
      degrees.add(g.takeoffAngle)
      low = Math.min(low,g.x)
      high = Math.max(high,g.x)
      feet().forEach((value,j) => close(value,planted[j]))
    }
    assert.deepEqual([...degrees].sort((a,b) => a-b),Array.from({length:46},(_,i) => i))
    assert.ok(low < initial-.05 && high > initial+.10)
    assert.equal(g.count,0)
    assert.equal(g.lockTime,null)
    assert.equal(g.lift,null)
    const frames = g.replay()
    assert.ok(frames.length <= leanPeriod/g.stepSize+1)
    for (let i=1;i<frames.length;i++) close(frames[i].total-frames[i-1].total,g.stepSize)
    g.release('Space')
    const angle = g.takeoffAngle
    g.press('Space')
    assert.equal(g.takeoffAngle,angle)
    assert.ok(canLift(g))
    g.advance(.1)
    g.reset()
    assert.equal(g.phase,'ready')
    assert.equal(g.lockTime,null)
    assert.equal(g.takeoffAngle,null)
    assert.equal(g.replay().length,1)
    close(g.x,initial)
  }
})

test('the 22.5° crossing rounds to the same platform angle in both directions on each pass', () => {
  const g = new PracticeDive({height:5,speed:1},meter,clips)
  g.press('Space')
  g.release('Space')
  g.advance(1.56)
  for (let i=0;i<6;i++) {
    assert.equal(g.takeoffAngle,23)
    g.advance(leanPeriod/2)
  }
})

test('locking on either swing keeps the same feet, pose and trajectory on replay', () => {
  for (const height of [5,7.5]) {
    const play = wait => {
      const g = new PracticeDive({height,speed:1},meter,clips)
      g.press('Space')
      g.release('Space')
      g.advance(wait)
      const before = frame(g)
      g.press('Space')
      g.release('Space')
      const locked = frame(g)
      assert.equal(locked.takeoffAngle,before.takeoffAngle)
      assert.equal(locked.t,0)
      assert.equal(g.lift,null)
      const next = renderFrame(g,locked,.001)
      assert.ok(Math.abs(next.x-before.x)<.001)
      assert.ok(Math.abs(next.pose.lean-before.pose.lean)<.1)
      const other = new PracticeDive({height},meter,clips)
      assert.deepEqual(renderFrame(other,locked,.001),next)
      while (!g.count && g.total < wait+3) g.step()
      assert.equal(g.phase,'air')
      assert.equal(g.takeoffAngle,before.takeoffAngle)
      return g
    }
    const returning = play(1.47), outward = play(2.85)
    assert.equal(returning.pose.lean,outward.pose.lean)
    assert.equal(returning.takeoffAngle,outward.takeoffAngle)
    close(returning.v,outward.v)
    close(returning.vx,outward.vx)
    close(returning.spin,0)
  }
})

test('a delayed Lock uses its tap timestamp and leaves a separate Lift at the knee dip', () => {
  const run = delayed => {
    const g = new PracticeDive({height:10,speed:1},meter,clips)
    const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
    g.press('Space')
    g.release('Space')
    clock.at(0)
    clock.at(400)
    if (delayed) clock.at(640)
    assert.ok(clock.tap(g,'Space',460))
    assert.equal(g.takeoffAngle,29)
    close(g.lockTime,.46)
    assert.equal(g.lift,null)
    clock.at(800)
    if (delayed) clock.at(995)
    assert.ok(clock.tap(g,'Space',865))
    assert.equal(g.lift.power,1)
    clock.at(1200)
    assert.equal(g.takeoffAngle,29)
    assert.equal(g.phase,'air')
    assert.ok(!clock.tap(g,'Space',1210))
    return g.replay()
  }
  assert.deepEqual(run(true),run(false))
})

test('75% play and a mid-dive speed change preserve the same input ticks and path', () => {
  const normal = new PracticeDive({height:5},meter,clips)
  assert.equal(normal.timeScale,.75)
  lock(normal)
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
      while (!g.count && g.total-g.lockTime<3) {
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
    far.advance(.2)
    assert.equal(far.takeoffAngle,maxAngle)
    close(far.x,x+.2*vx)
    assert.equal(far.replay().at(-1).takeoffAngle,maxAngle)
  }
})

test('Lock fixes the angle but the player can replace a charge until the last push tick', () => {
  const g = begin(10,13,'ArrowLeft')
  g.release('ArrowLeft')
  close(g.armed,1)
  g.advance(dipTime)
  g.press('Space')
  g.release('Space')
  assert.equal(g.lift.power,1)
  g.press('ArrowRight')
  g.advance(pushTime-dipTime-.005)
  g.release('ArrowRight')
  g.step()
  assert.equal(g.phase,'air')
  close(Math.atan2(g.vx,g.v)*180/Math.PI,13)
  assert.ok(g.spin<0)
  assert.equal(g.replay().at(-2).takeoffAngle,13)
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
    while (!g.strike && g.total-g.lockTime<5) g.step()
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
    assert.ok(g.impact.water.strength > 0)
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
  assert.equal(g.impact.water,undefined)
  assert.equal(g.impact.score,0)
  const last = g.replay().at(-1)
  g.advance(5)
  assert.deepEqual(g.replay().at(-1),last)
})
