import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter, poses} from '../../web/flight.js'
import {createPracticeFlight} from '../../web/practice-mode.js'
import {measure} from '../../web/anatomy.js'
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
import {recordSetFold} from './set-fold.js'
import {foldStart} from './straight-fold.js'
import {recordings} from './motion.js'
import {workspaces} from './workspace.js'
import {reviewTrack} from './review-track.js'
import {trialInput} from './entry-settings.js'

const meter = bodyMeter()
const saved = await savedClips()
const {clips} = session(poses, saved)
const x = joint => joint.matrixWorld.elements[12]
const y = joint => joint.matrixWorld.elements[13]
const angle = (a, b) => Math.atan2(x(b) - x(a), y(b) - y(a)) * 180 / Math.PI

// Exercise the live draw path, including the callback that samples the
// fitted webbing. A pose alone can't detect a moving or teleporting pivot.
function playback(t, athlete = 'male', {allowMiss = false} = {}) {
  const rig = castRig(athlete), bed = createTrampoline()
  t.after(() => bed.dispose())
  const actor = figure(rig, bed)
  const surface = contactSheet(bed, TRAMPOLINE.height)
  const review = contactMotion(athlete)
  const {hip, shoulder, ankle} = rig.joints
  return (input, end, draw = () => true, fraction = 0, checkSole = false) => {
    const game = new RecordedFlight(meter, clips)
    game.settings.controlledTravel = true
    if (allowMiss) game.entryFall = review.entryFall
    const sole = checkSole && measureSlip(rig, bed)
    const frames = []
    for (let i = 0; i <= end; i++) {
      input(game, i)
      game.step()
      if (allowMiss && game.phase === 'miss') break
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
      if (!draft) frame.displayPose = ordinary
      const {position, fitted} = actor.place(frame, draft?.place, draft?.pose)
      const pose = draft?.pose ?? ordinary
      const facing = Math.sign(Math.cos(frame.yaw))
      game.buffer = 0
      frames.push({i, count, x: position.x, y: position.y, solverX: frame.x, facing, spin: game.spin,
        turn: (frame.yaw - game.startYaw) * 180 / Math.PI, rawTurn: (yaw - game.startYaw) * 180 / Math.PI,
        elbow: pose.elbow, pull: pose.twistPull ?? 0, grip: pose.tuckFit ?? pose.pikeFit,
        alignment: (frame.visualAngle - frame.angle) * 180 / Math.PI,
        ...checkSole && {...sole(), center: measure(rig, 'center').center, solverY: frame.airY,
          phase: frame.phase, support: frame.support, v: frame.v, angle: frame.visualAngle},
        chest: facing * angle(hip, shoulder), line: facing * angle(ankle, shoulder),
        footPitch: facing * angle(ankle, rig.joints.toe),
        leg: facing * angle(ankle, hip), headX: x(rig.joints.head), ankleX: x(ankle), toeX: x(rig.joints.toe), spine: pose.lumbar + pose.middle + pose.chest,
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
    for (const k of ['line', 'chest', 'shoulder', 'elbow', 'turn', 'pull', 'fold', 'knee', 'ankle', 'toeX', 'x', 'y', 'alignment']) {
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

// Tick numbers describe input edges, including releases that fall between draws.
// Shift is the recorded action for the A key.
function sequence(...events) {
  return (game, i) => {
    if (!i) game.press('Space')
    for (const [key, down, up] of events) {
      if (i === down) game.press(key)
      if (i === up) game.release(key)
    }
  }
}

// Mix overlapping taps, taps shorter than a draw and holds across contact.
// Each seed is independent so a failure can be replayed in isolation.
test('seeded Free Play inputs agree across skipped frames and saved runs', t => {
  const first = Number(process.env.SHAPE_FUZZ_START ?? 1)
  const count = Number(process.env.SHAPE_FUZZ_COUNT ?? 8)
  assert.ok(Number.isSafeInteger(first) && Number.isSafeInteger(count) && count > 0)
  const players = {male: playback(t, 'male', {allowMiss: true}), female: playback(t, 'female', {allowMiss: true})}
  const outcome = game => [game.phase, game.count, game.lastLanding, game.x, game.airY, game.spin,
    game.angle, game.yaw, [...game.keys], game.fall?.x, game.fall?.y, game.fall?.pose]
  for (let offset = 0; offset < count; offset++) {
    const seed = first + offset
    let state = seed ^ 0xb14a6e35
    const pick = list => {
      state = Math.imul(state ^ (state >>> 16), 0x21f0aaad)
      state = Math.imul(state ^ (state >>> 15), 0x735a2d97)
      return list[((state ^ (state >>> 15)) >>> 0) % list.length]
    }
    const athlete = pick(['male', 'female'])
    const play = players[athlete]
    const release = pick([110, 116, 137, 138, 141, 146])
    const events = [[pick(['ArrowLeft', 'ArrowRight']), release - pick([42, 64, 77, 82, 85, 88, 100]), release]]
    let tick = pick([55, release, 136, 140, 168, 382, 410, 428, 436, 440, 452])
    const from = tick - 8
    for (let i = 0; i < 6; i++) {
      const key = pick(['KeyS', 'KeyD', 'KeyF', 'Shift', 'ArrowUp'])
      const duration = pick([1, 3, 7, 15, 19, 20, 21, 44, 90])
      events.push([key, tick, tick + duration])
      tick += pick([1, 5, 12, duration, duration + 1])
    }
    const input = preview(sequence(...events), {directionalFolds: true, entryTime: pick([80, 125, 220, 400]),
      entryStart: pick([35, 62, 100]), entryLimit: pick([15, 25, 35])})
    const end = Math.min(540, from + 170)
    const skip = pick([4, 7, 13, 19, 29]), fraction = pick([0, .2, .5, .85])
    try {
      const {frames, game} = play(input, end, i => i >= from, fraction)
      const sparse = play(input, end, i => i >= from && (i - from) % skip === 0, fraction)
      if (frames.length > 1) sameDraws(frames, sparse.frames)
      assert.deepEqual(outcome(sparse.game), outcome(game))
      const replay = replayRun(runLog(game.snapshot({athlete})), meter, clips)
      assert.deepEqual(outcome(replay), outcome(game))
    } catch (error) {
      throw new Error('Seed ' + seed + ' (' + athlete + ') ' + JSON.stringify(events), {cause: error})
    }
  }
})

test('a flip committed just after lift keeps the first fold when a whole key change is skipped', t => {
  const play = playback(t)
  const input = preview(sequence(['ArrowLeft', 46, 141], ['KeyF', 95, 114], ['Space', 116, 115],
    ['KeyD', 116, 148], ['Shift', 129, 133], ['KeyF', 134, 157]))
  const dense = play(input, 190, i => i >= 100, .5).frames
  sameDraws(dense, play(input, 190, i => i >= 100 && i % 19 === 0, .5).frames)
})

test('interrupted shapes keep the joints and centre moving continuously through contact', t => {
  const play = playback(t)
  for (const [label, from, to, events] of [
    ['queued tuck', 50, 83, [['KeyS', 56, 62], ['KeyD', 62, 64], ['KeyF', 63, 86]]],
    ['pike to tuck', 179, 208, [['ArrowLeft', 53, 120], ['Shift', 120, 126], ['KeyD', 144, 167],
      ['Space', 188, 168], ['KeyD', 181, 185], ['KeyS', 185, 236]]],
    ['Set to tuck', 255, 292, [['ArrowRight', 105, 138], ['Shift', 163, 263], ['KeyS', 263, 269]]],
    ['seat to front', 422, 448, [['ArrowLeft', 25, 110], ['KeyD', 423]]],
    ['late tuck', 429, 459, [['ArrowLeft', 34, 110], ['Shift', 430, 434], ['KeyS', 434, 466]]],
    ['Set to layout', 431, 448, [['ArrowLeft', 31, 110], ['Shift', 414, 433], ['KeyF', 433]]],
    ['seat under Set', 440, 453, [['ArrowRight', 29, 110], ['Shift', 422, 424], ['KeyD', 423, 424]]],
    ['queued twist', 500, 515, [['ArrowLeft', 27, 110], ['ArrowUp', 443, 445], ['Shift', 445, 465],
      ['KeyS', 446, 450], ['KeyS', 451, 551], ['ArrowUp', 464, 483]]]
  ]) {
    const input = preview(sequence(...events))
    const {frames} = play(input, to, i => i >= from, .5)
    for (let j = 1; j < frames.length; j++) {
      const a = frames[j - 1], b = frames[j]
      const at = label + ' at tick ' + b.i
      assert.ok(Math.hypot(b.x - a.x, b.y - a.y) < .11, 'position jumped during ' + at)
      for (const joint of ['knee', 'fittedShoulder', 'ankle']) {
        assert.ok(Math.abs(b[joint] - a[joint]) < 27, joint + ' snapped during ' + at)
      }
    }
  }
})

test('a second jump can change direction without moving the planted foot', t => {
  const play = playback(t, 'female')
  const input = preview(sequence(['ArrowLeft', 39, 111], ['Shift', 111, 442], ['ArrowRight', 398, 476],
    ['KeyS', 447, 448], ['KeyD', 460, 492], ['ArrowUp', 473, 573]), {entryTime: 80})
  const {frames} = play(input, 478, i => i >= 474, .85)
  assert.ok(frames.every(f => f.planted && f.draft))
  for (const f of frames) assert.ok(Math.abs(f.ankleX - frames[0].ankleX) < .003, 'foot slid at ' + f.i)
})

test('Set edges and the next flip share one ankle anchor through compression', t => {
  // Change Set on either side of the visible plant. The last case
  // commits the opposite direction while the previous Set is still down.
  const play = playback(t)
  for (const keys of [
    [['ArrowLeft', 31, 118], ['Shift', 440, 450], ['ArrowRight', 424, 481]],
    [['ArrowLeft', 31, 109], ['Shift', 428, 438], ['ArrowRight', 422, 480]],
    [['ArrowLeft', 31, 101], ['Shift', 101, 437], ['ArrowRight', 420, 479]],
    [['ArrowLeft', 31, 101], ['Shift', 101, 471], ['ArrowRight', 382, 454]],
    [['ArrowLeft', 14, 109], ['KeyD', 109, 344], ['Shift', 399, 409], ['ArrowRight', 420, 479]]
  ]) {
    const input = preview(sequence(...keys))
    const {frames, game} = play(input, 522, i => i >= 395, .35)
    const loaded = frames.filter(f => f.i >= 430 && f.i < 470 && f.planted)
    assert.ok(loaded.length >= 28 && game.count === 2)
    for (const f of loaded) {
      assert.ok(Math.abs(f.ankleX - loaded[0].ankleX) < 1e-6, 'ankle slid at ' + f.i)
    }
    for (let i = 2; i < frames.length && frames[i].i < 470; i++) {
      const a = frames[i - 2], b = frames[i - 1], c = frames[i]
      assert.ok(Math.abs(c.y - 2 * b.y + a.y) < .01, 'height skipped at ' + c.i)
      assert.ok(Math.abs(c.shoulder - b.shoulder) < 7, 'arms jumped at ' + c.i)
    }
    sameDraws(frames, play(input, 522, i => i >= 420 && i % 13 === 0, .35).frames)
    const replay = replayRun(runLog(game.snapshot({athlete: 'male'})), meter, clips)
    assert.deepEqual(replay.lastLanding, game.lastLanding)
    assert.equal(replay.angle, game.angle)
  }
})

test('a grip or twist interrupting Set joins the actual landing without a one-frame pose change', t => {
  const play = playback(t, 'female')
  const set = [['ArrowLeft', 31, 101], ['Shift', 101]]
  for (const keys of [
    [...set, ['KeyS', 435, 443]], [...set, ['ArrowUp', 426, 434]],
    [['ArrowUp', 426, 434]], [['KeyF', 426, 434]]
  ]) {
    const input = preview(sequence(...keys, ['ArrowRight', 420, 479]))
    const {frames} = play(input, 467, i => i >= 423, .35)
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1], b = frames[i]
      assert.ok(Math.abs(b.headX - a.headX) < .045 && Math.abs(b.y - a.y) < .06, 'body jumped at ' + b.i)
      assert.ok(Math.abs(b.shoulder - a.shoulder) < 10 && Math.abs(b.knee - a.knee) < 16, 'pose jumped at ' + b.i)
    }
    sameDraws(frames, play(input, 467, i => i >= 423 && i % 7 === 0, .35).frames)
  }
})

test('leaving the seat in tuck keeps rising through the first airborne frame', t => {
  const play = playback(t, 'female')
  const input = preview(sequence(['KeyD', 189, 462], ['ArrowLeft', 486, 541], ['Shift', 517, 518],
    ['KeyS', 518, 537], ['KeyF', 519, 520]))
  const {frames} = play(input, 535, i => i >= 526, .85)
  assert.equal(frames[0].count, 1)
  assert.equal(frames.at(-1).count, 2)
  for (let i = 1; i < frames.length; i++) {
    const rise = frames[i].y - frames[i - 1].y
    assert.ok(rise > 0 && rise < .08, 'seat rebound at tick ' + frames[i].i)
  }
})

test('late pikes and drop transitions follow the visible support through contact', t => {
  for (const [athlete, start, end, fraction, opts, events, jump = 2] of [
    ['female', 438, 457, 0, {}, [['ArrowRight', 32, 110], ['KeyD', 440, 450], ['KeyS', 448, 454],
      ['KeyD', 454, 474]], 1],
    ['male', 436, 449, .5, {entryTime: 125}, [['ArrowRight', 29, 110], ['Space', 413, 409],
      ['Shift', 414, 418], ['KeyS', 436, 438], ['Shift', 441]], 1],
    ['female', 455, 467, .2, {entryTime: 400, entryStart: 35, entryLimit: 15}, [['ArrowLeft', 22, 110],
      ['Shift', 427, 437], ['KeyF', 440, 472], ['KeyD', 441, 451]], 1],
    ['female', 436, 451, .5, {entryTime: 80, entryStart: 100}, [['ArrowRight', 33, 110], ['KeyS', 437, 460]], 1],
    ['male', 857, 873, 0, {entryTime: 125}, [['ArrowRight', 31, 113], ['ArrowLeft', 468, 515],
      ['KeyD', 805, 828], ['KeyF', 837, 839], ['KeyD', 857, 877]]],
    ['female', 855, 865, 0, {entryTime: 125, entryStart: 100}, [['ArrowLeft', 38, 111], ['Shift', 111, 502],
      ['ArrowLeft', 462, 523], ['KeyS', 805, 837], ['ArrowUp', 806, 825], ['Shift', 826, 832], ['KeyD', 850, 860]]],
    ['male', 855, 865, 0, {entryTime: 400}, [['ArrowUp', 94, 99],
      ['ArrowRight', 403, 497], ['KeyS', 805, 824], ['KeyD', 848, 869], ['KeyS', 862, 881]]],
    ['female', 858, 871, .85, {entryTime: 80, entryStart: 100}, [['ArrowLeft', 31, 113],
      ['ArrowRight', 476, 541], ['ArrowUp', 805, 837], ['KeyD', 855, 955]]],
    ['male', 878, 887, .2, {entryTime: 400, entryLimit: 35}, [['ArrowLeft', 31, 109],
      ['KeyS', 109, 335], ['ArrowRight', 413, 497], ['ArrowUp', 805, 809],
      ['KeyS', 806, 808], ['Shift', 809, 832], ['KeyS', 832, 838]]]
  ]) {
    const play = playback(t, athlete)
    const {frames} = play(preview(sequence(...events), opts), end, i => i >= start, fraction)
    assert.equal(frames[0].count, jump)
    for (let i = 1; i < frames.length; i++) {
      assert.ok(Math.abs(frames[i].y - frames[i - 1].y) < .11, 'height jumped at tick ' + frames[i].i)
    }
  }
})

test('changing support in the air never adds a bounce before touchdown', t => {
  const play = playback(t, 'female')
  for (const [from, to, options, events] of [
    [438, 456, {}, [['ArrowRight', 19, 110], ['KeyS', 409, 410], ['Shift', 410, 461]]],
    [444, 456, {entryTime: 125, entryLimit: 35}, [['ArrowLeft', 23, 110], ['KeyF', 431, 463],
      ['KeyD', 436, 446], ['KeyS', 444, 476]]]
  ]) {
    const {frames} = play(preview(sequence(...events), options), to, i => i >= from, .85)
    for (let j = 1; j < frames.length; j++) {
      const descent = frames[j - 1].y - frames[j].y
      assert.ok(descent > 0 && descent < .09, 'unexpected descent of ' + descent + ' at tick ' + frames[j].i)
    }
  }
})

test('a late pike release anchors the ankle after the over-rotation fit', t => {
  const play = playback(t, 'female')
  const input = preview(sequence(['ArrowLeft', 27, 110], ['Shift', 411, 434],
    ['KeyD', 416, 435], ['Shift', 436]), {entryStart: 35, entryLimit: 15})
  const {frames} = play(input, 451, i => i >= 448, .85)
  const touch = frames.findIndex(f => f.planted)
  assert.ok(touch > 0)
  const a = frames[touch - 1], b = frames[touch]
  assert.ok(Math.abs(b.x - a.x) < .01)
  assert.ok(Math.abs(b.ankleX - a.ankleX) < .01)
})

test('a missed landing uses the interrupted pose even if no frame of it was rendered', t => {
  for (const [athlete, charge, lastTick, settings, changes] of [
    ['male', 83, 459, {entryTime: 400, entryLimit: 35}, [['KeyD', 429, 449], ['KeyS', 447, 451], ['Shift', 452, 453]]],
    ['female', 89, 449, {entryStart: 35}, [['ArrowUp', 446, 447]]],
    ['male', 88, 462, {entryStart: 35, entryLimit: 35}, [['KeyD', 410, 461], ['KeyS', 423, 446]]]
  ]) {
    const play = playback(t, athlete)
    const input = preview(sequence(['ArrowLeft', 110 - charge, 110], ...changes), settings)
    const {game, frames} = play(input, lastTick, i => i === lastTick, 1)
    const last = frames[0]
    game.entryFall = contactMotion(athlete).entryFall
    game.step()
    assert.ok(game.fall?.matchedEntry, 'expected a miss after ' + lastTick)
    assert.ok(Math.hypot(game.fall.x - last.x, game.fall.y - last.y) < .001)
    assert.ok(Math.abs(game.fall.pose.shoulder - last.shoulder) < .01)
    for (let i = 0; i < 20; i++) game.step()
    const replay = replayRun(runLog(game.snapshot({athlete})), meter, clips)
    assert.deepEqual(replay.fall.pose, game.fall.pose)
    assert.equal(replay.fall.x, game.fall.x)
    assert.equal(replay.fall.y, game.fall.y)
  }
})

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

test('a carried landing recovers over the planted ankle without a sideways lurch', t => {
  // A steep return on the visible side uses the same stance as a front
  // with an odd number of half twists. Allow it through to full compression.
  const input = preview(back(88), {entryLimit: 30})
  const {frames} = playback(t)(input, 485, i => i >= 430)
  const touch = frames.findIndex(f => f.planted)
  const bottom = frames.reduce((a, b) => a.y < b.y ? a : b)
  assert.ok(touch > 0 && bottom.i > frames[touch].i + 20)
  const loaded = frames.slice(touch).filter(f => f.i <= bottom.i)
  const left = loaded.reduce((a, b) => a.x < b.x ? a : b)
  assert.ok(left.x < loaded[0].x - .04, 'incoming turn is still visible')
  for (const f of loaded) {
    assert.ok(Math.abs(f.ankleX - loaded[0].ankleX) < 1e-6, 'ankle slips at ' + f.i)
    if (f.i < left.i) continue
    assert.ok(f.x - f.solverX < .18, 'pivot travels too far at ' + f.i)
    assert.ok(f.headX - left.headX < .33, 'head swings across the stance at ' + f.i)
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

test('holding Set keeps the backward arch, then lets go on the replay clock', t => {
  const play = playback(t)
  const input = preview(back(82, 'Shift', 250))
  const frames = play(input, 290, i => i >= 120).frames
  for (const f of frames.filter(f => f.i >= 142 && f.i <= 250)) {
    assert.ok(Math.abs(f.spine + 26) < .15 && Math.abs(f.fold + 3.5) < .15, 'lost set at ' + f.i)
    assert.ok(Math.abs(f.shoulder - 180) < .15 && f.knee === 0)
  }
  assert.ok(Math.abs(frames.at(-1).spine) < .01)
  sameDraws(frames, play(input, 290, i => i >= 120 && i % 17 === 0).frames)
})

test('the forward push reaches Set once with the sock on the sheet', t => {
  const input = preview(sequence(['ArrowRight', 26, 114], ['Shift', 112, 149]))
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    const {frames} = play(input, 148, i => i >= 103, 0, true)
    const loaded = frames.filter(f => f.planted)
    assert.ok(loaded.length > 34 && loaded[0].shoulder < 0)
    assert.ok(Math.abs(frames.at(-1).shoulder - 116) < .01)
    for (let i = 1; i < frames.length; i++) {
      assert.ok(frames[i].shoulder >= frames[i - 1].shoulder - .01, 'arms reverse at ' + frames[i].i)
    }
    for (const f of loaded.slice(1)) {
      assert.ok(Math.abs(f.slip) < .001 && Math.abs(f.gap) < .0001, 'sock moved at ' + f.i)
    }
    sameDraws(frames, play(input, 148, i => i >= 103 && i % 9 === 0).frames)
  }
})

test('Studio records the same held A exit and S or D reach as live Free Play', t => {
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const [side, arrow] of [['forward', 'ArrowRight'], ['backward', 'ArrowLeft']]) {
      for (const [shape, key] of [['tuck', 'KeyS'], ['pike', 'KeyD']]) {
        const take = recordSetFold(createPracticeFlight(meter, clips), athlete, 'set-' + shape, side)
        // Fixed inputs independent of Studio's event-driven recording.
        const input = preview(sequence([arrow, 0, 107], ['Shift', 107, 185], [key, 185]))
        const {frames} = play(input, 185 + (shape === 'tuck' ? 49 : 62), i => i >= 175, 0, true)
        assert.equal(take.firstTick, frames[0].i + 1)
        assert.equal(take.frames.length, frames.length)
        for (const [i, f] of frames.entries()) {
          const sample = take.frames[i]
          assert.ok(f.draft && !f.planted)
          assert.equal(sample.x, f.solverX)
          assert.equal(sample.airY, f.solverY)
          assert.equal((sample.visualAngle - sample.angle) * 180 / Math.PI, f.alignment)
          for (const joint of ['knee', 'ankle', 'elbow', 'shoulder']) assert.equal(sample.pose[joint], f[joint])
          assert.equal(sample.pose.hip + sample.pose.lean, f.fold)
          assert.equal(sample.pose.lumbar + sample.pose.middle + sample.pose.chest, f.spine)
        }
      }
    }
  }
})

test('playable Straight and Set folds follow each Studio grip and rejoin the scored turn', t => {
  const read = recordings(saved)
  for (const athlete of ['male', 'female']) {
    const library = workspaces(read, athlete)
    const play = playback(t, athlete)
    for (const [direction, arrow] of [['forward', 'ArrowRight'], ['backward', 'ArrowLeft']]) {
      for (const [from, hold, at] of [['straight', 'KeyF', 240], ['set', 'Shift', 185]]) {
        for (const [to, key] of [['tuck', 'KeyS'], ['pike', 'KeyD']]) {
          const id = from + '-' + to
          const take = library.resolve({id, direction, motion: 'study'})
          const first = foldStart(take)
          const ticks = take.arrival - first
          const controls = sequence([arrow, 0, 107], [hold, 107, at], [key, at])
          const active = preview(controls, {directionalFolds: true})
          const {frames, game} = play(active, 410, i => i >= at, 0, true)
          const reference = play(preview(controls), 410, i => i === 410)
          for (let j = 0; j <= ticks; j++) {
            const f = frames[j], expected = take.frames[first + j]
            const label = [athlete, direction, id, j].join(' ')
            for (const k of ['shoulder', 'knee', 'elbow', 'ankle']) {
              assert.ok(Math.abs(f[k] - expected.pose[k]) < 1e-6, label + ' ' + k)
            }
            // The body leads exactly as it does in Studio. Match speed
            // with the game during the catch, while keeping the same grip.
            const turn = expected.visualAngle - take.frames[first].visualAngle
            if (j <= ticks * .4) assert.ok(Math.abs(f.angle - frames[0].angle - turn) < .001, label + ' lead')
            assert.ok(Math.abs(f.center.x - f.solverX) < 1e-7 && Math.abs(f.center.y - f.solverY) < 1e-7, label + ' mass')
          }
          const sign = direction === 'forward' ? -1 : 1
          for (let i = 1; i < frames.length; i++) {
            assert.ok(sign * (frames[i].angle - frames[i-1].angle) > 0, id + ' reversed at ' + frames[i].i)
          }
          checkCatch(frames, ticks)
          assert.equal(frames.at(-1).alignment, reference.frames.at(-1).alignment)
          assert.deepEqual(game.snapshot().end, reference.game.snapshot().end)
        }
      }
    }
  }
})

// A fold used to accelerate to over twice the game rate just before
// catching the shins, then almost stop for the first part of the hold.
function checkCatch(frames, grip) {
  for (let i = grip; i <= grip + 36; i++) {
    const f = frames[i]
    const rate = (f.angle - frames[i-1].angle) / .005
    const ratio = rate / frames[i-1].spin
    assert.ok(ratio > .7 && ratio < 1.3, 'catch at ' + f.i + ' changed the turn to ' + ratio)
  }
}

test('a direct tuck or pike leads with the chest on fronts and the lower body on backs', t => {
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const arrow of ['ArrowRight', 'ArrowLeft']) {
      const forward = arrow === 'ArrowRight'
      for (const key of ['KeyS', 'KeyD']) for (const [at, release] of [[107, 107], [150, 107], [200, 107], [110, 155]]) {
        // Hold from the bed, pull just after toe-off, or wait until
        // the push has unwound. None of these uses A or F.
        const controls = sequence([arrow, 0, release], [key, at])
        const input = preview(controls, {directionalFolds: true})
        const {frames, game} = play(input, 340, i => i >= 135, 0, true)
        const first = frames.findIndex(f => f.grip > 0) - 1
        assert.ok(first > 0 && first < 70)
        const ticks = key === 'KeyS' ? 36 : 46
        const start = frames[first], half = frames[first + ticks / 2], end = frames[first + ticks]
        assert.ok(!start.planted && start.i >= Math.max(at, release))
        const sweep = k => ((half[k] - start[k] + 540) % 360) - 180
        const lead = forward ? sweep('chest') : -sweep('leg')
        const follow = forward ? sweep('leg') : -sweep('chest')
        assert.ok(lead > 30 && lead > Math.abs(follow) + 15, [athlete, arrow, key, at, lead, follow].join(' '))
        assert.equal(end.knee, key === 'KeyS' ? 144 : 0)
        assert.equal(end.shoulder, poses[key === 'KeyS' ? 'tuck' : 'pike'].shoulder)
        checkCatch(frames, first + ticks)
        const sparse = play(input, 340, i => i >= 135 && i % 17 === 0, 0, true)
        sameDraws(frames, sparse.frames)
        assert.deepEqual(game.snapshot().end, play(preview(controls), 340, () => false).game.snapshot().end)
      }
    }
  }
})

test('a grip released while the arrow is still charged opens from the visible takeoff', t => {
  const play = playback(t)
  for (const release of [155, 161]) for (const key of ['KeyS', 'KeyD']) {
    // One release makes the grace window, the other misses it.
    const input = preview(sequence(['ArrowRight', 0, release], [key, 110, 151]), {directionalFolds: true})
    const {frames} = play(input, 210, i => i >= 145)
    assert.equal(frames.at(-1).knee, 0)
    assert.equal(frames.at(-1).shoulder, poses.straight.shoulder)
    for (const [j, f] of frames.entries()) {
      assert.ok(f.knee < 16, 'unexpected tuck at ' + f.i)
      if (j) assert.ok(Math.abs(f.shoulder - frames[j-1].shoulder) < 9, 'arms jumped at ' + f.i)
    }
  }
})

test('returning to held A opens smoothly even when the grip key was only tapped', t => {
  const play = playback(t)
  for (const arrow of ['ArrowRight', 'ArrowLeft']) for (const key of ['KeyS', 'KeyD']) {
    for (const length of [10, 25, 60]) {
      const input = preview(sequence([arrow, 0, 107], ['Shift', 107, 350], [key, 185, 185 + length]),
        {directionalFolds: true})
      const {frames} = play(input, 315, i => i >= 184)
      const label = [arrow, key, length].join(' ')
      for (let i = 1; i < frames.length; i++) {
        const f = frames[i], last = frames[i-1]
        assert.ok(Math.abs(f.shoulder - last.shoulder) < 8, label + ' shoulder at ' + f.i)
        assert.ok(Math.abs(f.knee - last.knee) < 10, label + ' knee at ' + f.i)
        if (key === 'KeyD') assert.equal(f.knee, 0)
      }
      const open = frames[1 + length + 36]
      assert.ok(Math.abs(open.shoulder - frames[0].shoulder) < 1e-6, label + ' held arms')
      assert.equal(open.knee, 0)
      sameDraws(frames, play(input, 315, i => i >= 184 && i % 17 === 0).frames)
    }
  }
})

test('pulling again during a return to held A keeps the visible grip and turn', t => {
  const play = playback(t)
  for (const arrow of ['ArrowLeft', 'ArrowRight']) {
    for (const [first, next, length, gap] of [
      ['KeyD', 'KeyD', 22, 2], ['KeyS', 'KeyS', 12, 7],
      ['KeyD', 'KeyS', 22, 2], ['KeyS', 'KeyD', 48, 19]
    ]) {
      const at = 185 + length + gap
      const input = preview(sequence([arrow, 0, 107], ['Shift', 107, 380], [first, 185, 185 + length],
        [next, at, at + 56]), {directionalFolds: true})
      const {frames} = play(input, at + 95, i => i >= at - 2, 0, true)
      for (let i = 2; i < frames.length; i++) {
        const a = frames[i-2], b = frames[i-1], f = frames[i]
        const label = [arrow, first, next, f.i].join(' ')
        assert.ok(Math.abs(f.shoulder - b.shoulder) < 9, 'arm jump ' + label)
        assert.ok(Math.abs(f.knee - b.knee) < 10, 'knee jump ' + label)
        assert.ok(Math.abs(f.toeX - b.toeX) < .15, 'leg jump ' + label)
        assert.ok(Math.abs(f.angle - 2 * b.angle + a.angle) < .025, 'turn jump ' + label)
      }
      sameDraws(frames, play(input, at + 95, i => i >= at - 2 && i % 13 === 0, 0, true).frames)
    }
  }
})

test('opening from pike gives the arms back to the very first frame of the landing', t => {
  // The player held F under D. Releasing F starts the landing while
  // the old pike is still in the history used to reconstruct the turn.
  const controls = sequence(['ArrowRight', 31, 152], ['KeyF', 203, 409], ['KeyD', 249, 321])
  const play = playback(t)
  const land = settings => play(preview(controls, settings), 443, i => i >= 409, 0, true).frames
  const original = land({})
  const frames = land({directionalFolds: true})
  assert.ok(frames[0].shoulder < 1 && frames.at(-1).shoulder > 100)
  for (const [i, f] of frames.entries()) {
    assert.equal(f.shoulder, original[i].shoulder, 'landing arms at ' + f.i)
    assert.equal(f.angle, original[i].angle, 'landing angle at ' + f.i)
    if (i) assert.ok(Math.abs(f.shoulder - frames[i-1].shoulder) < 6, 'arm jump at ' + f.i)
  }
})

test('a quick opening, twist or new pull preserves the fold across skipped draws and saved reviews', t => {
  const play = playback(t)
  const original = structuredClone(poses)
  for (const events of [
    [['ArrowRight', 0, 107], ['KeyF', 107, 240], ['KeyS', 240, 245]],
    [['ArrowLeft', 0, 107], ['Shift', 107, 185], ['KeyD', 185, 208], ['ArrowUp', 208, 210]],
    [['ArrowRight', 0, 107], ['Shift', 107, 181], ['KeyS', 185, 213], ['Shift', 213, 255], ['KeyD', 255]],
    [['ArrowRight', 0, 107], ['KeyF', 107, 159], ['KeyS', 159, 199], ['KeyF', 199, 235], ['KeyD', 235]]
  ]) {
    const input = preview(sequence(...events), {directionalFolds: true})
    const {frames, game} = play(input, 370, i => i >= 150, .35)
    sameDraws(frames, play(input, 370, i => i >= 150 && i % 23 === 0, .35).frames)
    const ticks = play(input, 370, i => i >= 150, 0, true).frames
    const file = game.snapshot({athlete: 'male'})
    assert.equal(file.header.settings.directionalFolds, true)
    const track = reviewTrack(runLog(file), meter, clips)
    const show = contactMotion('male')
    for (const at of [320, 199, 203, 248, 276, 154, 221, 264, 330]) {
      const g = track.seek(at)
      const f = Object.assign(springFrame(g), {time: g.total, stroke: g.stroke, count: g.count, incomingSpin: g.incomingSpin})
      const ordinary = reach(f.pose, f)
      const pose = show(g, f, ordinary)?.pose ?? ordinary
      const expected = ticks[at - 150]
      assert.ok(Math.abs(f.visualAngle - expected.angle) < 1e-7, 'review turn at ' + at)
      assert.ok(Math.abs(pose.shoulder - expected.shoulder) < 1e-7, 'review reach at ' + at)
    }
    delete file.header.settings.directionalFolds
    assert.equal(reviewTrack(runLog(file), meter, clips).seek(251).foldInput, null)
    assert.deepEqual(poses, original, 'a release must not change the poses used by the next jump')
  }
})

test('a tuck after a twist uses the same body axes when the entire grip is skipped', t => {
  const input = preview(sequence(['ArrowLeft', 50, 138], ['ArrowUp', 136, 143],
    ['Shift', 144, 159], ['KeyF', 159, 162], ['ArrowUp', 162, 181], ['KeyS', 181, 225],
    ['KeyF', 226, 241]), {directionalFolds: true})
  const play = playback(t)
  const dense = play(input, 298, i => i >= 128, .2).frames
  const sparse = play(input, 298, i => i >= 128 && (i - 128) % 29 === 0, .2).frames
  assert.ok(dense.some(f => f.grip > 0 && f.i > 215 && f.i < 244))
  sameDraws(dense, sparse)
})

test('a forward Set turns over the planted foot into the next pike', t => {
  // Build height, then release Right on the rising bed. The shoulders
  // used to pass behind the ankle before the flip went forward again.
  const input = preview(sequence(['ArrowRight', 103, 487], ['Shift', 481, 533], ['KeyD', 529]))
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const fraction of [0, .8]) {
      const run = every => play(input, 548, i => i >= 480 && every(i), fraction, true).frames
      const frames = run(() => true)
      const lift = frames.findIndex(f => f.count === 2 && !f.planted)
      assert.ok(lift > 12 && frames[lift - 1].planted && frames[lift].spin < 0)
      const drive = frames.slice(lift - 12, lift + 6)
      for (const [i, f] of drive.entries()) {
        if (f.planted) {
          assert.ok(Math.abs(f.gap) < .0001 && Math.abs(f.slip) < .001, 'sock moved at ' + f.i)
          assert.ok(f.ankleX < f.x, 'ankle passed the centre at ' + f.i)
        }
        if (!i) continue
        const prev = drive[i - 1]
        assert.ok(f.chest > prev.chest && f.headX > prev.headX, 'torso reversed at ' + f.i)
        assert.ok(f.line > prev.line, 'body reversed at ' + f.i)
      }
      assert.ok(frames[lift].chest > drive[0].chest + 2)
      assert.ok(frames[lift].ankleX - drive[0].ankleX < .01)
      sameDraws(frames, run(i => i % 7 === 1))
    }
  }
})

