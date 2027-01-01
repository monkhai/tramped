import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter, poses} from '../../web/flight.js'
import {RecordedFlight, replayRun, runLog} from '../../web/run-log.js'
import {springFrame} from '../../web/visuals/spring-frame.js'
import {examples} from './free-play.js'
import {filmstrip, reviewTrack, screenLimit} from './review-track.js'

const meter = bodyMeter()
const {clips} = session(poses, await savedClips())
function run(example, end) {
  const game = new RecordedFlight(meter, clips)
  Object.assign(game.settings, {controlledTravel: true, entryTime: 220, entryLimit: 25, entryStart: 62})
  for (let i = 0; i < end; i++) {
    game.buffer = (i % 5) * .0008
    example.input(game)
    game.buffer = 0
    game.step()
  }
  return game
}

function sample(game) {
  const {keys, phase, support, count, x, v, angle, yaw, airY, spin, fall, stroke, contactStop} = game
  return {keys: [...keys], phase, support, count, x, v, angle, yaw, airY, spin, stroke, contactStop,
    heights: [...game.surface.heights], pose: fall?.pose ?? springFrame(game).pose}
}

test('review seeks across contact, takeoff and fractional twist inputs reproduce each full tick', () => {
  for (const [example, end] of [[examples.twist, 800], [examples.triff, 1300], [examples.contact, 992]]) {
    const game = run(example, end)
    const text = runLog(game.snapshot())
    const track = reviewTrack(text, meter, clips)
    assert.ok(track.beds.length >= 2)
    const ticks = [end, 0, 100, 99, 102, 115, 133, 337, 500, 512, 515, 710, ...track.beds.flatMap(
      b => [b.at - 1, b.at, b.at + 1, b.lift - 1, b.lift, Math.min(b.lift + 1, end)])]
    const expected = new Map()
    replayRun(text, meter, clips, (g, at) => {
      if (!ticks.includes(at)) return
      g.buffer = g.stepSize
      expected.set(at, sample(g))
    })
    for (const tick of [...ticks, ...ticks.reverse()]) {
      assert.deepEqual(sample(track.seek(tick)), expected.get(tick), example.label + ' at ' + tick)
      const trail = track.trail('tick', tick)
      assert.equal(trail.length, Math.min(tick, 40) + 1)
      const {x, airY} = expected.get(tick)
      assert.deepEqual(trail.at(-1), [x, airY])
      if (expected.has(tick - 1)) assert.deepEqual(trail.at(-2), [expected.get(tick - 1).x, expected.get(tick - 1).airY])
    }
    assert.equal(runLog(game.snapshot()), text)
  }
})

test('marked screens and simulation frames reopen in one replayable JSONL file', () => {
  const game = run(examples.set, 150)
  const film = filmstrip()
  function capture(id) {
    const frame = springFrame(game)
    film.capture(game, frame, frame.pose, {x: 0, y: 1, z: 0}, {x: 0, y: 2}, undefined, frame.x, id * 16, true)
  }
  capture(1)
  const first = [...film.read()[0].picture.surface.heights]
  game.step()
  capture(2)
  assert.deepEqual([...film.read()[0].picture.surface.heights], first)
  const plain = runLog(game.snapshot())
  const a = reviewTrack(plain, meter, clips, film.read())
  assert.equal(a.nearest(150), 1)
  const here = {mode: 'screen', index: 0, id: 1}
  a.marks.push({...here, time: a.screens[0].time, note: 'Right foot', point: {x: .03, y: .16}},
    {mode: 'tick', time: 51, index: 51, note: '<lift>\n↑'})
  const text = a.file(here)
  const b = reviewTrack(text, meter, clips)
  assert.deepEqual(b.position, here)
  assert.deepEqual(b.marks, a.marks)
  assert.deepEqual(b.screens[0].picture.surface.heights, first)
  assert.deepEqual(sample(replayRun(text, meter, clips)), sample(replayRun(plain, meter, clips)))
  assert.equal(b.file(here), text)
  assert.throws(() => reviewTrack(text.replace('"id":1', '"id":3'), meter, clips))
  assert.throws(() => reviewTrack(text.replace('"columns":10', '"columns":99'), meter, clips))
  assert.throws(() => reviewTrack(text.replace('"index":0,"id":1', '"index":100'), meter, clips))
  assert.throws(() => reviewTrack(text.replace('"time":51', '"time":0'), meter, clips))
})

