import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter, poses} from '../../web/flight.js'
import {RecordedFlight, replayRun, runLog} from '../../web/run-log.js'
import {springFrame} from '../../web/visuals/spring-frame.js'
import {frontView} from '../../web/visuals/front.js'
import {seatView} from '../../web/visuals/seat.js'
import {reach} from '../../web/film/reach.js'
import {contactSheet} from '../../web/visuals/contact.js'
import {castRig} from '../../web/visuals/rig.js'
import {createTrampoline, TRAMPOLINE} from '../trampoline/model.js'
import {figure} from './figure.js'
import {contactMotion, examples} from './free-play.js'
import {trialInput} from './entry-settings.js'

const meter = bodyMeter()
const {clips} = session(poses, await savedClips())
const x = joint => joint.matrixWorld.elements[12]
const y = joint => joint.matrixWorld.elements[13]
const angle = (a, b) => Math.atan2(x(b) - x(a), y(b) - y(a)) * 180 / Math.PI

// Exercise the live draw path, including the callback that samples the
// fitted webbing. A pose alone can't detect a moving or teleporting pivot.
function playback(t, athlete = 'male') {
  const rig = castRig(athlete), bed = createTrampoline()
  t.after(() => bed.dispose())
  const actor = figure(rig, bed)
  const surface = contactSheet(bed, TRAMPOLINE.height)
  const review = contactMotion(athlete)
  const {hip, shoulder, ankle} = rig.joints
  return (input, end, draw = () => true, fraction = 0, checkSole = false) => {
    const game = new RecordedFlight(meter, clips)
    game.settings.controlledTravel = true
    const sole = checkSole && measureSlip(rig, bed)
    const frames = []
    for (let i = 0; i <= end; i++) {
      input(game, i)
      game.step()
      assert.notEqual(game.phase, 'miss', game.notice + ' at ' + i)
      if (!draw(i)) continue
      game.buffer = fraction * game.stepSize
      const frame = springFrame(game)
      const yaw = frame.yaw
      const {stroke, count, incomingSpin} = game
      Object.assign(frame, surface(frame), {time: game.total - game.stepSize * (1 - fraction),
        stroke, count, incomingSpin, touchPose: stroke?.touch})
      const source = frame.frontWeight ? frontView(frame, bed.heightAt, rig.female) : seatView(frame, bed.heightAt)
      const ordinary = reach(source, frame)
      const draft = review(game, frame, ordinary)
      if (draft) frame.frontWeight = frame.seatWeight = 0
      else frame.displayPose = ordinary
      const {position, fitted} = actor.place(frame, draft?.place)
      const pose = draft?.pose ?? ordinary
      const facing = Math.sign(Math.cos(frame.yaw))
      game.buffer = 0
      frames.push({i, count, x: position.x, y: position.y, solverX: frame.x, facing, spin: game.spin,
        turn: (frame.yaw - game.startYaw) * 180 / Math.PI, rawTurn: (yaw - game.startYaw) * 180 / Math.PI,
        elbow: pose.elbow, pull: pose.twistPull ?? 0,
        alignment: (frame.visualAngle - frame.angle) * 180 / Math.PI,
        ...checkSole && sole(),
        chest: facing * angle(hip, shoulder), line: facing * angle(ankle, shoulder),
        leg: facing * angle(ankle, hip), ankleX: x(ankle), toeX: x(rig.joints.toe), spine: pose.lumbar + pose.middle + pose.chest,
        fold: pose.hip + pose.lean, shoulder: pose.shoulder, knee: pose.knee, ankle: pose.ankle,
        upperChest: fitted.upperChest ?? 0, fittedShoulder: fitted.shoulder,
        planted: !!frame.planted, draft: !!draft, point: frame.forefootPoint ?? 0})
    }
    return {game, frames}
  }
}

function back(charge, shape, open) {
  return somersault('ArrowLeft', charge, shape, open)
}

function somersault(arrow, charge, shape, open) {
  return (game, i) => {
    if (!i) game.press('Space')
    if (i === 31) game.press(arrow)
    if (i === 31 + charge) {
      game.release(arrow)
      if (shape) game.press(shape)
    }
    if (i === open) game.release(shape)
  }
}

function checkEntry(frames) {
  const first = frames.findIndex(f => f.planted)
  assert.ok(first > 1, 'contact follows the approach')
  const bottom = frames.reduce((a, b) => a.y < b.y ? a : b)
  assert.ok(bottom.i > frames[first].i && bottom.planted)
  for (let j = 1; j < frames.length && frames[j].i <= bottom.i; j++) {
    const a = frames[j - 1], b = frames[j]
    assert.ok(b.chest < a.chest + 1e-6, 'chest dips on tick ' + b.i + ' from ' + a.chest + ' to ' + b.chest)
    if (j > first) assert.ok(b.knee <= a.knee + 1e-6, 'knee bends again on tick ' + b.i)
    assert.ok(Math.abs(b.shoulder - a.shoulder) < 8, 'arm snaps on tick ' + b.i)
  }
  assert.ok(Math.abs(bottom.knee) < 1e-6)
  assert.ok(Math.abs(bottom.shoulder - 180) < 1e-6)
  return frames[first]
}