test('a late front keeps the lifted heel moving through takeoff in either facing', t => {
  // A late change from the upright push used to put the heel back down.
  // Measure the foot in the world, since the shin is turning as well.
  const cases = [
    [1, sequence(['ArrowLeft', 31, 109], ['ArrowRight', 390, 496], ['Shift', 491, 540])],
    [-1, sequence(['ArrowLeft', 31, 131], ['ArrowUp', 240, 246], ['ArrowLeft', 382, 486], ['Shift', 489, 539])]
  ]
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const [facing, input] of cases) {
      const {frames} = play(preview(input), 535, i => i >= 480, .5, true)
      const lift = frames.findIndex(f => f.count === 2 && !f.planted)
      assert.ok(lift > 12 && frames[lift].facing === facing && frames[lift].spin * facing < 0)
      for (let i = lift - 11; i <= lift + 4; i++) {
        const a = frames[i - 1], b = frames[i]
        assert.ok(b.footPitch >= a.footPitch - .01, 'heel dropped at ' + b.i)
        assert.ok(b.chest > a.chest && (b.headX - a.headX) * facing > 0, 'front reversed at ' + b.i)
        if (b.planted) assert.ok(Math.abs(b.slip) < .001 && Math.abs(b.gap) < .0001)
      }
    }
  }
})

