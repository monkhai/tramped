import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {PerspectiveCamera, Raycaster, Scene, Vector3} from 'three'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {poses} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {releaseTick} from '../release-flight.js'
import {boardMotion, canLift, flex, freeBoard, liftOffset, perfect, pushTime, starts, startAt} from './takeoff.js'
import {walkTime, hurdleTime} from './hurdle.js'
import {divingMeter} from './twist.js'
import {divingAthlete} from './athlete.js'
import {contactPoint} from './entry.js'
import {PracticeDive, example, frame, renderFrame} from './replay.js'
import {focus, views} from './camera.js'
import {hall} from './pool.js'
import {lock} from './test-input.js'

const meter = divingMeter()
const clips = session(poses, await savedClips()).clips
const ready = height => new PracticeDive({height, speed:1}, meter, clips)
const close = (a,b,tolerance=1e-8) => assert.ok(Math.abs(a-b) <= tolerance, a+' ≈ '+b)
function launch(height=10, arrow) {
  const g = ready(height)
  if (arrow) g.press(arrow)
  lock(g)
  while (g.phase !== 'air' && g.total-g.lockTime < 3) g.step()
  assert.equal(g.phase, 'air')
  if (arrow) g.release(arrow)
  return g
}
function finish(g) {
  g.advance(4)
  assert.ok(g.settled)
  return g.impact
}
function charged(height, seconds) {
  const g = ready(height)
  lock(g)
  g.press('ArrowRight')
  g.advance(seconds)
  g.release('ArrowRight')
  while (g.phase !== 'air') g.step()
  return g
}
function straightDive(height) {
  // Ordinary arrow holds, in seconds at simulation speed. Releasing
  // sooner or later produces a different entry angle at the same height.
  const duration = {1:.265,3:.220,5:.225,7.5:.195,10:.175}
  return charged(height,duration[height])
}

test('two springboards and three platforms with the high platform as the default', () => {
  assert.deepEqual(starts.filter(s => s.spring).map(s => s.height), [1,3])
  assert.deepEqual(starts.filter(s => !s.spring).map(s => s.height), [5,7.5,10])
  assert.equal(startAt('7.5').height, 7.5)
  for (const height of [undefined, null, -3, 'bad']) assert.equal(startAt(height).height, 10)
})

test('three alternating steps lead into a one-foot hurdle and a two-foot landing', () => {
  const g = ready(3)
  assert.ok(g.x < -2.8)
  lock(g)
  const toes = () => meter.sole(g.pose,0,0,(rig,center) => rig.sides.map(side => {
    const p = side.toe.matrixWorld.elements
    return {x:g.x+p[12]-center.x,y:g.airY+p[13]-center.y-3}
  }),g.stride)
  for (const [t,support,x] of [[.18,0,-2.855],[.67,1,-2.255],[1.095,0,-1.585],[1.38,1,-.73]]) {
    g.advance(t-g.t)
    assert.equal(g.phase,'walk')
    const feet = toes()
    close(feet[support].x,x,.025)
    assert.ok(feet[1-support].y > feet[support].y+.025)
  }
  assert.ok(g.stride.far.knee >= 45 && g.stride.far.knee <= 50)
  g.advance(walkTime-g.t)
  assert.equal(g.phase,'hurdle')
  const start = g.airY, speed = g.v
  assert.ok(toes()[0].y > .4 && toes()[1].y < .04)
  g.advance(.1)
  close(g.airY,start+.1*(speed-.1*g.gravity/2))
  assert.ok(g.stride.near.hip > 90 && g.stride.near.knee > 85)
  assert.ok(g.stride.far.knee < 2 && g.pose.shoulder > 170)
  g.advance(.3)
  assert.ok(g.stride.near.knee < 2 && g.stride.far.knee < 2)
  assert.ok(toes().every(p => p.y > .45))
  g.advance(hurdleTime-.4)
  close(g.airY,start+hurdleTime*(speed-hurdleTime*g.gravity/2))
  assert.equal(g.phase,'load')
  const [left,right] = toes()
  close(left.x,-.05)
  close(right.x,left.x)
  close(left.y,right.y)
  assert.ok(g.pose.knee >= 50 && g.pose.knee <= 65)
  assert.ok(g.pose.lean > 30 && g.pose.shoulder < -30)
  assert.ok(Math.abs(g.pose.hip-g.pose.knee-g.pose.ankle) <= 6)
})