test('an older Studio review keeps its airborne release without changing live or ordinary replay rules', () => {
  const game = run({input(g) {
    const i = Math.round(g.total / g.stepSize)
    if (!i) g.press('Space')
    if (i === 32) g.press('ArrowLeft')
    if (i === 180) g.release('ArrowLeft')
  }}, 216)
  const runFile = game.snapshot()
  assert.equal(game.flipped, false)
  assert.equal(reviewTrack(runLog(runFile), meter, clips).seek(216).flipped, false)
  runFile.header.rulesVersion = 4
  const old = runLog(runFile)
  const review = reviewTrack(old, meter, clips)
  assert.equal(review.seek(216).flipped, true)
  assert.ok(review.seek(216).flipInput.airborne)
  assert.equal(review.seek(175).flipped, false)
  assert.equal(review.seek(216).flipped, true)
  const exported = review.file({mode: 'tick', index: 181})
  assert.equal(reviewTrack(exported, meter, clips).header.rulesVersion, 4)
  assert.throws(() => replayRun(old, meter, clips))
  runFile.header.settings.controlledTravel = false
  assert.throws(() => reviewTrack(runLog(runFile), meter, clips))
})

test('As played keeps two draws of one tick and a hitch but skips time in the pause menu', () => {
  const game = run(examples.set, 150)
  const film = filmstrip()
  function draw(now) {
    const frame = springFrame(game)
    film.capture(game, frame, frame.pose, {x: 0, y: 1, z: 0}, {x: 0, y: now / 1000}, undefined, frame.x, now, true)
  }
  draw(100)
  draw(119)
  game.step()
  draw(265)
  film.pause()
  game.step()
  draw(5000)
  const live = reviewTrack(runLog(game.snapshot()), meter, clips, film.read())
  const file = live.file({mode: 'screen', index: 1, id: 2})
  const saved = reviewTrack(file, meter, clips)
  for (const {clock, screens, firstDraw, trail} of [live, saved]) {
    assert.deepEqual(trail('screen', 3), screens.map(({picture: p}) => [p.x, p.airY]))
    assert.equal(firstDraw(150), 0)
    assert.equal(firstDraw(151), 2)
    assert.equal(screens[0].time, screens[1].time)
    assert.deepEqual(screens.map(s => s.picture.height), [.1, .119, .265, 5])
    assert.equal(clock.frame(18.9), 0)
    assert.equal(clock.frame(19), 1)
    assert.equal(clock.frame(164.9), 1)
    assert.equal(clock.frame(165), 2)
    assert.ok(clock.time(3) > 165 && clock.time(3) < 175)
  }
})

test('screen history is bounded, ordered and reset between attempts', () => {
  const game = run(examples.contact, 68)
  const film = filmstrip()
  const frame = springFrame(game)
  for (let i = 0; i < screenLimit + 8; i++) {
    game.total += .005
    film.capture(game, frame, frame.pose, {}, {}, 0, 0, i, true)
    if (i === 6) film.remember({screens: film.read(), marks: [
      {mode: 'screen', index: 4, id: 5, note: 'Held ankle'}, {mode: 'tick', index: 73, note: 'Takeoff'}
    ]})
  }
  assert.equal(film.read().length, screenLimit)
  assert.equal(film.read()[0].id, 9)
  assert.equal(film.read().at(-1).id, screenLimit + 8)
  const {marks, screens} = film.take()
  assert.equal(screens[marks[0].index].id, 5)
  assert.equal(marks[1].index, 73)
  assert.equal(screens.length, screenLimit + 1)
  film.reset()
  assert.deepEqual(film.take(), {screens: [], marks: []})
})

test('scrubbing back through a missed landing restores the original articulated fall', () => {
  const g = run({input(g) {
    const i = Math.round(g.total / g.stepSize)
    if (!i) g.press('Space')
    if (i === 26) g.press('ArrowRight')
    if (i === 112) g.press('Shift')
    if (i === 114) g.release('ArrowRight')
    if (i === 149) g.release('Shift')
  }}, 701)
  assert.equal(g.phase, 'miss')
  const track = reviewTrack(runLog(g.snapshot()), meter, clips)
  const miss = track.beds.at(-1)
  assert.ok(miss.miss)
  assert.equal(track.seek(miss.at).phase, 'miss')
  assert.notEqual(track.seek(miss.at - 1).phase, 'miss')
  const expected = sample(track.seek(688))
  track.seek(498)
  track.seek(331)
  assert.deepEqual(sample(track.seek(688)), expected)
})