test('the forward Set opens over 160 ms from visible toe-off and stays long into entry', t => {
  const input = preview(examples.set.input)
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    const {game, frames} = play(input, 560, i => i >= 120)
    const lift = frames.findIndex(f => f.count === 1 && !f.planted)
    assert.ok(lift > 0 && frames[lift - 1].planted)
    const flight = frames.slice(lift, lift + 201)
    for (let i = 1; i <= 20; i++) {
      const rise = flight[i].ankle - flight[i - 1].ankle
      assert.ok(rise > 0 && rise < 6, 'foot stops or snaps at ' + flight[i].i)
    }
    assert.ok(Math.abs(flight[20].ankle - poses.takeoff.ankle) < .01)
    for (const [tick, spine] of [[0, 13], [16, 6.5], [32, 0], [200, 0]]) {
      assert.ok(Math.abs(flight[tick].spine - spine) < 1e-6, 'spine at ' + tick)
    }
    for (const [i, f] of flight.entries()) {
      assert.ok(Math.abs(f.shoulder - 116) < .01 && f.knee === 0)
      assert.ok(Math.abs(f.fold) < 1e-6, 'hips close at ' + f.i)
      if (i) assert.ok(f.spine <= flight[i - 1].spine + 1e-6, 'spine closes at ' + f.i)
      if (i >= 32) assert.ok(Math.abs(f.chest - f.leg) < .1)
    }
    // The landing matcher must pick up the straight hold, not the folded set.
    for (const f of frames.filter(f => f.i >= 390 && f.i <= 435)) assert.ok(f.fold < 1, 'refold at ' + f.i)
    assert.equal(game.lastLanding.direction, 'front')
    assert.ok(Math.abs(game.lastLanding.flip - 1) < .01)
    assert.equal(game.count, 2)
    sameDraws(frames, play(input, 560, i => i >= 120 && i % 17 === 0).frames)
  }
})