test('steps, arm swing and toe-off carry through each phase without snapping', () => {
  for (const height of [3,10]) {
    const g = launch(height)
    g.advance(.075)
    const frames = g.replay()
    let velocity
    for (let i=1;i<frames.length;i++) {
      const a = frames[i-1], b = frames[i]
      if (a.phase === 'walk') assert.ok(b.x >= a.x)
      for (const side of ['near','far']) {
        const from = a.stride?.[side] ?? a.pose
        const to = b.stride?.[side] ?? b.pose
        // Local joint travel per 5 ms, including the switch from two
        // independent legs to the symmetric pose on the board.
        for (const [joint,limit] of [['hip',4],['knee',4.5],['shoulder',6.5],['ankle',8]]) {
          assert.ok(Math.abs(to[joint]-from[joint])<limit, joint+' at '+b.total)
        }
      }
      const vx = (b.x-a.x)/releaseTick, vy = (b.airY-a.airY)/releaseTick
      if (velocity) assert.ok(Math.hypot(vx-velocity.x,vy-velocity.y) < 1, 'Speed jump at '+b.total)
      velocity = {x:vx,y:vy}
    }
  }
})

test('fractional display frames follow the approach without altering input or replay', () => {
  for (const height of [1,5]) {
    const g = ready(height)
    lock(g)
    g.press('ArrowRight')
    g.advance(.323)
    const s = frame(g), before = g.replay(), remainder = g.buffer
    const middle = renderFrame(g,s,remainder)
    close(middle.total,g.lockTime+.323)
    assert.notEqual(middle.pose.shoulder,s.pose.shoulder)
    assert.deepEqual(g.replay(),before)
    assert.equal(renderFrame(g,s,0),s)
    while (g.phase !== 'air') g.step()
    const air = frame(g)
    assert.equal(renderFrame(g,air,.003),air)
    assert.deepEqual(renderFrame(g,s,remainder),middle)
  }
})

test('a shape held before launch starts immediately while the ankles finish extending', () => {
  for (const height of [3,10]) for (const key of ['KeyA','KeyS','KeyD','KeyF']) {
    const g = ready(height)
    g.press(key)
    lock(g)
    while (g.phase !== 'air') g.step()
    const ankle = g.pose.ankle
    g.step()
    assert.notEqual(g.action,'takeoff')
    assert.ok(g.pose.ankle > ankle)
    g.advance(.075)
    close(g.pose.ankle,poses.takeoff.ankle)
    assert.ok(g.pose.shoulder < 178)
  }
})

test('the hurdle loads a flexible tip, rebounds and rings down after toe-off', () => {
  const g = ready(3)
  close(boardMotion(0,g.gravity,g.incoming).depth, 0)
  close(boardMotion(0,g.gravity,g.incoming).speed, g.incoming)
  close(boardMotion(g.bottomTime,g.gravity,g.incoming).speed,0)
  close(boardMotion(g.releaseTime,g.gravity,g.incoming).depth,0)
  assert.ok(Math.abs(g.loadTime-g.releaseTime) <= releaseTick/2)
  close(flex(-2.8), 0)
  close(flex(0), 1)
  assert.ok(flex(-1) > flex(-2))
  lock(g)
  const phases = new Set()
  while (g.phase !== 'air' && g.total-g.lockTime < 3) {
    phases.add(g.phase)
    if (g.phase === 'load') {
      const toe = meter.sole(g.pose,0,0,(rig,center) => rig.joints.toe.matrixWorld.elements[12]-center.x)
      close(g.x + toe, -.05)
      close(g.airY - g.sole.height, 3 - g.depth*flex(g.x+toe))
    }
    g.step()
  }
  assert.deepEqual([...phases], ['walk','hurdle','load'])
  assert.ok(g.bottom > .55 && g.bottom < .75)
  close(g.depth, 0)
  assert.ok(g.boardSpeed > 0 && g.boardSpeed < g.incoming)
  const platform = launch(5)
  close(platform.depth, 0)
  close(platform.boardSpeed, 0)
  assert.ok(g.v > platform.v && g.v > g.boardSpeed)
  assert.ok(g.total > platform.total)
  assert.ok(freeBoard(.05,g.boardSpeed) < 0)
  assert.ok(freeBoard(.15,g.boardSpeed) > 0)
  close(freeBoard(1,g.boardSpeed), 0, .001)
})

