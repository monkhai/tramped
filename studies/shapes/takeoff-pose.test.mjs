import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {measure} from '../../web/anatomy.js'
import {createPalette} from '../../web/cast/palette.js'
import {unpackAthlete} from '../../web/cast/unpack.js'
import {castRig} from '../../web/visuals/rig.js'
import {gravity} from '../rotation/contact.js'
import {createTrampoline} from '../trampoline/model.js'
import {figure} from './figure.js'
import {contactTake} from './contact-pose.js'
import {keyStep, maxKeyMs, recordings, shapes} from './motion.js'
import {workspaces} from './workspace.js'
import {frameLink, readPosition, takePath} from './links.js'

const read = recordings(await savedClips())

test('shared key timing belongs only to backward takeoffs and restores the exact delayed frame', () => {
  const library = workspaces(read, 'female')
  const camera = {azimuth: .41, polar: 1.34, zoom: 1.12}
  const position = {id: 'takeoff-pike', direction: 'backward', frame: 127, keyMs: 225, rate: .25, camera}
  const link = new URL(frameLink('https://local.test/shapes.html', {...position, athlete: 'female'}))
  assert.deepEqual(readPosition(link.hash), position)
  const loaded = library.open(readPosition(link.hash))
  assert.equal(loaded.frame, 127)
  assert.equal(library.resolve(loaded).keyFrame, 83)
  library.remember(loaded)
  assert.equal(library.resume(position).keyMs, 225)
  const early = library.open(readPosition('#takeoff-pike/backward/127/0.25'))
  assert.equal(early.keyMs, 0)
  assert.equal(early.frame, loaded.frame)
  assert.equal(library.resolve(early).arrival, 100)
  assert.equal(library.resolve(loaded).arrival, 145)
  assert.equal(library.resolve(loaded).frames.length, 161)
  for (const route of ['takeoff-pike/forward', 'entry/visible', 'tuck-straight/backward']) {
    assert.equal(readPosition('#' + route + '?key=15').invalid, true)
  }
  for (const ms of [-5, 1, 301, 305, NaN]) {
    assert.equal(readPosition('#takeoff-tuck/backward?key=' + ms).invalid, true)
    assert.throws(() => library.resolve({...position, keyMs: ms}), RangeError)
  }
})

test('twist arm positions share one timeline and stay local to backward twist links', () => {
  const library = workspaces(read, 'male')
  const base = '#takeoff-twist/backward/91/0.25/0.8,1.45,1.2'
  const bent = library.open(readPosition(base + '?key=75'))
  assert.equal(bent.arms, 'bent')
  assert.throws(() => library.resolve({...bent, arms: 'low'}), RangeError)
  const straight = {...bent, arms: 'straight'}
  const link = new URL(frameLink('https://local.test/shapes.html', {...straight, athlete: 'male'}))
  assert.equal(link.hash, base + '?key=75&arms=straight')
  assert.deepEqual(library.open(readPosition(link.hash)), straight)
  assert.deepEqual(library.open(readPosition(base + '?arms=straight&key=75')), straight)
  assert.equal(library.open(readPosition(base + '?arms=straight')).keyMs, 0)
  library.remember(straight)
  assert.deepEqual(library.resume({direction: 'backward'}), straight)
  for (const path of ['takeoff-twist/forward', 'takeoff-tuck/backward', 'pike-twist/backward', 'entry/blind']) {
    assert.ok(readPosition('#' + path + '?arms=straight').invalid)
    assert.throws(() => takePath({...readPosition('#' + path), arms: 'straight'}), RangeError)
    assert.throws(() => library.resolve({...readPosition('#' + path), arms: 'straight'}), RangeError)
  }
  for (const query of ['arms=', 'arms=low', 'arms=straight&arms=bent', 'arms=bent&key=8', 'key=5&key=10', 'extra=1']) {
    assert.ok(readPosition(base + '?' + query).invalid)
  }
})