test('a short forward push goes from Set into a single fold, including after a half twist', t => {
  // Commit only 40 ms before takeoff, then pike on the rise. Repeat
  // facing the other way with a longer set and a tuck instead.
  const cases = [
    [1, 164, 'KeyD', sequence(['ArrowRight', 31, 131], ['Shift', 122, 175], ['KeyD', 164])],
    [-1, 533, 'KeyS', sequence(['ArrowLeft', 31, 131], ['ArrowUp', 240, 246],
      ['ArrowLeft', 382, 486], ['Shift', 489, 539], ['KeyS', 533])]
  ]
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const [facing, press, key, input] of cases) {
      const from = press - 32
      const run = every => play(preview(input), press + 70, i => i >= from && every(i), .5).frames
      const frames = run(() => true)
      const lift = frames.findIndex(f => !f.planted)
      assert.ok(lift > 0 && frames[lift].facing === facing)
      assert.ok(frames[lift].i < press)
      for (const [index, f] of frames.entries()) {
        if (f.i < press) assert.ok(f.fold < .01, 'early fold at ' + f.i)
        if (!index) continue
        const previous = frames[index - 1]
        if (index >= lift && f.i < press + 30) {
          assert.ok(Math.abs(f.shoulder - previous.shoulder) < 5, 'arm snap at ' + f.i)
          assert.ok(f.shoulder <= previous.shoulder + .01, 'second arm lift at ' + f.i)
          // The first clear sock sample can precede the final toe key.
          if (index > lift + 1 && f.i < press) assert.ok(f.spine <= previous.spine + 1e-6)
        }
        if (f.i >= press) assert.ok(f.fold >= previous.fold - 1e-6, 'second fold at ' + f.i)
      }
      const grip = key === 'KeyS' ? poses.tuck : poses.pike
      assert.ok(Math.abs(frames.at(-1).fold - grip.hip - grip.lean) < 1e-6)
      sameDraws(frames, run(i => i % 11 === 0))
    }
  }
})

