import test from 'node:test'
import assert from 'node:assert/strict'
import {Line3, PerspectiveCamera, Scene, Texture, Vector3} from 'three'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter, poses} from '../flight.js'
import {releaseTick} from '../release-flight.js'
import {fittedPose} from '../visuals/positions.js'
import {divingMeter, fitDivingArms} from './twist.js'
import {PracticeDive, example, frame, renderFrame, splashExample} from './replay.js'
import {entrySplash, splashAt} from './splash.js'
import {poolWater} from './water.js'
import {lock} from './test-input.js'

const meter = divingMeter()
const clips = session(poses,await savedClips()).clips
const ready = height => new PracticeDive({height,speed:1},meter,clips)
const spring = example(3,meter,clips)
const platform = example(10,meter,clips)
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-8, a+' ≈ '+b)

test('the shoulders lead the legs on the rebound and reverse before the platform dip ends', () => {
  const bottom = spring.find(s => s.phase==='load' && s.t>=s.bottomTime)
  assert.ok(bottom.pose.shoulder>95 && bottom.pose.knee>35)
  const push = platform.filter(s => s.phase==='push')
  const sweep = push.reduce((a,b) => a.pose.shoulder<b.pose.shoulder ? a : b)
  const dip = push.find(s => s.t>=s.bottomTime)
  assert.ok(sweep.t<dip.t && sweep.pose.knee<dip.pose.knee)
  assert.ok(dip.pose.shoulder-sweep.pose.shoulder>15)
})

// Measure the actual hand after fitting the calf grip, not just the
// shoulder channel. These bounds catch a one-tick reversal at takeoff,
// the entry into a twist and the release from a pike or tuck.
test('the hands follow a continuous path through the set, wrap, grip and reach', () => {
  const rig = bodyMeter((sides,p) => fitDivingArms(sides,p,{}))
  rig.sole(fittedPose(poses.pike),0,0)
  for (const height of [1,3,5,7.5,10]) {
    const seq = height===3 ? spring : height===10 ? platform : example(height,meter,clips)
    const first = seq.findIndex(s => s.phase==='air')
    const last = seq.findIndex(s => s.phase==='water')
    let prev, velocity, time
    for (const raw of seq.slice(first-1,last+1)) {
      const s = renderFrame(null,raw,0)
      const hands = rig.sole(fittedPose(s.pose,s.puckWeight),s.yaw,s.angle,(body,c) =>
        body.sides.map(side => new Vector3().setFromMatrixPosition(side.hand.matrixWorld)
          .sub(c).add(new Vector3(s.x,s.airY,0))))
      if (prev) {
        // The last sample is bisected at the surface, often much
        // less than one simulation tick after the preceding frame.
        const dt = s.impact ? s.impact.time-time : releaseTick
        const next = hands.map((p,i) => p.clone().sub(prev[i]).divideScalar(dt))
        if (velocity) for (const [i,v] of next.entries()) {
          const at = height+' m at '+Math.round(raw.t*1000)+' ms'
          assert.ok(v.length()<28, 'Hand speed at '+at)
          assert.ok(v.distanceTo(velocity[i])<8, 'Hand velocity jump at '+at)
        }
        velocity = next
      }
      prev = hands
      time = s.t
    }
  }
})

test('pike palms overlap below the calves without passing through either shin', () => {
  const rig = bodyMeter((sides,p) => fitDivingArms(sides,p,{}))
  const at = joint => new Vector3().setFromMatrixPosition(joint.matrixWorld)
  const pike = fittedPose(poses.pike)
  rig.sole(pike,0,0)
  rig.sole(pike,0,0,body => {
    const hands = body.sides.map(side => at(side.hand))
    assert.ok(hands[0].z<0 && hands[1].z>0)
    assert.ok(hands[0].distanceTo(hands[1])<.07)
    assert.ok(hands[0].y-hands[1].y>.02)
    for (const side of body.sides) {
      const shin = new Line3(at(side.knee),at(side.ankle))
      for (const hand of hands) {
        const calf = shin.closestPointToPoint(hand,true,new Vector3())
        assert.ok(calf.y-hand.y>.06)
      }
      close(at(side.elbow).distanceTo(at(side.wrist)),.255)
    }
  })
})

