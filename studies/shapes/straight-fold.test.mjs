import test from 'node:test'
import assert from 'node:assert/strict'
import {Line3, MathUtils, Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {measure} from '../../web/anatomy.js'
import {castRig} from '../../web/visuals/rig.js'
import {figure, measurementBed} from './figure.js'
import {bodySampler, moments} from '../rotation/body.js'
import {foldStart, halfway} from './straight-fold.js'
import {frameLink, readPosition, takePath} from './links.js'
import {directions, pairs, recordings} from './motion.js'
import {workspaces} from './workspace.js'

const read = recordings(await savedClips())
const folds = ['straight-tuck', 'straight-pike']

test('a study link keeps the frame and camera without changing ordinary takes', () => {
  const library = workspaces(read, 'female')
  for (const id of folds) for (const direction of directions) {
    const route = '#' + id + '/' + direction
    const link = readPosition(route + '?motion=study')
    const initial = library.open(link)
    assert.equal(initial.frame, id === 'straight-tuck' ? 11 : 15)
    assert.equal(initial.rate, .1)
    assert.equal(readPosition(route).rate, 1)
    const camera = {azimuth: .32, polar: 1.6, zoom: 1.27}
    const position = {...link, rate: .25, frame: 0, camera}
    const href = frameLink('https://example.com/shapes.html', {...position, athlete: 'female'})
    assert.deepEqual(readPosition(new URL(href).hash), position)
    library.remember(initial, camera)
    assert.deepEqual(library.resume(link), {...initial, camera})
    assert.equal(library.resolve(library.open(readPosition(route))), read(id, direction))
  }
  for (const id of [...pairs, 'exit'].filter(id => !folds.includes(id))) {
    const ordinary = {id, direction: 'forward'}
    assert.ok(readPosition('#' + id + '/forward?motion=study').invalid)
    assert.throws(() => library.resolve({...ordinary, motion: 'study'}), RangeError)
    assert.throws(() => takePath({...ordinary, motion: 'study'}), RangeError)
  }
  for (const query of ['', 'motion=', 'motion=tuck', 'motion=study&motion=study', 'steady=2', 'steady=1&key=75']) {
    assert.ok(readPosition('#straight-tuck/backward?' + query).invalid)
  }
})

test('the Free Play side of a fold comparison shares its exact tick and uses the original recording', () => {
  const library = workspaces(read, 'male')
  for (const id of folds) for (const direction of directions) {
    const route = '#' + id + '/' + direction
    const reference = readPosition(route + '?motion=game')
    const original = read(id, direction)
    assert.equal(library.open(reference).rate, .1)
    assert.equal(library.resolve(reference), original)
    assert.notEqual(library.resolve({...reference, motion: 'study'}), original)
    const camera = {azimuth: -.3, polar: 1.55, zoom: 1.2}
    const position = {...reference, frame: original.frames.length - 1, rate: .25, camera}
    const hash = new URL(frameLink('https://example.com/shapes.html', position)).hash
    assert.deepEqual(readPosition(hash), position)
    assert.equal(library.resolve(library.open(readPosition(hash))), original)
    assert.equal(readPosition(route).motion, undefined)
  }
  assert.ok(readPosition('#takeoff-tuck/backward?motion=game').invalid)
})

test('both folds preserve incoming angular momentum, flight path and the final grip', () => {
  const library = workspaces(read, 'male')
  const sample = bodySampler(castRig('male'))
  for (const id of folds) for (const direction of directions) {
    const raw = read(id, direction)
    const before = JSON.stringify(raw)
    const options = {id, direction, motion: 'study'}
    const study = library.resolve(options)
    const {frames, step} = study
    assert.equal((frames.length - 1 - foldStart) * step, id === 'straight-pike' ? .14 : .1)
    assert.equal(frames.length, raw.frames.length)
    assert.equal(library.resolve(options), study)
    assert.equal(frames.at(-1).pose, raw.frames.at(-1).pose)
    let body = sample(raw.frames[foldStart].pose)
    const momentum = raw.frames[foldStart].spin * moments(body).I.elements[8]
    for (const [i, frame] of frames.entries()) {
      const source = raw.frames[i]
      if (i <= foldStart) {
        assert.equal(frame, source)
        continue
      }
      for (const key of ['x', 'airY', 'v', 'yaw', 't']) assert.equal(frame[key], source[key])
      const next = sample(frame.pose)
      const {I, A} = moments(body, next, step)
      const speed = (frame.visualAngle - frames[i-1].visualAngle) / step
      assert.ok(Math.abs(speed * I.elements[8] + A.z - momentum) < 1e-8, 'momentum at frame ' + i)
      assert.ok(speed * momentum > 0)
      body = next
    }
    assert.equal(JSON.stringify(raw), before)
  }
})

// Measure the fitted gymnast in the somersault frame. Compare changes
// in displacement between consecutive 5 ms ticks, including the stop.
function movement(actor, rig, take) {
  const point = joint => actor.pivot.worldToLocal(new Vector3().setFromMatrixPosition(joint.matrixWorld))
  const centers = []
  const orbit = joint => new Vector3().setFromMatrixPosition(joint.matrixWorld).sub(actor.pivot.position)
  const frames = take.frames.map((frame, i) => {
    const {fitted: p} = actor.place(frame)
    const center = measure(rig, 'center').center
    centers.push(center)
    // The held samples still include Free Play's release adjustment.
    if (i > foldStart) assert.ok(center.distanceTo(new Vector3(frame.x, frame.airY, 0)) < 1e-8)
    const chest = p.lean + p.lumbar + p.middle + p.chest
    const gaps = rig.sides.map(({knee, ankle, hand}) => {
      const shin = new Line3(point(knee), point(ankle))
      const palm = point(hand)
      return palm.distanceTo(shin.closestPointToPoint(palm, true, new Vector3()))
    })
    const shoulder = orbit(rig.joints.shoulder), hip = orbit(rig.joints.hip)
    const arm = orbit(rig.joints.elbow).sub(shoulder)
    const forearm = orbit(rig.joints.wrist).sub(orbit(rig.joints.elbow))
    const palm = orbit(rig.joints.hand).sub(orbit(rig.joints.wrist))
    return {chest, shoulder, knee: orbit(rig.joints.knee), torso: shoulder.clone().sub(hip),
      elbow: MathUtils.radToDeg(arm.angleTo(forearm)), wrist: MathUtils.radToDeg(forearm.angleTo(palm)),
      legs: hip.sub(orbit(rig.joints.ankle)), bend: p.knee, toe: point(rig.joints.toe),
      hand: point(rig.joints.hand), gap: Math.min(...gaps)}
  })
  frames.push(frames.at(-1))
  const peak = fn => Math.max(...frames.slice(2).map((c, i) => fn(c, frames[i+1], frames[i])))
  const change = key => peak((c, b, a) => c[key].clone().add(a[key]).addScaledVector(b[key], -2).length())
  return {centers, frames, hand: change('hand'), toe: change('toe'), reversal: peak((c, b) => b.chest - c.chest),
    bend: peak((c, b) => c.bend - b.bend), gap: Math.min(...frames.map(f => f.gap))}
}

// Signed travel in the camera's side plane. Take the centre out of
// the measurement but leave the somersault in.
function turn(a, b) {
  return MathUtils.radToDeg(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y))
}