test('releasing or tapping Set again on the rise never replays the forward bend', t => {
  const play = playback(t)
  for (const holds of [[['Shift', 110, 175]], [['Shift', 150, 181]], [['Shift', 110, 168], ['Shift', 180, 195]]]) {
    const input = preview(sequence(['ArrowRight', 37, 110], ...holds))
    const {frames} = play(input, 230, i => i >= 141, .5)
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1], b = frames[i]
      assert.ok(b.fold <= a.fold + 1e-6 && b.spine <= a.spine + 1e-6, 'reversal at ' + b.i)
      assert.ok(Math.abs(b.fold - a.fold) < 3, 'snap at ' + b.i)
    }
    assert.ok(Math.abs(frames.at(-1).fold) < .01)
    sameDraws(frames, play(input, 230, i => i >= 141 && i % 19 === 0, .5).frames)
  }
})

test('releasing Set early slows the visible flip smoothly without moving the scored turn', t => {
  // Times relative to Jump. A comes up 50 ms after takeoff, while
  // the straight impulse is still building. Space comes up afterwards.
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const arrow of ['ArrowRight', 'ArrowLeft']) {
      const input = preview(sequence([arrow, 26, 114], ['Shift', 112, 149], ['Space', null, 160]))
      const sign = arrow === 'ArrowRight' ? 1 : -1
      const {game, frames} = play(input, 260, i => i >= 155)
      const brake = frames.findIndex((f, i) => i && Math.abs(f.spin) < .3 * Math.abs(frames[i - 1].spin))
      assert.ok(brake > 15 && brake < 30)
      for (let i = brake - 14; i <= brake + 15; i++) {
        const a = frames[i - 2], b = frames[i - 1], c = frames[i]
        const speed = sign * (c.line - b.line)
        assert.ok(speed > 0, 'reversed at ' + c.i)
        assert.ok(Math.abs(speed - sign * (b.line - a.line)) < .16, 'rotation jerk at ' + c.i)
      }
      assert.ok(Math.abs(frames.at(-1).alignment) < 1e-6)
      const replay = replayRun(runLog(game.snapshot({athlete})), meter, clips)
      assert.equal(replay.angle, game.angle)
      assert.equal(replay.rotation, game.rotation)
      sameDraws(frames, play(input, 260, i => i >= 155 && i % 13 === 0).frames)
    }
  }
})