for (const athlete of ['male', 'female']) {
  test(athlete + ' joins the next rising key on under, neutral and over-rotated backs', t => {
    const play = playback(t, athlete)
    const contacts = [examples.under.input, back(82), examples.over.input].map(input => {
      const {frames} = play(input, 490, i => i >= 385)
      const touch = checkEntry(frames)
      for (let j = 1; frames[j].i <= touch.i; j++) {
        assert.ok(frames[j].line < frames[j - 1].line, 'turn reversed before touch on tick ' + frames[j].i)
      }
      return touch
    })
    const [under, normal, over] = contacts
    assert.ok(under.chest > normal.chest + 3 && normal.chest > over.chest + 3)
    assert.ok(under.shoulder < normal.shoulder && normal.shoulder < over.shoulder)
    assert.ok(Math.abs(normal.knee - 22) < 1e-6)
  })
}

test('late tuck, pike and layout openings skip the low chest keys on doubles', t => {
  const play = playback(t)
  for (const [charge, shape, release] of [[78, 'KeyS', 340], [82, 'KeyD', 370], [77, 'KeyD', 380],
    [100, 'KeyF', 390], [89, 'KeyF', 413], [87, 'KeyF', 417]]) {
    const {frames} = play(back(charge, shape, release), 490, i => i >= 390)
    const touch = checkEntry(frames)
    assert.ok(touch.chest < 23 && touch.chest > 0)
  }
})

test('a late tuck release carries the grip and falling speed through the first loaded frames', t => {
  const play = playback(t)
  for (const arrow of ['ArrowRight', 'ArrowLeft']) {
    const input = somersault(arrow, 100, 'KeyS', 425)
    const {frames} = play(input, 458, i => i >= 425, 0, true)
    const touch = frames.findIndex(f => f.planted)
    assert.ok(touch > 10 && frames[touch - 1].gap > .001)
    for (let j = 1; j < frames.length; j++) {
      const a = frames[j - 1], b = frames[j]
      assert.ok(Math.abs(b.fittedShoulder - a.fittedShoulder) < 8, 'grip snaps on ' + b.i)
      if (j >= touch) assert.ok(Math.abs(b.gap) < .0001, 'unloaded foot on ' + b.i)
      if (j > 1) assert.ok(Math.abs(b.y - 2 * a.y + frames[j - 2].y) < .008, 'impact skips on ' + b.i)
    }
    // The sole can hit the sheet and lift back off between whole ticks.
    const edge = frames[touch - 1].i
    const mid = play(input, edge, i => i === edge, .375).frames[0]
    const expected = .625 * frames[touch - 1].y + .375 * frames[touch].y
    assert.ok(Math.abs(mid.y - expected) < .002, 'foot catches between ticks on ' + arrow)
  }
})

test('a front opens into the next blind key without a second swing of the chest or arms', t => {
  const play = playback(t)
  for (const [charge, shape, release] of [[64, 'KeyD', 396], [70, 'KeyD', 390], [70, 'KeyD', 392], [89, 'KeyD', 360],
    [82, 'KeyF', 421], [100, 'KeyF', 381], [100, 'KeyS', 422]]) {
    const input = somersault('ArrowRight', charge, shape, release)
    const {frames} = play(input, 485, i => i >= 350)
    const first = frames.findIndex(f => f.draft)
    const touch = frames.findIndex(f => f.planted)
    const low = frames.reduce((a, b) => a.y < b.y ? a : b)
    assert.ok(first > 1 && touch > first && low.i > frames[touch].i)
    for (let j = first; frames[j].i <= low.i; j++) {
      const [p, a, b] = frames.slice(j - 2, j + 1)
      if (j > first) {
        // A late pike can be a few degrees past vertical already.
        const direction = Math.sign(frames[first].chest)
        assert.ok(direction * (b.chest - a.chest) < 1e-5, 'chest doubles back on tick ' + b.i)
        if (j <= touch) assert.ok(b.line > a.line, 'turn reverses on tick ' + b.i)
        else assert.ok(Math.abs(b.ankleX - a.ankleX) < 1e-6)
      }
      assert.ok(Math.abs(b.shoulder - a.shoulder) < 8, 'arm jumps on tick ' + b.i)
      if (shape === 'KeyD' && j > first + 1 && j <= touch) {
        assert.ok(Math.abs(b.ankleX - 2 * a.ankleX + p.ankleX) < .012, 'leg whips on tick ' + b.i)
      }
    }
  }
})

function sameDraws(dense, sparse) {
  assert.ok(sparse.length && sparse.length < dense.length)
  for (const f of sparse) {
    const expected = dense[f.i - dense[0].i]
    assert.equal(f.planted, expected.planted, 'different support at ' + f.i)
    for (const k of ['line', 'chest', 'shoulder', 'elbow', 'turn', 'pull', 'ankle', 'toeX', 'x', 'y', 'alignment']) {
      assert.ok(Math.abs(f[k] - expected[k]) < 1e-6, k + ' changes at tick ' + f.i)
    }
  }
}

function preview(input, settings = {}) {
  return (game, i) => {
    if (!i) Object.assign(game.settings, {entryTime: 220, entryStart: 62, entryLimit: 25}, settings)
    input(game, i)
  }
}