test('the palms stack flat on a rip entry and separate below the surface', () => {
  const rig = bodyMeter((sides,p) => fitDivingArms(sides,p,{}))
  const at = joint => new Vector3().setFromMatrixPosition(joint.matrixWorld)
  for (const seq of [spring,platform]) {
    const entry = seq.find(s => s.phase==='water')
    const under = renderFrame(null,seq.find(s => s.phase==='water' && s.t>=.25),0)
    assert.ok(!seq.find(s => s.phase==='air').pose.clasp)
    close(entry.pose.clasp,1)
    rig.sole(fittedPose(entry.pose),entry.yaw,entry.angle,body => {
      const [a,b] = body.sides
      const gap = Math.abs(at(a.wrist).y-at(b.wrist).y)
      assert.ok(gap>.03 && gap<.05)
      for (const side of body.sides) {
        const palm = new Vector3(0,0,-side.s).transformDirection(side.wrist.matrixWorld)
        assert.ok(palm.y<-.97)
        assert.ok(side.s*(at(side.hand).z-at(side.wrist).z)<-.14)
        close(at(side.elbow).distanceTo(at(side.wrist)),.255)
      }
    })
    assert.ok(!under.pose.clasp)
    rig.sole(fittedPose(under.pose),under.yaw,under.angle,body => {
      const [a,b] = body.sides
      assert.ok(at(a.hand).distanceTo(at(b.hand))>.6)
    })
  }
})

test('a quarter twist unfolds the gathered puck arms before the turn', () => {
  const g = ready(10)
  g.press('ArrowRight')
  lock(g)
  g.advance(g.loadTime+.24)
  g.press('KeyA')
  g.advance(.24)
  const puck = frame(g)
  assert.ok(renderFrame(g,puck,0).pose.elbow>110)
  g.press('ArrowUp',.25)
  g.release('ArrowUp')
  g.advance(.10)
  const quarter = renderFrame(g,frame(g),0)
  assert.ok(g.twisting && !quarter.pose.wrap)
  assert.ok(quarter.pose.elbow<5)
  assert.ok(renderFrame(g,puck,0).pose.elbow>110)
})

test('a last-moment change of direction sweeps continuously into the next arm position', () => {
  for (const height of [3,10]) {
    const g = ready(height)
    g.press('ArrowRight')
    lock(g)
    while (g.phase==='walk' || g.phase==='hurdle') g.step()
    g.advance(g.loadTime-.045)
    g.release('ArrowRight')
    g.press('ArrowLeft')
    const a = frame(g)
    g.step()
    const b = frame(g)
    assert.ok(Math.abs(a.armBias-b.armBias)>.1)
    const end = renderFrame(g,a,releaseTick,b)
    close(end.pose.shoulder,b.pose.shoulder)
    close(end.pose.lean,b.pose.lean)
    close(end.airY,b.airY)
    g.advance(.05)
    assert.ok(g.phase==='air' && g.rotation>0 && g.takeoffCharge<.1)
  }
})

test('fractional replay preserves unwrapped turns and the exact water-contact pose', () => {
  const g = ready(10)
  const i = platform.findIndex(s => s.yaw>2*Math.PI)
  assert.ok(i>0)
  const a = platform[i-1], b = platform[i]
  const saved = structuredClone(a)
  const halfway = () => renderFrame(g,a,releaseTick/2,b)
  const sample = halfway()
  for (const key of ['x','airY','yaw','angle','total']) close(sample[key],(a[key]+b[key])/2)
  assert.ok(sample.yaw>6 && Math.abs(sample.angle)>Math.PI)
  const entry = platform.find(s => s.phase==='water')
  assert.equal(renderFrame(g,entry,0).pose,entry.pose)
  const below = renderFrame(g,platform.at(-1),0)
  assert.ok(below.pose.hip>entry.pose.hip+45 && below.pose.spread>entry.pose.spread+45)
  assert.deepEqual(halfway(),sample)
  assert.deepEqual(a,saved)
})

function jump(height,power,key) {
  const g = ready(height)
  if (power) {
    g.press('ArrowRight')
    while (g.charge<power) g.step()
    g.release('ArrowRight')
  }
  lock(g)
  g.advance(g.bottomTime)
  g.press('Space')
  g.release('Space')
  if (key) g.press(key)
  g.advance(5)
  assert.equal(g.phase,'water')
  return g.impact
}

test('same score, different splash for a vertical jump and a broadside impact', () => {
  const clean = platform.at(-1).impact
  const feet = jump(10,0), flat = jump(10,.5)
  assert.equal(feet.score,0)
  assert.equal(flat.score,0)
  assert.ok(clean.ok && clean.water.strength<.1)
  assert.ok(feet.water.strength>jump(5,0).water.strength)
  const [a,b,c] = [clean,feet,flat].map(hit => splashAt(hit,.2))
  assert.ok(b.height > 3*a.height && c.height > 1.5*b.height)
  assert.ok(c.width+c.length > 2*b.width && b.width > a.width)
  assert.ok(c.spread>.8 && b.spread<.1)
})