test('interrupting a Set opening follows the new grip even on the braking tick', t => {
  const play = playback(t)
  for (const key of ['KeyS', 'KeyD', 'ArrowUp', 'Shift']) {
    for (const at of [176, 177, 178]) {
      const input = preview(sequence(['ArrowRight', 26, 114], ['Shift', 112, 149],
        ['Space', null, 160], [key, at, at + 23]))
      const {frames} = play(input, 195, i => i >= 162, .35)
      for (let i = 2; i < frames.length; i++) {
        const a = frames[i - 2], b = frames[i - 1], c = frames[i]
        assert.ok(Math.abs(c.line - 2 * b.line + a.line) < .35, key + ' at ' + at + ' jumps on ' + c.i)
      }
      sameDraws(frames, play(input, 195, i => i >= 162 && i % 7 === 0, .35).frames)
    }
  }
})

test('returning to a forward Set keeps the arm reach from an interrupted pike', t => {
  const play = playback(t)
  for (const hold of [[['Shift', 114]], [['Shift', 114, 171], ['Shift', 186]]]) {
    const input = preview(sequence(['ArrowRight', 31, 114], ...hold, ['KeyD', 164, 186]))
    const run = every => play(input, 249, i => i >= 156 && every(i), .5).frames
    const frames = run(() => true)
    assert.ok(frames.some(f => f.shoulder < 90 && f.fold > 20))
    for (let i = 1; i < frames.length; i++) {
      assert.ok(Math.abs(frames[i].shoulder - frames[i - 1].shoulder) < 6, 'arm jump at ' + frames[i].i)
    }
    assert.ok(Math.abs(frames.at(-1).shoulder - 116) < .01)
    assert.ok(Math.abs(frames.at(-1).fold) < .01)
    sameDraws(frames, run(i => i % 13 === 0))
  }
})