test('live entry waits for release, predicted time to contact and remaining angle', t => {
  const play = playback(t)
  for (const [sample, settings, ticks] of [
    ['center', {}, 43], ['short', {}, 31], ['short', {entryTime: 110}, 21],
    ['layout', {entryTime: 400, entryStart: 100}, 19], ['layout', {entryTime: 80}, 15]
  ]) {
    const high = sample === 'layout'
    const input = preview(game => trialInput(game, sample), settings)
    const {frames, game} = play(input, high ? 899 : 481, i => i > (high ? 740 : 340))
    const first = frames.findIndex(f => f.draft)
    const contact = frames.findIndex(f => f.planted)
    assert.ok(first > 0 && contact > first)
    assert.equal(contact - first, ticks, sample)
    if (high) assert.ok(frames[first].i > 838, 'no keyframe override during the layout hold')
    assert.equal(game.lastLanding.to, 'feet')
    const replay = replayRun(runLog(game.snapshot()), meter, clips)
    assert.equal(replay.settings.entryTime, game.settings.entryTime)
    assert.equal(replay.settings.entryStart, game.settings.entryStart)
    assert.equal(replay.settings.entryLimit, 25)
    assert.deepEqual(replay.lastLanding, game.lastLanding)
  }
})

test('the wider landing limit applies to visible feet only and the forecast cannot rescue a miss', () => {
  for (const [arrow, charge, limit, ok] of [
    ['ArrowLeft', 77, 24, false], ['ArrowLeft', 77, 25, true],
    ['ArrowRight', 76, 35, false], ['ArrowRight', 77, 15, true]
  ]) {
    const game = new RecordedFlight(meter, clips)
    const input = preview(somersault(arrow, charge), {controlledTravel: true, entryLimit: limit})
    for (let i = 0; i < 485 && !game.fall; i++) {
      input(game, i)
      game.step()
    }
    assert.equal(game.lastLanding.ok, ok, arrow + ' at ' + limit)
  }
})

test('an over-rotated back keeps turning until the bed takes the load', t => {
  const play = playback(t)
  for (const [input, contact, decision, settings] of [
    [back(88), 442, 447],
    [back(88), 442, 447, {entryTime: 80, entryLimit: 30}],
    [back(78, 'KeyS', 350), 455, 459],
    [back(78, 'KeyD', 385), 447, 454],
    [back(89, 'KeyF', 425), 453, 457],
    [back(100, 'KeyF', 406), 456, 460, {entryTime: 80}],
    [back(91), 453, 458]
  ]) {
    const {frames} = play(preview(input, settings), decision - 1, i => i >= 390, 0, true)
    const first = frames.findIndex(f => f.draft)
    const touch = frames.find(f => f.planted)
    assert.ok(first > 0)
    assert.equal(touch.i, contact)
    for (let j = first; j < frames.length; j++) {
      const a = frames[j - 1], b = frames[j]
      assert.ok(b.line < a.line, 'body turns back at ' + b.i)
      assert.ok(b.chest < a.chest, 'chest turns back at ' + b.i)
      if (b.planted) {
        assert.ok(Math.abs(b.gap) < .0001, 'feet lose contact at ' + b.i)
        assert.ok(Math.abs(b.ankleX - touch.ankleX) < 1e-6)
      }
    }
    assert.ok(touch.line < -20, 'over-rotation disappeared at ' + touch.i)
  }
})

test('open feet can reach a key outside the landing slider and fall from that pose on replay', t => {
  const play = playback(t, 'female')
  for (const [charge, impact] of [[72, 450], [77, 443], [88, 447], [91, 458]]) {
    const input = preview(back(charge), {entryLimit: 15})
    const {game, frames} = play(input, impact - 1, i => i >= 382)
    const last = frames.at(-1)
    assert.ok(last.draft && last.planted)
    // A fresh renderer has never seen a frame of the approach.
    game.entryFall = contactMotion('female').entryFall
    game.step()
    assert.equal(game.lastLanding.ok, false)
    assert.ok(game.fall.matchedEntry)
    assert.ok(Math.abs(game.fall.pose.shoulder - last.fittedShoulder) < 8)
    assert.ok(Math.abs(game.fall.y - last.y) < .045)
    assert.ok(Math.abs(game.fall.x - last.x) < .01)
    assert.ok(game.fall.depth > 0)
    for (let i = 0; i < 48; i++) game.step()
    const replay = replayRun(runLog(game.snapshot({athlete: 'female'})), meter, clips)
    assert.deepEqual(replay.fall.pose, game.fall.pose)
    assert.equal(replay.fall.y, game.fall.y)
  }
  const tight = preview(back(72), {entryStart: 35})
  const {game, frames} = play(tight, 449, i => i >= 382)
  assert.ok(!frames.some(f => f.draft))
  game.entryFall = contactMotion('male').entryFall
  game.step()
  assert.ok(game.fall && !game.fall.matchedEntry)
})

test('a late back release spreads the arch across the remaining push', t => {
  const play = playback(t)
  for (const release of [109, 117, 120, 126, 133, 138]) {
    const {frames} = play(preview(back(release - 31)), 157, i => i >= 104)
    for (let j = 1; j < frames.length; j++) {
      const previous = frames[j - 1], current = frames[j]
      assert.ok(Math.abs(current.spine - previous.spine) < 1.7, 'snap at ' + current.i + ', release ' + release)
    }
  }
})