test('a fold starts on the tick after the press, from the extension still left in the set', () => {
  const library = workspaces(read, 'male')
  const take = (shape, keyMs) => library.resolve({id: 'takeoff-' + shape, direction: 'backward', keyMs})
  const waiting = take('pike', maxKeyMs)
  const ribs = p => p.lumbar + p.middle + p.chest
  for (const shape of ['pike', 'tuck']) {
    for (const delay of [0, 25, 75, 155, 240, maxKeyMs]) {
      const {frames, keyFrame} = take(shape, delay)
      assert.deepEqual(frames[keyFrame], waiting.frames[keyFrame])
      const start = frames[keyFrame].pose
      const next = frames[keyFrame + 1].pose
      assert.ok(next.hip + next.lean > start.hip + start.lean)
      assert.ok(next.shoulder < start.shoulder)
      assert.ok(ribs(next) > ribs(start))
      if (shape === 'tuck') assert.ok(next.knee > 0)
      const folding = frames[keyFrame + 10].pose
      assert.ok(ribs(folding) > 0, 'ribs have passed through neutral within 50 ms')
      assert.ok(folding.hip + folding.lean > 8, 'the hips are already closing')
    }
  }
})

const point = joint => new Vector3().setFromMatrixPosition(joint.matrixWorld)

// Root rotation can hide a stalled torso. Measure the rendered lines
// in profile, including the shoulder's orbit about the centre of mass.
function checkFold(rig, position, previous, i) {
  const {hip, shoulder, ankle} = rig.joints
  const center = measure(rig, 'center').center
  assert.ok(center.distanceTo(position) < 1e-6, 'rotation about the fitted mass centre at ' + i)
  const torso = point(shoulder).sub(point(hip))
  const legs = point(hip).sub(point(ankle))
  const orbit = point(shoulder).sub(center)
  const current = {torso, legs, orbit}
  if (previous) {
    for (const key in current) {
      const a = previous[key], b = current[key]
      // The signed cross product keeps its sign through the ±π wrap.
      assert.ok(a.x * b.y - a.y * b.x > 0, key + ' keeps rotating backward at ' + i)
    }
  }
  // A late press can carry the torso past upside down before the grip.
  // After inversion the opposite side of the screen is forward.
  if (torso.x <= 0) assert.ok(point(hip).x > center.x, 'hips stay ahead of centre at ' + i)
  return current
}

