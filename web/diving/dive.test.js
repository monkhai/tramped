import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera, Vector3} from 'three'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {poses} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {releaseTick} from '../release-flight.js'
import {boardMotion, canLift, flex, freeBoard, liftOffset, perfect, starts, startAt} from './takeoff.js'
import {walkTime, hurdleTime} from './hurdle.js'
import {divingMeter} from './twist.js'
import {divingAthlete} from './athlete.js'
import {contactPoint} from './entry.js'
import {PracticeDive, example} from './replay.js'
import {focus, views} from './camera.js'

const meter = divingMeter()
const clips = session(poses, await savedClips()).clips
const ready = height => new PracticeDive({height, speed:1}, meter, clips)
const close = (a,b,tolerance=1e-8) => assert.ok(Math.abs(a-b) <= tolerance, a+' ≈ '+b)
function launch(height=10, arrow) {
  const g = ready(height)
  if (arrow) g.press(arrow)
  g.press('Space')
  g.release('Space')
  while (g.phase !== 'air' && g.total < 3) g.step()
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

test('three alternating steps lead into a one-foot hurdle and a two-foot landing', () => {
  const g = ready(3)
  assert.ok(g.x < -2.8)
  g.press('Space')
  g.release('Space')
  const toes = () => meter.sole(g.pose,0,0,(rig,center) => rig.sides.map(side => {
    const p = side.toe.matrixWorld.elements
    return {x:g.x+p[12]-center.x,y:g.airY+p[13]-center.y-3}
  }),g.stride)
  for (const [t,support,x] of [[.21,0,-2.74],[.63,1,-2.05],[.98,0,-1.47],[1.30,1,-.92]]) {
    g.advance(t-g.total)
    assert.equal(g.phase,'walk')
    const feet = toes()
    close(feet[support].x,x,.025)
    assert.ok(feet[1-support].y > feet[support].y+.025)
  }
  g.advance(walkTime-g.total)
  assert.equal(g.phase,'hurdle')
  const start = g.airY, speed = g.v
  assert.ok(toes()[0].y > .4 && toes()[1].y < .04)
  g.advance(.17)
  close(g.airY,start+.17*(speed-.17*g.gravity/2))
  assert.ok(g.stride.near.hip > 90 && g.stride.near.knee > 85)
  assert.ok(g.stride.far.knee < 2 && g.pose.shoulder > 170)
  g.advance(hurdleTime-.17)
  close(g.airY,start+hurdleTime*(speed-hurdleTime*g.gravity/2))
  assert.equal(g.phase,'load')
  const [left,right] = toes()
  close(left.x,-.05)
  close(right.x,left.x)
  close(left.y,right.y)
})

test('the hurdle loads a flexible tip, rebounds and rings down after toe-off', () => {
  const g = ready(3)
  close(boardMotion(0,g.gravity,g.incoming).depth, 0)
  close(boardMotion(0,g.gravity,g.incoming).speed, g.incoming)
  close(boardMotion(g.bottomTime,g.gravity,g.incoming).speed,0)
  close(flex(-2.8), 0)
  close(flex(0), 1)
  assert.ok(flex(-1) > flex(-2))
  g.press('Space')
  const phases = new Set()
  while (g.phase !== 'air' && g.total < 3) {
    phases.add(g.phase)
    if (g.phase === 'load') {
      const toe = meter.sole(g.pose,0,0,(rig,center) => rig.joints.toe.matrixWorld.elements[12]-center.x)
      close(g.x + toe, -.05)
      close(g.airY - g.sole.height, 3 - g.depth*flex(g.x+toe))
    }
    g.step()
  }
  assert.deepEqual([...phases], ['walk','hurdle','load'])
  assert.ok(g.bottom > .2 && g.bottom < .25)
  close(g.depth, 0)
  assert.ok(g.boardSpeed > 0 && g.boardSpeed < g.incoming)
  const platform = launch(5)
  close(platform.depth, 0)
  close(platform.boardSpeed, 0)
  close(g.v - platform.v, g.boardSpeed)
  assert.ok(g.total > platform.total)
  assert.ok(freeBoard(.05,g.boardSpeed) < 0)
  assert.ok(freeBoard(.15,g.boardSpeed) > 0)
  close(freeBoard(1,g.boardSpeed), 0, .001)
})

test('the indicated window gives maximum height once per approach on both springboards', () => {
  for (const height of [1,3]) {
    function timed(offset) {
      const g = ready(height)
      g.press('Space')
      g.release('Space')
      g.advance(walkTime+hurdleTime+g.bottomTime+offset)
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
      assert.equal(g.impact.message,'Rip entry')
      assert.equal(g.replay().at(-1).lift,saved)
      return g
    }
    const normal = launch(height)
    finish(normal)
    const best = timed(0)
    assert.equal(best.lift.power,1)
    assert.ok(best.gain > .7)
    close(best.peak-normal.peak,best.gain,.0001)
    for (const sign of [-1,1]) {
      close(timed(sign*(perfect-.006)).peak,best.peak)
      const partial = timed(sign*.12)
      assert.ok(normal.peak < partial.peak && partial.peak < best.peak)
    }
    close(timed(-.4).peak,normal.peak)
  }
})

test('holding Space, pressing in flight or starting a platform dive cannot supply an extra lift', () => {
  for (const {height} of starts) {
    const g = ready(height)
    g.press('Space')
    if (g.start.spring) g.advance(walkTime+hurdleTime+g.bottomTime)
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
    g.press('Space')
    g.release('Space')
    clock.at(0)
    for (let t=20;t<=2060;t+=20) clock.at(t)
    if (late) {
      clock.at(2160)
      clock.at(2260)
      assert.equal(g.phase,'air')
    }
    assert.ok(clock.tap(g,'Space',2080))
    clock.at(2300)
    assert.equal(g.lift.power,1)
    assert.equal(g.count,1)
    assert.ok(!clock.tap(g,'Space',2290))
    finish(g)
    return g.replay()
  }
  assert.deepEqual(run(true),run(false))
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
  for (const [height,turns,shape,twist] of [[1,1.5,'Pike',0],[3,3.5,'Tuck',0],[5,1.5,'Puck',.5],
    [7.5,2.5,'Pike',1],[10,2.5,'Tuck',2]]) {
    const frames = example(height,meter,clips)
    const hit = frames.at(-1).impact
    assert.equal(frames[0].phase, height < 5 ? 'walk' : 'push')
    if (height < 5) assert.ok(frames.some(f => f.keys.has('Space') && f.lift?.power === 1))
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
      },s.stride)
      if (s.impact) break
    }
  }
})