test('the forward and backward reach keep turning through the set into each grip', t => {
  const play = playback(t)
  for (const arrow of ['ArrowRight', 'ArrowLeft']) {
    const sign = arrow === 'ArrowRight' ? 1 : -1
    for (const [key, name] of [['KeyD', 'pike'], ['KeyS', 'tuck'], ['KeyF', 'straight']]) {
      const pose = poses[name]
      for (const tick of [109, 161]) {
        const push = somersault(arrow, 78)
        const {frames} = play(preview((game, i) => {
          push(game, i)
          if (i === tick) game.press(key)
        }), 226, i => i >= 140)
        for (let j = 1; j < frames.length; j++) {
          const a = frames[j - 1], b = frames[j]
          const d = (b.chest - a.chest) * Math.PI / 180
          assert.ok(sign * Math.sin(d) > 0, name + ' reverses at ' + b.i)
          assert.ok(Math.abs(b.shoulder - a.shoulder) < 6, name + ' arm jumps at ' + b.i)
        }
        const end = frames.at(-1)
        assert.equal(end.shoulder, pose.shoulder)
        assert.equal(end.knee, pose.knee)
        assert.ok(Math.abs(end.fold - pose.hip - pose.lean) < 1e-6)
      }
    }
  }
})

test('Shift holds each toe-off pose without a dip, then lets go on the replay clock', t => {
  const play = playback(t)
  for (const [arrow, spine, fold, shoulder] of [['ArrowLeft', -26, -3.5, 180], ['ArrowRight', 13, 42, 116]]) {
    const input = preview(somersault(arrow, 82, 'Shift', 250))
    const frames = play(input, 290, i => i >= 120).frames
    for (const f of frames.filter(f => f.i >= 142 && f.i <= 250)) {
      assert.ok(Math.abs(f.spine - spine) < .15 && Math.abs(f.fold - fold) < .15, 'lost set at ' + f.i)
      assert.ok(Math.abs(f.shoulder - shoulder) < .15 && f.knee === 0)
    }
    assert.ok(Math.abs(frames.at(-1).spine) < .01)
    sameDraws(frames, play(input, 290, i => i >= 120 && i % 17 === 0).frames)
  }
})

test('a held exit can enter, land and rebound on the live and replay clocks', t => {
  const play = playback(t)
  for (const arrow of ['ArrowLeft', 'ArrowRight']) {
    const input = preview(somersault(arrow, 100, 'Shift'))
    const {game, frames} = play(input, 525, i => i >= 370, .25)
    const touch = frames.find(f => f.planted)
    assert.ok(touch?.draft && touch.knee > 0)
    assert.equal(game.count, 2)
    assert.equal(game.lastLanding.to, 'feet')
    assert.ok(game.exitHeld)
    const replay = replayRun(runLog(game.snapshot()), meter, clips)
    assert.deepEqual(replay.lastLanding, game.lastLanding)
    assert.ok(replay.exitHeld)
    sameDraws(frames, play(input, 525, i => i >= 370 && i % 11 === 0, .25).frames)
  }
})

test('a layout tap finishing on the contact tick cannot turn Shift into a closed hold', t => {
  const play = playback(t)
  const input = preview((game, i) => {
    if (!i) game.press('Space')
    if (i === 416) game.press('KeyF')
    if (i === 417) {
      game.release('KeyF')
      game.press('Shift')
    }
  })
  const {game} = play(input, 510, i => i >= 410)
  assert.ok(game.exitHeld && game.lastLanding.ok)
  assert.equal(game.lastLanding.to, 'feet')
})

test('the triff uses an exit hold and two separate half twists, including on a skipped draw', t => {
  const play = playback(t)
  const input = preview(examples.triff.input)
  const {game, frames} = play(input, 1340, i => i >= 850, .25)
  const at = i => frames[i - 850]
  assert.ok(at(952).spine < -25.9 && at(952).turn === 0)
  assert.ok(at(1040).knee > 100 && Math.abs(at(1040).turn - 180) < 1e-6)
  assert.ok(Math.abs(at(1265).turn - 360) < 1e-6)
  assert.equal(game.lastLanding.skill, 'Triff half in half out')
  assert.equal(game.lastLanding.shape, 'tuck')
  sameDraws(frames, play(input, 1340, i => i >= 850 && i % 11 === 0, .25).frames)
})

test('a skipped draw at shape release keeps the same rising key and leg swing', t => {
  const play = playback(t)
  for (const [charge, key, release] of [[64, 'KeyD', 388], [87, 'KeyF', 417], [78, 'KeyS', 340]]) {
    const input = back(charge, key, release)
    const dense = play(input, 490, i => i >= 320, .25).frames
    const sparse = play(input, 490, i => i >= 320 && i % 16 === 15, .25).frames
    assert.ok(dense.some(f => f.planted))
    sameDraws(dense, sparse)
  }
})