test('the indicated window gives maximum height once on every board and platform', () => {
  for (const {height,spring} of starts) {
    function timed(offset) {
      const g = ready(height)
      lock(g)
      g.advance((spring ? walkTime+hurdleTime : 0)+g.bottomTime+offset)
      assert.ok(canLift(g))
      close(liftOffset(g),offset,releaseTick)
      g.press('Space')
      const saved = g.lift
      assert.ok(!canLift(g))
      g.release('Space')
      g.advance(.05)
      g.press('Space')
      assert.equal(g.lift,saved)
      g.advance(4)
      assert.equal(g.impact.message,'Feet first')
      close(g.impact.roll,0)
      assert.equal(g.replay().at(-1).lift,saved)
      return g
    }
    const normal = launch(height)
    finish(normal)
    const best = timed(0)
    assert.equal(best.lift.power,1)
    close(best.gain,spring ? .76 : .35,.005)
    close(best.peak-normal.peak,best.gain,.0001)
    for (const sign of [-1,1]) {
      close(timed(sign*(perfect-.006)).peak,best.peak)
      const partial = timed(sign*.12)
      assert.ok(normal.peak < partial.peak && partial.peak < best.peak)
    }
    close(timed(-.4).peak,normal.peak)
  }
})

test('holding Space through the green window or pressing in flight cannot supply a lift', () => {
  for (const {height} of starts) {
    const g = ready(height)
    lock(g,undefined,true)
    g.advance((g.start.spring ? walkTime+hurdleTime : 0)+g.bottomTime)
    g.press('Space')
    g.release('Space')
    while (g.phase !== 'air') g.step()
    const speed = g.v
    g.press('Space')
    assert.equal(g.lift,null)
    close(g.v,speed)
    close(g.gain,0)
  }
})

test('a lift delivered after toe-off uses the original tap timestamp, including in replay', () => {
  function run(late) {
    const g = ready(3)
    const clock = inputClock(dt => g.advance(dt),() => g,canLift)
    lock(g)
    clock.at(0)
    const tap = Math.round(1000*(walkTime+hurdleTime+g.bottomTime))
    for (let t=20;t<tap;t+=20) clock.at(t)
    if (late) {
      clock.at(tap+120)
      clock.at(tap+250)
      assert.equal(g.phase,'air')
    }
    assert.ok(clock.tap(g,'Space',tap))
    clock.at(tap+300)
    assert.equal(g.lift.power,1)
    assert.equal(g.count,1)
    assert.ok(!clock.tap(g,'Space',tap+290))
    finish(g)
    return g.replay()
  }
  assert.deepEqual(run(true),run(false))
})

test('Space alone gives a jump with no rotation, including when a shape is held', () => {
  for (const {height} of starts) {
    const g = launch(height)
    assert.equal(g.flipped,false)
    g.press('KeyS')
    g.advance(.35)
    g.release('KeyS')
    const hit = finish(g)
    close(hit.roll,0)
    assert.equal(hit.message,'Feet first')
    assert.match(hit.hint,/Back or Front/)
  }
})