// Verify the dressed rig through the last supported tick and the whole
// flight. A smooth root alone can still hide a hand or toe snapping.
function checkFlight(take, athlete, t) {
  const bed = createTrampoline(), rig = castRig(athlete)
  t.after(() => bed.dispose())
  const actor = figure(rig, bed)
  const {frames, lift, step} = take
  const release = frames[lift]
  const joints = rig.sides.flatMap(side => [side.hand, side.toe])
  const before = actor.place(frames[lift - 1]).position.x
  const origin = actor.place(release).position.clone()
  const dx = origin.x - before
  assert.ok(dx < 0, 'drift is backward at liftoff')
  const folding = take.id === 'takeoff-pike' || take.id === 'takeoff-tuck'
  let last, velocity, lastLocal, localVelocity, previousLeg, previousArch, previousFold, previousChest
  let previousAxis
  for (let i = lift - 1; i < frames.length; i++) {
    const {position, state, fitted} = actor.place(frames[i])
    if (folding && i >= lift && i <= take.arrival) {
      previousFold = checkFold(rig, position, previousFold, i)
    }
    const points = joints.map(j => point(j).sub(position))
    if (take.fullTwist) {
      // Check the underlying limbs separately from the rigid rotation.
      if (i > lift) assert.equal(-actor.pivot.rotation.y, state.visualYaw)
      const inverse = actor.pivot.quaternion.clone().invert()
      const local = points.map(p => p.clone().applyQuaternion(inverse))
      const delta = lastLocal && local.map((p, j) => p.clone().sub(lastLocal[j]))
      if (i > lift + 1) assert.ok(delta.every((d, j) => d.distanceTo(localVelocity[j]) < .018), 'twist joint jump at ' + i)
      lastLocal = local
      localVelocity = delta
      const shoulders = point(rig.sides[0].shoulder).lerp(point(rig.sides[1].shoulder), .5)
      const chest = shoulders.clone().sub(point(rig.joints.hip))
      if (i > lift) assert.ok(previousChest.cross(chest).z > 0, 'chest keeps rotating at ' + i)
      previousChest = chest
      // Unwinding the arch changes how much of the flip is visible.
      // Measure the shoulder-to-ankle line in profile, even on a late tap.
      if (i >= take.keyFrame && i <= take.quarterTwist) {
        const ankles = point(rig.sides[0].ankle).lerp(point(rig.sides[1].ankle), .5)
        const axis = shoulders.sub(ankles).setZ(0)
        if (previousAxis) {
          const flip = Math.atan2(previousAxis.x * axis.y - previousAxis.y * axis.x, previousAxis.dot(axis))
          const twist = state.visualYaw - (frames[i - 1].visualYaw ?? 0)
          assert.ok(twist > 0 && twist < 2.4 * flip, 'twist should follow the visible flip at ' + i)
        }
        previousAxis = axis
      }
    }
    const arch = Math.max(0, -(fitted.upperChest ?? 0))
    if (i === lift) {
      assert.deepEqual([fitted.lumbar, fitted.middle, fitted.chest, fitted.upperChest], [0, -6, -8, -12])
      assert.ok(arch > previousArch)
    } else if (i > lift) {
      assert.ok(arch < previousArch || !arch, 'the upper ribs never arch again in flight at ' + i)
      assert.ok(fitted.lumbar >= 0)
    }
    previousArch = arch
    if (i <= lift + 16) {
      const {hip, ankle} = rig.joints
      const shoulders = point(rig.sides[0].shoulder).lerp(point(rig.sides[1].shoulder), .5)
      const torso = shoulders.sub(point(hip))
      const leg = point(hip).sub(point(ankle))
      const pitch = Math.atan2(-leg.x, leg.y)
      const bend = (Math.atan2(-torso.x, torso.y) - pitch) * 180 / Math.PI
      if (previousLeg !== undefined) assert.ok(pitch > previousLeg, 'legs keep turning through the set at ' + i)
      if (i === lift) assert.ok(bend > 11 && bend < 12, 'visible arch at toe-off')
      previousLeg = pitch
    }
    const delta = last && points.map((p, j) => p.clone().sub(last[j]))
    if (i > lift) {
      const elapsed = (i - lift) * step
      const rise = elapsed * (release.v - gravity * elapsed / 2)
      assert.ok(state.clearance > 0, 'both feet leave the bed')
      assert.ok(Math.abs(position.x - origin.x - dx * (i - lift)) < 1e-8, 'no horizontal jump at ' + i)
      assert.ok(Math.abs(position.y - origin.y - rise) < 1e-8, 'ballistic flight at ' + i)
      // Check world-space starts through the overhead block. During
      // the fast sweep the hands trace a much tighter arc around the
      // turning body, so check their motion in body space above.
      if (!take.fullTwist || i <= take.eighthTwist) {
        assert.ok(delta.every((d, j) => d.distanceTo(velocity[j]) < .018), 'smooth hand and toe paths at ' + i)
      }
    }
    last = points
    velocity = delta
  }
}