test('a tap during entry releases continuously even if the whole tap is between draws', t => {
  const play = playback(t)
  const first = back(82)
  for (const [key, press, release] of [['KeyD', 405, 411], ['KeyF', 420, 423], ['KeyS', 400, 412], ['Shift', 400, 412]]) {
    const input = preview((game, i) => {
      first(game, i)
      if (i === press) game.press(key)
      if (i === release) game.release(key)
    })
    const draw = i => i >= press - 5 && i <= release + 7
    const dense = play(input, release + 7, draw, .35).frames
    const sparse = play(input, release + 7, i => i === press - 1 || i === release + 1 || i === release + 7, .35).frames
    assert.ok(dense[4].draft)
    sameDraws(dense, sparse)
    for (let j = 1; j < dense.length; j++) {
      const prev = dense[j - 1], f = dense[j]
      assert.ok(Math.abs(f.shoulder - prev.shoulder) < 6, key + ' shoulder snap at ' + f.i)
      assert.ok(Math.abs(f.knee - prev.knee) < 17, key + ' knee snap at ' + f.i)
      assert.ok(Math.abs(f.fold - prev.fold) < 14, key + ' hip snap at ' + f.i)
    }
  }
})

test('a late pike opens into the matched landing without folding or whipping the legs back', t => {
  const play = playback(t)
  for (const [charge, release] of [[64, 388], [64, 396], [64, 400], [70, 392]]) {
    const {frames} = play(back(charge, 'KeyD', release), 485, i => i >= release - 3)
    const first = frames.findIndex(f => f.draft)
    const touch = frames.findIndex(f => f.planted)
    assert.ok(first >= 2 && touch > first && frames[first].fold > 95)
    for (let j = first; j <= touch; j++) {
      const [p, a, b] = frames.slice(j - 2, j + 1)
      if (j > first) assert.ok(b.fold < a.fold && b.chest < a.chest, 'fold reverses on ' + b.i)
      assert.ok(Math.abs(b.ankleX - 2 * a.ankleX + p.ankleX) < .012, 'leg whips on ' + b.i)
    }
  }
})

test('both entries lead into backward extensions, with no airborne x correction or changed replay', t => {
  const {frames, game} = playback(t)(examples.contact.input, 1380)
  assert.equal(game.count, 4)
  assert.equal(game.lastLanding.to, 'feet')
  for (const count of [2, 3]) {
    const release = frames.find(f => f.count === count && !f.planted && f.point > .99)
    assert.ok(release && release.spin > 0 && release.ankle > 70)
    assert.ok(release.fold < -1 && release.fold > -5)
    assert.ok(Math.abs(release.spine + 26) < 1e-7)
    assert.ok(Math.abs(release.upperChest + 12) < 1e-7)
    for (let i = release.i - 8; i <= release.i + 32; i++) {
      const change = frames[i].upperChest - frames[i - 1].upperChest
      assert.ok(i <= release.i ? change < 0 : change > 0, 'peak at toe-off, tick ' + i)
    }
    const speed = f => frames[f.i - 1].line - f.line
    assert.ok(Math.abs(speed(release) - speed(frames[release.i + 1])) < .12,
      'the turn keeps its speed as the toes leave')
    for (const frame of frames.slice(release.i - 8, release.i + 26)) {
      assert.ok(frame.y > frames[frame.i - 1].y, 'height stalls on tick ' + frame.i)
      assert.ok(Math.abs(frame.chest - frame.leg) < 12, 'excessive arch on tick ' + frame.i)
      assert.ok(speed(frame) > 0 && speed(frame) < 1.2, 'turn stalls or races on tick ' + frame.i)
    }
    for (let i = release.i - 4; i <= release.i + 5; i++) {
      const delta = key => frames[i][key] - 2 * frames[i - 1][key] + frames[i - 2][key]
      assert.ok(Math.abs(delta('ankle')) < 2.5, 'heel stops abruptly on tick ' + i)
      assert.ok(Math.abs(delta('toeX')) < .01, 'toe skips on tick ' + i)
    }
    assert.ok(Math.abs(frames[release.i + 3].ankle - poses.takeoff.ankle) < 1e-6)
    const air = frames[release.i + 32]
    assert.ok(Math.abs(air.chest - air.leg) < .1, 'set straightens in early flight')
  }
  for (const f of frames) {
    assert.ok(Math.abs(f.x) < .15, 'uncontrolled drift on tick ' + f.i)
    if (!f.planted) assert.equal(f.x, f.solverX)
    if (f.i) assert.ok(Math.abs(f.x - frames[f.i - 1].x) < .008, 'x jump on tick ' + f.i)
  }
  const replay = replayRun(runLog(game.snapshot()), meter, clips)
  for (const field of ['x', 'angle', 'count', 'airY', 'spin', 'lastLanding']) assert.deepEqual(replay[field], game[field])
})

test('holding Layout through a backward takeoff keeps the turn earned on the bed', t => {
  const play = playback(t)
  for (const [first, charge] of [['ArrowLeft', 78], ['ArrowLeft', 87], ['ArrowRight', 82]]) {
    let released = false
    const {frames} = play((game, i) => {
      if (!i) game.press('Space')
      if (i === 31) game.press(first)
      if (i === 31 + charge) game.release(first)
      if (i === 382) game.press('ArrowLeft')
      if (!released && game.count === 1 && game.stage === 'rebound') {
        game.release('ArrowLeft')
        game.press('KeyF')
        released = true
      }
    }, 540, i => i >= 360)
    const launch = frames.findIndex(f => f.count === 2)
    assert.ok(launch > 0)
    const push = frames.slice(launch - 1, launch + 14)
    assert.ok(push.some(f => f.planted) && !push.at(-1).planted)
    for (let i = 1; i < push.length; i++) {
      const delta = push[i - 1].line - push[i].line
      assert.ok(delta > 0 && delta < 1.7, 'layout changes direction or snaps at tick ' + push[i].i)
    }
  }
})