test('the splash example is a playable straight miss from each board and platform', () => {
  for (const height of [1,3,5,7.5,10]) {
    const seq = splashExample(height,meter,clips)
    const last = seq.at(-1)
    assert.equal(last.phase,'water')
    assert.equal(last.strike,null)
    assert.equal(last.lift.power,1)
    assert.equal(last.impact.score,0)
    assert.equal(last.impact.shape,'Straight')
    assert.ok(last.impact.water.spread>.95)
    assert.ok(Math.abs(last.impact.roll-270)<10)
    assert.ok(last.t>=1.1)
  }
})

test('overlapping limbs throw a tall compact splash instead of a flat sheet', () => {
  const tuck = splashAt(jump(10,1,'KeyS'),.2)
  const flat = splashAt(jump(10,.5),.2)
  assert.ok(tuck.strength>.85 && tuck.height>flat.height*.9)
  assert.ok(tuck.length<flat.length*.5)
})

test('the splash starts at contact, follows the body and closes after the heels', () => {
  for (const seq of [spring,platform]) {
    const entry = seq.find(s => s.phase==='water')
    const {impact:hit} = entry
    const {delay} = hit.water
    const first = splashAt(hit,0), returning = splashAt(hit,delay+.03)
    close(first.x,hit.x)
    close(first.height,0)
    close(first.bubbles,0)
    close(first.throat,0)
    close(returning.z,0)
    assert.ok(returning.throat>.9 && returning.bubbles>.5)
    const after = seq.find(s => s.phase==='water' && s.t>=delay)
    assert.ok(Math.abs(after.x-returning.x)<.02)
    assert.ok(after.airY<-.7)
    assert.ok(splashAt(hit,1.1).throat===0)
  }
})

test('seeking through entry keeps the ripple at impact and foam around the moving diver', () => {
  const scene = new Scene(), camera = new PerspectiveCamera()
  const update = poolWater(scene)
  const u = scene.getObjectByName('Pool surface').material.uniforms
  const model = bodyMeter((sides,p) => fitDivingArms(sides,p,{}))
  camera.position.set(4,3,8)
  function seek(raw) {
    const s = renderFrame(null,raw,0)
    return model.sole(fittedPose(s.pose,s.puckWeight),s.yaw,s.angle,(rig,c) => {
      rig.root.position.set(s.x-c.x,s.airY-c.y,-c.z)
      rig.root.updateMatrixWorld(true)
      update(s,rig,camera)
      rig.root.position.set(0,0,0)
      return u.waterline.value.clone()
    })
  }
  const first = spring.find(s => s.phase==='water')
  const touch = spring.find(s => s.phase==='water' && s.t>=.015)
  assert.equal(seek(first).length(),0)
  assert.equal(u.strength.value,0)
  assert.ok(seek(touch).z>0 && u.strength.value>0)
  const crossing = spring.find(s => s.phase==='water' && s.t>=.13)
  const rim = seek(crossing)
  close(u.origin.value.x,crossing.impact.x)
  assert.ok(rim.z>0 && rim.w>0 && Math.abs(rim.x-u.origin.value.x)>.12)
  assert.equal(seek(spring.at(-1)).length(),0)
  assert.equal(seek(first).length(),0)
  assert.equal(u.strength.value,0)
  assert.deepEqual(seek(crossing),rim)
  seek(spring[0])
  assert.equal(u.strength.value,0)
})

test('spray is identical on backward seeks and disappears off the water', () => {
  const scene = new Scene()
  const draw = entrySplash(scene,new Texture())
  const cloud = scene.getObjectByName('Entry spray')
  const sheet = scene.getObjectByName('Breaking water')
  const hit = jump(10,.5)
  const drops = () => {
    const mesh = cloud.geometry
    return mesh.getAttribute('drop').array.slice(0,mesh.instanceCount*4)
  }
  draw(hit,.21)
  assert.ok(sheet.visible && cloud.visible)
  const before = drops()
  assert.ok(before.length>400 && before.every(Number.isFinite))
  draw(hit,1.1)
  assert.ok(!sheet.visible && !cloud.visible)
  draw(hit,.21)
  assert.deepEqual(drops(),before)
  draw(null,0)
  assert.ok(!sheet.visible && !cloud.visible)
  assert.equal(drops().length,0)
})