for (const athlete of ['male', 'female']) {
  const library = workspaces(read, athlete)
  test(athlete + ' twists with a long sweep or a direct diagonal pull from the same set', t => {
    const rig = castRig(athlete)
    const straightEnd = read('takeoff-straight', 'backward').frames.at(-1).pose
    for (const keyMs of [0, 150, maxKeyMs]) {
      const route = {id: 'takeoff-twist', direction: 'backward', keyMs}
      const bent = library.resolve(route)
      const straight = library.resolve({...route, arms: 'straight'})
      assert.equal(library.resolve({...route, arms: 'bent'}), bent)
      const start = bent.keyFrame
      assert.deepEqual(straight.frames.slice(0, start + 1), bent.frames.slice(0, start + 1))
      assert.equal(straight.arrival, bent.arrival)
      assert.deepEqual(straight.frames.map(f => f.yaw), bent.frames.map(f => f.yaw))
      assert.deepEqual(straight.frames.map(f => f.visualYaw), bent.frames.map(f => f.visualYaw))
      assert.deepEqual(straight.frames.at(-1).pose, straightEnd)
      assert.ok(straight.frames.slice(start).every(f => f.pose.elbow < 10 && !f.pose.twistPull))
      if (keyMs !== maxKeyMs) checkFlight(straight, athlete, t)
      for (const take of [bent, straight]) {
        const wrists = i => {
          const fitted = rig.applyPose(take.frames[i].pose, true)
          const height = rig.sides.map(s => s.shoulder.parent.worldToLocal(point(s.wrist)).y)
          return {height, arch: -(fitted.middle + fitted.chest + (fitted.upperChest ?? 0))}
        }
        const eighth = wrists(take.eighthTwist)
        const quarter = wrists(take.quarterTwist)
        assert.ok(eighth.height.every(h => h > .60 && h < .72), 'both hands descending but still high')
        assert.ok(quarter.height.every(h => h < .32), 'both arms close through the quarter')
        if (keyMs === 0) assert.ok(eighth.arch > 5, 'the turn carries the takeoff arch')
        if (keyMs === maxKeyMs) assert.ok(eighth.arch === 0, 'no second arch on a late tap')
        assert.ok(quarter.arch <= 0 && quarter.arch > -.2, 'the spine passes through neutral at the quarter')
      }
      // Compare in chest space. A downward sweep in world coordinates
      // can hide the fists first passing the shoulder and rising again.
      let previous
      for (let i = start; i <= bent.arrival; i++) {
        rig.applyPose(bent.frames[i].pose, true)
        const points = rig.sides.flatMap(s => [s.wrist, s.hand].map(j => s.shoulder.parent.worldToLocal(point(j))))
        if (previous) points.forEach((p, j) => assert.ok(p.y <= previous[j].y + .0002, 'hand rises at ' + i))
        if (i === bent.eighthTwist) {
          const [right, , left] = points
          assert.ok((right.z + left.z) / 2 > .02, 'hands already biased right above the head')
        }
        if (i === bent.quarterTwist) {
          const [right, , left] = points
          assert.ok((right.z + left.z) / 2 > .075, 'both hands keep traveling toward the right shoulder')
        }
        previous = points
      }
    }
  })

  test(athlete + ' carries both hands through the quarter and rounds the upper back only in the bent hold', () => {
    const rig = castRig(athlete)
    const [right, left] = rig.sides
    for (const keyMs of [0, 150, maxKeyMs]) for (const arms of ['bent', 'straight']) {
      const take = library.resolve({id: 'takeoff-twist', direction: 'backward', keyMs, arms})
      let last, rounding = 0
      for (let i = take.eighthTwist; i <= take.fullTwist; i++) {
        const {pose, visualYaw} = take.frames[i]
        const fit = rig.applyPose(pose, true)
        // Looking down the long axis removes the somersault. A steady
        // root can otherwise hide the fists turning the opposite way.
        const current = {}
        for (const key of ['shoulder', 'elbow', 'wrist', 'hand']) {
          const span = point(right[key]).sub(point(left[key]))
          current[key] = visualYaw + Math.atan2(-span.x, span.z)
          if (last) {
            const step = current[key] - last[key]
            assert.ok(step > 0 && step < .14, key + ' stalls or snaps at ' + i)
          }
        }
        last = current
        if (i < take.quarterTwist) continue
        const curve = fit.middle + fit.chest + (fit.upperChest ?? 0)
        assert.equal(fit.lumbar, 0)
        assert.equal(fit.hip + fit.lean, 0)
        assert.equal(fit.knee, 0)
        if (arms === 'straight') assert.equal(curve, 0)
        else {
          assert.ok(i <= take.arrival ? curve >= rounding : curve <= rounding, 'one continuous round and release')
          if (i === take.arrival) {
            const chest = point(right.shoulder).lerp(point(left.shoulder), .5).sub(point(rig.joints.hip))
            assert.ok(chest.x > .035 && chest.x < .06, 'the chest comes slightly forward over the hips')
          }
          rounding = curve
        }
      }
      assert.equal(rounding, 0)
    }
  })

  for (const arms of ['bent', 'straight']) test(athlete + ' shoulder surfaces stay continuous through a ' + arms + '-arm twist', t => {
    const {frames, lift, arrival} = library.resolve({id: 'takeoff-twist', direction: 'backward', arms})
    const rig = castRig(athlete), palette = createPalette(rig)
    const file = new URL('../../web/cast/' + athlete + '.bin', import.meta.url)
    const mesh = unpackAthlete(readFileSync(file), rig.female)
    t.after(() => mesh.dispose())
    // A flip between +180° and -180° can leave the bones in place but
    // select an entirely different shoulder correction for one frame.
    const {castRow} = mesh.attributes
    const rows = []
    for (let i = 0; i < castRow.count; i++) if (castRow.getX(i) > 0) rows.push(i)
    assert.ok(rows.length)
    const previous = rows.map(() => new Vector3())
    const velocity = rows.map(() => new Vector3())
    const p = new Vector3(), delta = new Vector3()
    for (let i = lift - 1; i <= arrival; i++) {
      const frame = frames[i]
      palette.update(null, null, rig.applyPose(frame.pose, true), frame)
      let change = 0
      for (let j = 0; j < rows.length; j++) {
        palette.point(mesh, rows[j], p)
        delta.subVectors(p, previous[j])
        change = Math.max(change, delta.distanceTo(velocity[j]))
        previous[j].copy(p)
        velocity[j].copy(delta)
      }
      if (i > lift) assert.ok(change < .020, 'shoulder surface jumps at ' + i + ' by ' + change + ' m')
    }
  })

  test(athlete + ' keeps moving up and turning until the key, then gathers without a second arch', t => {
    const take = (shape, keyMs) => library.resolve({id: 'takeoff-' + shape, direction: 'backward', keyMs})
    const held = take('straight', maxKeyMs)
    const at = held.lift + 150 / keyStep
    assert.equal(held.frames[at].pose.shoulder, 180)
    assert.ok(take('straight', 0).frames[at].pose.shoulder < 100)
    assert.ok(take('tuck', 0).frames[at].pose.knee > 100)
    assert.equal(take('tuck', 150).frames[at].pose.knee, 0)
    for (const shape of shapes) {
      const early = take(shape, 0)
      const delayed = take(shape, 150)
      assert.equal(delayed.keyFrame, at)
      const waiting = take(shape, maxKeyMs)
      assert.deepEqual(delayed.frames.slice(0, at + 1), waiting.frames.slice(0, at + 1))
      if (shape !== 'twist') {
        assert.deepEqual(delayed.frames.slice(0, at + 1).map(f => f.pose), held.frames.slice(0, at + 1).map(f => f.pose))
      }
      assert.equal(delayed.frames.length, early.frames.length, 'same filmstrip extent at every key time')
      assert.deepEqual(delayed.frames.at(-1).pose, early.frames.at(-1).pose)
      if (shape === 'twist') {
        assert.ok(delayed.frames[delayed.arrival].yaw >= Math.PI && delayed.frames[delayed.arrival - 1].yaw < Math.PI)
      } else {
        assert.equal(delayed.arrival - early.arrival, at - held.lift)
      }
      assert.notEqual(early.frames[at].angle, delayed.frames[at].angle)
      checkFlight(delayed, athlete, t)
    }
  })
  for (const shape of ['straight', 'pike', 'tuck', 'twist']) {
    const id = 'takeoff-' + shape
    test(`${athlete} backward ${id} follows the approved exit to the saved shape`, t => {
      const stock = read(id, 'backward')
      const exit = read('exit', 'backward')
      const original = structuredClone(stock)
      const originalExit = structuredClone(exit)
      const approved = contactTake(exit, athlete)
      const route = '#' + id + '/backward'
      const position = library.open(readPosition(route))
      const take = library.resolve(position)
      assert.equal(position.rate, .1)
      assert.equal(library.resolve(readPosition(route + '/v1')), take)
      assert.equal(library.open(readPosition(route + '/999')).frame, take.frames.length - 1)
      assert.equal(library.resolve({id, direction: 'forward'}), read(id, 'forward'))

      assert.equal(take.id, id)
      assert.equal(take.direction, 'backward')
      assert.equal(take.lift, 38)
      assert.equal(take.lift, approved.lift)
      assert.deepEqual(take.frames.slice(0, take.lift + 1), approved.frames)

      const airborne = take.frames.slice(take.lift + 1)
      assert.ok(airborne.length > original.frames.length - original.lift - 1)
      assert.equal(take.arch, take.lift)
      if (shape === 'straight') assert.equal(position.frame, take.lift + 150 / keyStep)
      const arch = take.frames[take.arch].pose
      assert.ok(Math.abs(arch.hip + arch.lean + 3.5) < 1e-8)
      assert.ok(airborne.every(({pose}) => pose.hip + pose.lean >= -3.5 - 1e-8),
        'the arch adds no hip extension to the approved exit')
      assert.ok(airborne.every(f => f.pose.lumbar >= 0), 'no lower-back arch')
      assert.ok(airborne.every((f, i) => f.visualAngle > take.frames[take.lift + i].visualAngle),
        'the gymnast keeps turning backward through the set and fold')
      if (shape === 'twist') {
        assert.ok(take.frames[take.arrival - 1].yaw < Math.PI && take.frames[take.arrival].yaw >= Math.PI)
        const high = take.frames[take.eighthTwist].pose
        const pulling = take.frames[take.quarterTwist].pose
        assert.ok(high.shoulder > 145 && high.elbow < 35, 'high reach through the first eighth')
        assert.ok(pulling.elbow > 60 && pulling.shoulder < 110, 'the elbows lead the hands down')
        assert.ok(airborne.every(({pose}) => !pose.lumbarSide && !pose.leanSide), 'no forced side bend')
        assert.ok(airborne.every((f, i) => f.yaw >= take.frames[take.lift + i].yaw), 'no reverse twist')
        assert.equal(take.frames[take.fullTwist].yaw, 2 * Math.PI)
        assert.ok(take.frames[take.fullTwist - 1].yaw < 2 * Math.PI)
        assert.ok(Math.abs(airborne.at(-1).yaw - 2 * Math.PI) < 1e-8)
      } else {
        assert.ok(airborne.every(f => Math.abs(f.yaw) < 1e-8))
      }
      const end = take.frames[take.arrival].pose
      if (shape !== 'twist') assert.deepEqual(airborne.at(-1).pose, end)
      const saved = original.frames.at(-1).pose
      assert.deepEqual(end, shape === 'twist' ? {...saved, middle: 4, chest: 4, upperChest: 4, neck: -3} : saved)
      assert.ok(airborne.every(({pose}) => pose.ankle > 0), 'ankles stay pointed')
      if (shape === 'straight' || shape === 'pike') {
        assert.ok(airborne.every(({pose}) => pose.knee === 0), 'knees stay straight')
      }
      if (shape === 'tuck') {
        assert.ok(airborne.slice(0, -1).some(({pose}) => pose.hip > 0 && pose.knee > 0), 'curls into tuck')
      }
      if (shape === 'twist') {
        assert.equal(end.twistPull, 1)
        assert.deepEqual(take.frames[take.fullTwist].pose, read('takeoff-straight', 'backward').frames.at(-1).pose)
      }

      checkFlight(take, athlete, t)
      assert.deepEqual(stock, original)
      assert.deepEqual(exit, originalExit)
    })
  }
}