test('a late back request ramps into rotation even on the final bed tick', t => {
  const play = playback(t)
  for (const [charge, delay] of [[82, 20], [82, 25], [87, 27], [87, 30]]) {
    let rebound
    const {frames} = play((game, i) => {
      if (!i) game.press('Space')
      if (i === 31) game.press('ArrowRight')
      if (i === 31 + charge) game.release('ArrowRight')
      if (i === 382) game.press('ArrowLeft')
      if (game.count === 1 && game.stage === 'rebound') rebound ??= i
      if (i === rebound + delay) game.release('ArrowLeft')
    }, 550, i => i >= 360)
    const launch = frames.findIndex(f => f.count === 2)
    assert.ok(launch > 2 && frames.at(-1).spin > 0)
    for (let i = launch; i < launch + 24; i++) {
      const speed = frames[i - 1].line - frames[i].line
      const previous = frames[i - 2].line - frames[i - 1].line
      assert.ok(speed >= -1e-6, 'backward turn reverses at tick ' + frames[i].i)
      assert.ok(Math.abs(speed - previous) < .4, 'sudden impulse at tick ' + frames[i].i)
    }
  }
})

test('the first back starts turning smoothly even if the release straddles liftoff', t => {
  const play = playback(t)
  for (const release of [137, 138, 139, 140, 141, 142, 143, 144]) {
    const {frames} = play((game, i) => {
      if (!i) game.press('Space')
      if (i === release - 82) game.press('ArrowLeft')
      if (i === release) game.release('ArrowLeft')
    }, 170, i => i >= 65)
    const launch = frames.findIndex(f => f.count === 1)
    assert.ok(launch > 2 && frames.at(-1).spin > 0)
    for (let j = launch; j < launch + 24; j++) {
      const delta = frames[j - 1].line - frames[j].line
      const last = frames[j - 2].line - frames[j - 1].line
      assert.ok(delta >= -1e-6 && Math.abs(delta - last) < .4,
        'turn skips on tick ' + frames[j].i + ' with release on ' + release)
    }
  }
})

test('only committed backward input starts an exit, even on sparse draws or a release on rise', t => {
  const play = playback(t)
  for (const [key, release, active] of [['ArrowLeft', 113, true], ['ArrowRight', 113, false],
    ['ArrowLeft', null, false], ['ArrowLeft', 151, true], ['ArrowLeft', 171, true]]) {
    const {frames} = play((game, i) => {
      if (!i) game.press('Space')
      if (i === 31) game.press(key)
      if (i === release) game.release(key)
    }, 210, i => i >= 147 && i % 7 === 0)
    assert.equal(frames.some(f => f.point > 0 && f.fold < -1), active)
    if (release >= 151) assert.ok(frames.every(f => !f.upperChest), 'no second arch on a late release')
    if (release) assert.ok(frames.every(f => f.i >= release || !f.point))
  }
})

for (const athlete of ['male', 'female']) {
  test(athlete + ' plays two live back fulls with a flip-paced start and different arm finishes', t => {
    const play = playback(t, athlete)
    const {game, frames} = play(examples.twist.input, 950)
    for (const count of [1, 2]) {
      const flight = frames.filter(f => f.count === count)
      const first = flight.find(f => f.turn > 0)
      const quarter = flight.find(f => f.turn >= 90)
      const half = flight.find(f => f.turn >= 180)
      const full = flight.find(f => f.turn >= 360 - 1e-6)
      assert.ok(first && quarter && half && full)
      assert.ok(first.turn < 1 && !first.planted && first.shoulder > 175)
      assert.ok(flight.some(f => f.turn > 20 && f.rawTurn === 0), 'visible turn starts during preparation')
      assert.ok(Math.abs(quarter.upperChest) < .1)
      assert.ok(quarter.shoulder > 80 && quarter.shoulder < 115)
      assert.ok(count === 1 ? half.elbow > 120 && half.upperChest > 3.9 : half.elbow < 4 && !half.upperChest)
      for (let i = first.i; i <= full.i; i++) {
        const f = frames[i]
        assert.ok(f.turn > frames[i - 1].turn, 'stalled twist at ' + i)
        if (i >= half.i) assert.equal(f.turn, f.rawTurn)
      }
    }
    const log = runLog(game.snapshot())
    const landings = log.trim().split('\n').map(JSON.parse).filter(r => r.type === 'contact' && r.landing)
    assert.deepEqual(landings.map(r => [r.landing.skill, r.landing.to]), [['Full', 'feet'], ['Full', 'feet']])
    const replay = replayRun(log, meter, clips)
    for (const field of ['x', 'angle', 'yaw', 'airY', 'spin', 'count', 'lastLanding']) {
      assert.deepEqual(replay[field], game[field])
    }
  })
}