test('the chest leads forward and the legs lead backward with no counter-swing of either body line', () => {
  for (const athlete of ['male', 'female']) {
    const library = workspaces(read, athlete)
    const rig = castRig(athlete)
    const actor = figure(rig, measurementBed())
    for (const id of folds) for (const direction of directions) {
      const original = movement(actor, rig, read(id, direction))
      const take = library.resolve({id, direction, motion: 'study'})
      const study = movement(actor, rig, take)
      const first = study.frames[foldStart], mid = study.frames[halfway(take)]
      const pike = id === 'straight-pike'
      const shoulder = turn(first.shoulder, mid.shoulder)
      const knee = turn(first.knee, mid.knee)
      const forward = direction === 'forward'
      if (pike) {
        const torso = turn(first.torso, mid.torso), legs = turn(first.legs, mid.legs)
        if (forward) assert.ok(torso < -70 && Math.abs(legs) < 10)
        else assert.ok(legs > 70 && Math.abs(torso) < 10)
        for (const [i, f] of study.frames.entries()) {
          assert.equal(f.bend, 0)
          assert.ok(f.wrist < 40, 'wrist over-flexed at frame ' + i)
          if (i > foldStart) assert.ok(f.elbow >= study.frames[i-1].elbow, 'elbow straightened at frame ' + i)
        }
      } else if (forward) {
        assert.ok(shoulder < -30 && Math.abs(knee) < 5)
      } else {
        assert.ok(knee > 50 && shoulder < knee / 2)
      }
      for (let i = foldStart + 1; i < take.frames.length; i++) {
        for (const key of ['torso', 'legs', 'shoulder']) {
          const rotation = turn(study.frames[i-1][key], study.frames[i][key])
          assert.ok(forward ? rotation < 0 : rotation > 0, key + ' reversed at frame ' + i)
        }
      }
      study.centers.forEach((p, i) => assert.ok(p.distanceTo(original.centers[i]) < 1e-8, 'center at frame ' + i))
      assert.ok(study.reversal < 1e-8)
      assert.ok(study.hand < original.hand && study.toe < original.toe)
      assert.ok(study.bend < 12.5)
      assert.ok(study.gap > (pike ? .11 : .14))
    }
  }
})