test('a held Set can enter, land and rebound on the live and replay clocks', t => {
  const play = playback(t)
  for (const arrow of ['ArrowLeft', 'ArrowRight']) {
    const input = preview(somersault(arrow, 70, 'Shift'))
    const {game, frames} = play(input, 525, i => i >= 370, .25)
    const touch = frames.find(f => f.planted)
    assert.ok(touch?.draft && touch.knee > 0)
    assert.equal(game.count, 2)
    assert.equal(game.lastLanding.to, 'feet')
    assert.ok(Math.abs(game.lastLanding.flip - 1) < .03)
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

test('the triff uses Set and two separate half twists, including on a skipped draw', t => {
  const play = playback(t)
  const input = preview(examples.triff.input)
  const {game, frames} = play(input, 1340, i => i >= 850, .25)
  const at = i => frames[i - 850]
  assert.ok(at(952).spine < -25.9 && at(952).turn === 0)
  assert.ok(at(1040).knee > 100 && Math.abs(at(1040).turn - 180) < 1e-6)
  assert.ok(Math.abs(at(1265).turn - 360) < 1e-6)
  assert.equal(game.lastLanding.skill, 'Triff half in half out')
  assert.equal(game.lastLanding.shape, 'tuck')
  assert.ok(Math.abs(game.lastLanding.flip - 3) < .01)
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

test('interrupting a planted entry samples the ankle and shoulders at the input tick', t => {
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const [arrow, charge, key, press] of [
      ['ArrowLeft', 88, 'Shift', 444], ['ArrowRight', 82, 'KeyF', 441]
    ]) {
      const flip = somersault(arrow, charge)
      const input = preview((game, i) => {
        flip(game, i)
        if (i === press) game.press(key)
      }, {entryTime: 80, entryLimit: 35})
      const end = press + 12
      const dense = play(input, end, i => i >= press - 9, .35).frames
      const sparse = play(input, end, i => i === press - 9 || i >= press, .35).frames
      assert.ok(dense[8].planted && dense[8].draft)
      sameDraws(dense, sparse)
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
    ['ArrowLeft', null, false], ['ArrowLeft', 151, true], ['ArrowLeft', 171, false]]) {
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

// Measure the articulated body after all of the visible pose, support and
// hand adjustments. The transform at the root alone can hide a moving pivot.
function checkFlight({game, frames}, count, support = 'feet') {
  const lift = frames.findIndex(f => f.count === count && f.phase === 'air' && !f.planted)
  assert.ok(lift > 3 && frames[lift].support === support)
  const rise = frames.slice(lift).filter(f => f.v > 0)
  assert.ok(rise.length >= 25)
  for (let i = 0; i < rise.length; i++) {
    const f = rise[i]
    const tag = support + ' at ' + f.i
    assert.ok(Math.abs(f.center.x - f.solverX) < 1e-7, 'sideways correction on ' + tag)
    assert.ok(Math.abs(f.center.y - f.solverY) < 1e-7, 'height correction on ' + tag)
    assert.ok(f.gap > -.0001, 'sock through the bed on ' + tag)
    // The last interpolated bed tick can precede the launch impulse.
    if (i < 3) continue
    const a = rise[i - 2].center, b = rise[i - 1].center
    // The spring rounds each position to 1e-7 m before the next tick.
    assert.ok(Math.abs(f.center.x - 2 * b.x + a.x) < 3e-7, 'sideways acceleration on ' + tag)
    assert.ok(Math.abs(f.center.y - 2 * b.y + a.y + game.gravity * game.stepSize ** 2) < 3e-7,
      'extra acceleration on ' + tag)
  }
}

test('the drawn mass follows one flight through Set, pike, a short back and a twist', t => {
  const front = sequence(['ArrowRight', 103, 487], ['Shift', 481, 533], ['KeyD', 529])
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const [input, start, jump] of [[examples.twist.input, 125, 1], [front, 490, 2],
      [examples.under.input, 490, 2], [examples.contact.input, 905, 3]]) {
      const run = play(preview(input), start + 93, i => i >= start, athlete === 'male' ? 0 : .65, true)
      checkFlight(run, jump)
    }
  }
})

test('leaving the back or seat does not add a second lift in flight', t => {
  const backDrop = sequence(['ArrowRight', 103, 487], ['Shift', 481, 533], ['KeyD', 529, 636],
    ['KeyF', 635, 711], ['ArrowUp', 660, 671], ['ArrowRight', 700, 795], ['Space', 0, 792])
  const seat = sequence(['KeyD', 189, 462], ['ArrowLeft', 486, 541], ['Shift', 517, 518],
    ['KeyS', 518, 537], ['KeyF', 519, 520])
  checkFlight(playback(t)(preview(backDrop), 1010, i => i >= 925, .3, true), 3, 'back')
  checkFlight(playback(t, 'female')(preview(seat), 590, i => i >= 510, .85, true), 2, 'seat')
})

test('an off-axis landing without a matched entry still rises through the release', t => {
  const play = playback(t, 'female')
  for (const input of [
    sequence(['ArrowLeft', 49, 137], ['ArrowUp', 436, 526]),
    sequence(['ArrowRight', 53, 141], ['Shift', 410, 417], ['KeyS', 415, 418], ['ArrowUp', 427, 517])
  ]) {
    const run = play(preview(input), 555, i => i >= 470, .2, true)
    const {frames} = run
    const launch = frames.findIndex(f => f.count === 2)
    assert.ok(launch > 10 && Math.abs(frames[launch].ankleX - frames[launch].solverX) > .25)
    for (let j = launch - 10; j <= launch + 8; j++) {
      const a = frames[j - 2], b = frames[j - 1], c = frames[j]
      assert.ok(c.center.y > b.center.y, 'reversed push at ' + c.i)
      assert.ok(Math.abs(c.center.y - 2 * b.center.y + a.center.y) < .01, 'broken push at ' + c.i)
    }
    checkFlight(run, 2)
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

test('restarting Jump during a connection follows the same stance on a skipped draw', t => {
  const play = playback(t)
  for (const [arrow, release, jump, commit] of [
    ['ArrowLeft', 109, 476, 480], ['ArrowRight', 113, 484, 480], ['ArrowRight', 109, 502, 482]
  ]) {
    const input = preview(sequence([arrow, 31, release], ['Space', jump, 423], ['ArrowRight', 422, commit]))
    const {frames} = play(input, jump + 32, i => i >= 450, .35)
    const skipped = play(input, jump + 32, i => i === 450 || i > jump, .35)
    sameDraws(frames, skipped.frames)
    for (let i = 2; i < frames.length; i++) {
      const a = frames[i - 2], b = frames[i - 1], c = frames[i]
      if (c.i < jump || !c.planted) continue
      assert.ok(Math.abs(c.x - 2 * b.x + a.x) < .003, 'pivot skipped at ' + c.i)
      assert.ok(Math.abs(c.headX - 2 * b.headX + a.headX) < .01, 'head skipped at ' + c.i)
    }
  }
})

test('a low flip releases the sheet before the next shape changes the collision height', t => {
  // Jump comes back late enough that the next flight barely clears
  // the sheet. The previous toe roll used to last almost to the apex.
  for (const athlete of ['male', 'female']) {
    const play = playback(t, athlete)
    for (const [first, second, key, press] of [
      ['ArrowRight', 'ArrowRight', 'KeyD', 532],
      ['ArrowLeft', 'ArrowRight', 'KeyS', 524],
      ['ArrowLeft', 'ArrowLeft', 'Shift', 558],
      ['ArrowLeft', 'ArrowLeft', 'ArrowUp', 523],
      ['ArrowLeft', 'ArrowLeft', 'KeyF', 553]
    ]) {
      const forward = first === 'ArrowRight'
      const input = preview(sequence([first, 31, 109], ['Space', forward ? 502 : 503, 423],
        [second, 422, forward ? 482 : 481], [key, press, 640]))
      const {frames, game} = play(input, 572, i => i >= 514, .35, true)
      assert.equal(game.count, 2)
      assert.ok(frames[0].planted && !frames.at(-1).planted)
      checkFlight({frames, game}, 2)
      for (let i = 1; i < frames.length; i++) {
        const a = frames[i - 1], b = frames[i]
        assert.ok(Math.abs(b.y - a.y) < .04, key + ' lifted the centre at ' + b.i)
        assert.ok(Math.abs(b.shoulder - a.shoulder) < 16, key + ' snapped the arms at ' + b.i)
        assert.ok(Math.abs(b.headX - a.headX) < .05, key + ' moved the head at ' + b.i)
        assert.ok(Math.abs(b.ankleX - a.ankleX) < .06, key + ' moved the foot at ' + b.i)
      }
      sameDraws(frames, play(input, 572, i => i >= 514 && i % 11 === 0, .35).frames)
    }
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