test('single and chained taps survive missed draws, including an airborne arm change', t => {
  const play = playback(t)
  for (const taps of [[145], [145, 156], [145, 156, 170, 182], [195, 225]]) {
    const first = back(100)
    const input = (g, i) => {
      first(g, i)
      if (taps.includes(i)) g.press('ArrowUp')
      if (taps.includes(i - 4)) g.release('ArrowUp')
    }
    const dense = play(input, 310, i => i >= 135, .35).frames
    const sparse = play(input, 310, i => i >= 135 && i % 7 === 0, .35).frames
    sameDraws(dense, sparse)
    assert.ok(dense.some(f => f.turn > 10 && !f.rawTurn))
    assert.ok(dense.every(f => f.i >= taps[0] || !f.turn))
    for (let j = 1; j < dense.length; j++) {
      const a = dense[j - 1], b = dense[j]
      assert.ok(Math.abs(b.elbow - a.elbow) < 14, 'arm restarted on tick ' + b.i)
      assert.ok(b.turn >= a.turn && b.turn <= taps.length * 180 + 1e-6)
    }
    assert.ok(Math.abs(dense.at(-1).turn - taps.length * 180) < 1e-6)
  }
})

test('after a half twist Right is backward and Left is forward', t => {
  const play = playback(t)
  for (const key of ['ArrowRight', 'ArrowLeft']) {
    const first = back(100)
    const {frames} = play((game, i) => {
      first(game, i)
      if (i === 240) game.press('ArrowUp')
      if (i === 246) game.release('ArrowUp')
      if (i === 382) game.press(key)
      if (i === 453) game.release(key)
    }, 560, i => i > 360 && i % 3 === 0)
    const rise = frames.filter(f => f.count === 2)
    assert.ok(rise.length && rise.every(f => f.facing === -1))
    assert.equal(rise.some(f => f.point > .5 && f.spin < 0), key === 'ArrowRight')
  }
})

function connection(first, charge, release, shape) {
  return (game, i) => {
    if (!i) game.press('Space')
    if (i === 31) game.press(first)
    if (i === 31 + charge) game.release(first)
    if (i === 382) game.press('ArrowLeft')
    if (i === release) {
      game.release('ArrowLeft')
      if (shape) game.press(shape)
    }
  }
}

test('skipping the release and every draw through liftoff preserves the fractional air sample', t => {
  const play = playback(t)
  for (const [key, charge, release, shape] of [
    ['ArrowLeft', 78, 491], ['ArrowLeft', 82, 501], ['ArrowRight', 78, 499],
    ['ArrowRight', 87, 507], ['ArrowRight', 82, 497, 'KeyS'], ['ArrowRight', 82, 497, 'KeyF']
  ]) {
    const input = connection(key, charge, release, shape)
    const dense = play(input, 548, i => i >= 365, .5).frames
    const sparse = play(input, 548, i => i >= 365 && (i < release - 2 || i >= 516), .5).frames
    assert.equal(dense.at(-1).count, 2)
    sameDraws(dense, sparse)
  }
})

test('a separate tuck pressed just before lift keeps the same turn after a skipped draw', t => {
  const play = playback(t)
  for (const twist of [false, true]) {
    const first = back(twist ? 100 : 82)
    const direction = twist ? 'ArrowRight' : 'ArrowLeft'
    const input = (game, i) => {
      first(game, i)
      if (twist && i === 240) game.press('ArrowUp')
      if (twist && i === 246) game.release('ArrowUp')
      if (i === 382) game.press(direction)
      if (i === 478) game.release(direction)
      if (i === 501) game.press('KeyS')
    }
    const dense = play(input, 555, i => i >= 355, .25).frames
    const sparse = play(input, 555, i => i >= 355 && (i < 475 || i >= 513), .25).frames
    assert.equal(dense.at(-1).facing, twist ? -1 : 1)
    assert.ok(dense.at(-1).spin * dense.at(-1).facing > 0)
    sameDraws(dense, sparse)
  }
})

test('tucking and piking carry the release alignment smoothly through acceleration', t => {
  const play = playback(t)
  for (const shape of ['KeyS', 'KeyD', 'KeyF']) {
    const {frames} = play(connection('ArrowLeft', 87, 479, shape), 570, i => i >= 365)
    const launch = frames.findIndex(f => f.count === 2)
    assert.ok(launch > 0 && frames.at(-1).spin > 0)
    for (let j = launch + 21; j <= launch + 50; j++) {
      const delta = frames[j].alignment - 2 * frames[j - 1].alignment + frames[j - 2].alignment
      assert.ok(Math.abs(delta) < .04, 'second kick on ' + shape + ' at tick ' + frames[j].i)
    }
  }
})

// Measure the displacement of the same bit of fabric on adjacent
// frames. The point of contact itself moves as the heel rolls up.
function measureSlip(rig, bed) {
  let sock, previous
  rig.sides[0].ankle.traverse(o => {
    if (o.isMesh && o.material.name === 'Rib knit socks') sock = o
  })
  const point = new Vector3(), vertices = sock.geometry.attributes.position
  return () => {
    let gap = Infinity, slip = 0
    for (let i = 0; i < vertices.count; i++) {
      const {x, y, z} = point.fromBufferAttribute(vertices, i).applyMatrix4(sock.matrixWorld)
      const clearance = y - bed.heightAt(x, z)
      if (clearance >= gap) continue
      gap = clearance
      if (previous) slip = x - point.fromBufferAttribute(vertices, i).applyMatrix4(previous).x
    }
    previous = sock.matrixWorld.clone()
    return {gap, slip}
  }
}