test('a player-charged straight dive reaches the water hands first at all five heights', () => {
  for (const {height} of starts) {
    const g = straightDive(height)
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

test('Back and Front stay editable after Lock and Lift until the last grounded tick', () => {
  for (const {height} of starts) {
    const g = ready(height)
    g.press('ArrowLeft')
    g.advance(.505)
    g.release('ArrowLeft')
    close(g.armed,1)
    lock(g)
    const duration = g.start.spring ? walkTime+hurdleTime+g.loadTime : pushTime
    g.advance(duration-.26)
    g.press('ArrowRight')
    assert.equal(g.hand,-1)
    close(g.armed,0)
    if (g.start.spring) {
      g.advance(.035)
      g.press('Space')
      g.release('Space')
      assert.equal(g.lift.power,1)
      assert.equal(g.hand,-1)
    }
    g.advance(.505+g.lockTime+duration-releaseTick-g.total)
    g.release('ArrowRight')
    close(g.armed,-.5)
    close(g.spin,0)
    g.step()
    assert.equal(g.phase,'air')
    // At half charge a springboard keeps the platform's precision range.
    close(g.spin,launch(10,'ArrowRight').spin*.5)
    const control = charged(height,.255)
    g.press('ArrowLeft')
    assert.ok(!g.keys.has('ArrowLeft'))
    g.advance(.55)
    g.release('ArrowLeft')
    control.advance(.55)
    close(g.spin,control.spin)
    close(g.angle,control.angle)
    assert.equal(g.hand,0)
    assert.equal(g.pendingSpin,0)
  }
})

test('the last direction can start on the rebound, stay held and end after toe-off', () => {
  const g = ready(3)
  lock(g)
  g.press('ArrowLeft')
  g.advance(walkTime+hurdleTime+g.loadTime-.205)
  g.press('Space')
  g.release('Space')
  assert.equal(g.lift.power,1)
  g.press('ArrowRight')
  close(g.armed,1)
  g.release('ArrowLeft')
  close(g.armed,0)
  g.advance(.205)
  assert.equal(g.phase,'air')
  close(g.spin,launch(10,'ArrowRight').spin*.4)
  const spin = g.spin
  g.release('ArrowRight')
  close(g.spin,spin)
  assert.equal(g.keys.size,0)
})

test('an arrow released just before toe-off uses its timestamp even if delivered in flight', () => {
  function run(late) {
    const g = ready(5)
    const clock = inputClock(dt => g.advance(dt), () => g, canLift)
    clock.at(0)
    lock(g)
    clock.at(440,true)
    g.press('ArrowRight')
    clock.at(670)
    if (late) {
      clock.at(730)
      assert.equal(g.phase,'air')
    }
    clock.release(g,'ArrowRight',695)
    clock.at(790)
    const frames = g.replay()
    close(frames.find(f => f.phase === 'push' && f.t > .694).armed,-.50)
    return frames
  }
  assert.deepEqual(run(true),run(false))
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

test('linked twists keep one arm over the head, the other across the chest, then reach for entry', () => {
  const g = launch()
  for (let i=0;i<3;i++) {
    g.press('ArrowUp')
    g.release('ArrowUp')
  }
  g.advance(.17)
  for (let i=0;i<3;i++) {
    assert.ok(g.twisting)
    close(g.pose.wrap,1)
    meter.sole(g.pose,0,0,rig => {
      const [high,low] = rig.sides
      const at = j => new Vector3().setFromMatrixPosition(j.matrixWorld)
      assert.ok(at(high.wrist).y > at(rig.joints.head).y)
      assert.ok(at(high.elbow).y > at(high.shoulder).y+.24)
      assert.ok(at(low.elbow).y < at(low.shoulder).y-.22)
      assert.ok(at(low.hand).z > .08 && at(low.hand).x > .10)
      assert.ok(at(high.knee).distanceTo(at(low.knee)) < .10)
      for (const arm of [high,low]) {
        close(at(arm.shoulder).distanceTo(at(arm.elbow)),.30)
        close(at(arm.elbow).distanceTo(at(arm.wrist)),.255)
      }
    })
    g.advance(.15)
  }
  g.advance(.27)
  close(g.twist,1.5)
  assert.ok(!g.pose.wrap && g.pose.shoulder > 170)
  const quarter = launch()
  quarter.press('ArrowUp',.25)
  quarter.advance(.16)
  assert.ok(quarter.twisting && !quarter.pose.wrap)
})

test('both swim kits follow the same wrapped limbs as the water-contact rig', () => {
  const g = launch()
  g.press('ArrowUp')
  g.release('ArrowUp')
  g.advance(.17)
  close(g.pose.wrap,1)
  const at = joint => new Vector3().setFromMatrixPosition(joint.matrixWorld)
  for (const [athlete,suit] of [['male','Diving briefs'],['female','Racing one-piece']]) {
    const rig = divingAthlete(athlete)
    rig.applyPose(g.pose)
    const skin = [], feet = []
    rig.root.traverse(mesh => {
      if (!mesh.isMesh) return
      if (mesh.material.name === 'Bare feet') feet.push(mesh)
      if (mesh.material.name === suit) skin.push(mesh)
    })
    assert.equal(feet.length,2)
    assert.equal(skin.length,3) // Torso and both legs share the suit at the hip.
    for (const {geometry:{attributes}} of skin) {
      assert.equal(attributes.swim.count,attributes.position.count)
      assert.equal(attributes.swim.itemSize,4)
    }
    meter.sole(g.pose,0,0,contact => {
      for (const i of [0,1]) for (const joint of ['elbow','wrist','hand','toe']) {
        close(at(rig.sides[i][joint]).distanceTo(at(contact.sides[i][joint])),0)
      }
    })
  }
})

test('entry feedback distinguishes feet, folded hips, and unfinished twists', () => {
  const feet = launch(10,'ArrowLeft')
  feet.press('KeyF')
  const folded = launch(10,'ArrowLeft')
  folded.press('KeyD')
  const forward = charged(10,.135)
  forward.press('KeyD')
  const late = launch()
  late.advance(1.7)
  late.press('ArrowUp')
  const good = finish(straightDive(10))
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
  for (const [height,turns,shape,twist] of [[1,1.5,'Pike',0],[3,4.5,'Tuck',0],[5,1.5,'Puck',.5],
    [7.5,2.5,'Pike',1],[10,2.5,'Tuck',2]]) {
    const frames = example(height,meter,clips)
    const hit = frames.at(-1).impact
    assert.equal(frames[0].phase,'lean')
    const locked = frames.find(f => f.phase !== 'lean')
    assert.equal(locked.phase, height < 5 ? 'walk' : 'push')
    assert.equal(locked.takeoffAngle, height < 5 ? 23 : 29)
    assert.ok(frames.some(f => f.keys.has('Space') && f.lift?.power === 1))
    assert.ok(frames.some(frame => frame.keys.has(keys[shape])))
    assert.equal(hit.direction, height === 5 ? 'Back' : 'Forward')
    assert.equal(hit.shape, shape)
    assert.ok(hit.ok && hit.score >= 9)
    close(hit.twist,twist)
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

test('the pool roof stays clear of the 10 m diver on tall phones', t => {
  globalThis.document = {createElement:() => createCanvas(1,1)}
  t.after(() => { delete globalThis.document })
  const pool = new Scene()
  hall(pool)
  pool.updateMatrixWorld(true)
  const camera = new PerspectiveCamera(32,1,.1,115)
  const frames = example(10,meter,clips,true)
  const apex = frames.reduce((a,b) => a.airY >= b.airY ? a : b)
  for (const s of [frames[0],apex]) for (const ratio of [.44,.52,393/674]) {
    camera.aspect = ratio
    focus(camera,s,'Follow')
    const line = new Vector3(s.x,s.airY,0).sub(camera.position)
    const ray = new Raycaster(camera.position,line.clone().normalize(),camera.near,line.length())
    assert.equal(ray.intersectObjects(pool.children).length,0, s.phase+' at aspect '+ratio)
  }
})

test('all three cameras frame the athlete from the first push to contact in portrait and landscape', () => {
  const camera = new PerspectiveCamera(32,1,.1,115)
  const point = new Vector3()
  const attempts = starts.map(({height}) => example(height,meter,clips))
  // A high vertical leap needs headroom. A flatter launch can carry the
  // toes beyond the fixed wide shot on a phone.
  for (const angle of [0,35,45]) {
    const g = ready(3)
    if (angle) g.press('ArrowLeft')
    lock(g,angle)
    g.advance(walkTime+hurdleTime+g.bottomTime)
    g.press('Space')
    g.advance(6)
    attempts.push(g.replay())
  }
  for (const frames of attempts) {
    const {height} = frames[0].start
    for (const s of frames) {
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
      },s.stride)
      if (s.impact) break
    }
  }
})