test('the initial back and the next straight bounce roll off the foot without skating', t => {
  const play = playback(t)
  for (const key of ['ArrowLeft', null]) {
    const {frames} = play((game, i) => {
      if (!i) game.press('Space')
      if (key && i === 31) game.press(key)
      if (key && i === 113) game.release(key)
    }, key ? 168 : 530, () => true, 0, true)
    for (const [start, end] of key ? [[40, 165]] : [[40, 165], [398, 528]]) {
      const loaded = frames.slice(start, end).filter(f => f.planted)
      assert.ok(loaded.length > 60 && loaded[0].ankle < 0 && loaded.at(-1).ankle > 25)
      const slips = loaded.slice(1).map(f => Math.abs(f.slip))
      assert.ok(Math.max(...slips) < .001, 'more than a millimetre of slip on one tick')
      assert.ok(slips.reduce((a, b) => a + b, 0) < .005, 'the foot drifts during the push')
      for (const f of loaded) assert.ok(Math.abs(f.gap) < .0001, 'sock comes off the sheet on ' + f.i)
    }
  }
})

test('a short back keeps pressure through the foot and rises with the unloading bed', t => {
  const {frames} = playback(t)(examples.under.input, 530, i => i >= 380, 0, true)
  const push = frames.filter(f => f.i >= 475 && f.planted)
  assert.ok(push.length > 25)
  assert.ok(push.reduce((s, f) => s + Math.abs(f.slip), 0) < .005)
  for (let i = frames.indexOf(push.at(-1)) - 3; i < frames.length; i++) {
    const [p, a, b] = frames.slice(i - 2, i + 1)
    assert.ok(Math.abs(b.y - 2 * a.y + p.y) < .01, 'height skips on ' + b.i)
    if (!b.planted) assert.equal(b.x, b.solverX)
  }
})

test('a partial or late release follows the rising bed without a height jump', t => {
  const play = playback(t)
  for (const [key, charge, release] of [['ArrowLeft', 87, 498], ['ArrowRight', 87, 506],
    ['ArrowRight', 87, 507], ['ArrowRight', 78, 507], ['ArrowRight', 78, 512], ['ArrowLeft', 87, 506]]) {
    const {frames} = play(connection(key, charge, release), 545, i => i >= 465, 0, true)
    const launch = frames.findIndex(f => f.count === 2)
    assert.ok(launch > 4)
    for (let i = launch - 2; i < launch + 24; i++) {
      const dy = frames[i].y - frames[i - 1].y
      const last = frames[i - 1].y - frames[i - 2].y
      assert.ok(dy > 0 && Math.abs(dy - last) < .009, 'height skips at ' + frames[i].i)
      assert.ok(frames[i].gap >= frames[i - 1].gap - .0001, 'toe catches the bed on ' + frames[i].i)
      if (!frames[i].planted) assert.equal(frames[i].x, frames[i].solverX)
    }
    assert.ok(frames[launch + 24].gap > .1)
  }
})

function bounceAgain(resume) {
  return (game, i) => {
    if (!i || i === resume) game.press('Space')
    if (i === 1) game.release('Space')
  }
}

test('fading straight bounces keep the last toe roll through short flights', t => {
  const {frames, game} = playback(t)(bounceAgain(), 1460)
  assert.ok(game.count >= 7)
  for (let j = 1; j < frames.length; j++) {
    const a = frames[j - 1], b = frames[j]
    assert.ok(Math.abs(a.y - b.y) < .035 && Math.abs(a.x - b.x) < .002, 'pivot jump at ' + j)
    assert.ok(Math.abs(a.ankle - b.ankle) < 8, 'toe snap at ' + j)
    if (j > 1200) assert.ok(Math.abs(a.toeX - b.toeX) < .005, 'foot shifts on a resting bed at ' + j)
    assert.ok(Math.abs(a.shoulder - b.shoulder) < 11, 'arm snap at ' + j)
  }
})

test('redisplaying a renewed push does not depend on the last drawn pose', t => {
  const play = playback(t)
  for (const tick of [552, 911, 1012]) {
    const input = bounceAgain(tick)
    const full = play(input, tick + 80, i => i >= tick - 220, .25).frames
    const partial = play(input, tick + 80, i => i >= tick - 220 && i % 9 === 5, .25).frames
    sameDraws(full, partial)
  }
})

test('pressing Space again on a shallow rebound follows the next compression', t => {
  const play = playback(t)
  for (const tick of [552, 911, 1012]) {
    const {frames} = play(bounceAgain(tick), tick + 124, i => i >= tick - 250)
    const before = frames.findIndex(f => f.i === tick) - 1
    assert.ok(frames.at(-1).count > frames[before].count)
    for (let j = before + 1; j < frames.length; j++) {
      const a = frames[j - 1], b = frames[j]
      if (b.i < tick + 12) assert.ok(b.draft, 'dropped contact at ' + b.i)
      assert.ok(Math.abs(a.y - b.y) < .06 && Math.abs(a.x - b.x) < .008, 'pivot jump at ' + b.i)
      assert.ok(Math.abs(a.knee - b.knee) < 5 && Math.abs(a.ankle - b.ankle) < 9, 'leg snap at ' + b.i)
      assert.ok(Math.abs(a.shoulder - b.shoulder) < 13, 'arm snap at ' + b.i)
    }
  }
})
