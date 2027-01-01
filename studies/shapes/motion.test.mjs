import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter, poses} from '../../web/flight.js'
import {createPracticeFlight} from '../../web/practice-mode.js'
import {springFrame} from '../../web/visuals/spring-frame.js'
import {soleSupport} from '../../web/visuals/contact.js'
import {castRig} from '../../web/visuals/rig.js'
import {reach} from '../../web/film/reach.js'
import {createTrampoline} from '../trampoline/model.js'
import {figure} from './figure.js'
import {directions, entrySide, pairs, recordings, shapes, studies} from './motion.js'
import {frameLink, readPosition} from './links.js'
import {workspaces} from './workspace.js'
import {entrySettings} from './entry-settings.js'
import {entryAngle, entryStart} from './live-entry.js'
import {pitchOf} from './contact-pose.js'

const saved = await savedClips()
const read = recordings(saved)
const meter = bodyMeter()
const {clips} = session(poses, saved)
const key = {straight: 'KeyF', pike: 'KeyD', tuck: 'KeyS'}

test('entry requires both strict thresholds on the last turn, including after a half twist', () => {
  for (const yaw of [0, Math.PI]) {
    const frames = [-360, -91, -90, -89, -80, -45, 0].map(angle => ({visualAngle: angle * Math.PI / 180, yaw}))
    assert.equal(entryStart(frames, 6, .005, 220, 90), 3)
    assert.equal(entryStart(frames, 6, .005, 15, 90), 4)
    assert.equal(entryStart(frames, 6, .005, 15, 45), 6)
  }
})

test('visible trials match the first open key allowed by time and angle, independently of landing tolerance', () => {
  const library = workspaces(read, 'female')
  const defaults = entrySettings(new URLSearchParams())
  const take = trial => library.resolve({id: 'entry', direction: 'visible', trial: {...defaults, ...trial}})
  const lead = t => (t.contact - t.trial.first) * t.step * 1000
  const center = take({sample: 'center'}), short = take({sample: 'short'})
  assert.equal(lead(center), 215)
  assert.equal(lead(short), 155)
  assert.ok(Math.abs(pitchOf(short.frames[short.trial.first - 1])) >= defaults.start)
  assert.ok(Math.abs(pitchOf(short.frames[short.trial.first])) < defaults.start)
  const late = take({time: 110, start: 100})
  assert.equal(lead(late), 105)
  assert.ok(late.trial.startKey > short.trial.startKey)
  const held = take({sample: 'layout', time: 400, start: 100})
  assert.ok(entryAngle(held.frames[0], held.frames[held.contact]) < -180)
  assert.equal(held.trial.first, held.release)
  assert.ok(held.release > 0 && lead(held) < 110 && held.trial.startKey > 30)
  assert.ok(Math.abs(pitchOf(held.frames[held.release - 1])) < 62)
  assert.equal(lead(take({sample: 'layout', time: 80})), 75)
  const shortest = take({time: 80, start: 35})
  assert.equal(lead(shortest), 35)
  for (const t of [shortest, held]) {
    const approach = t.frames.slice(t.trial.first)
    for (let i = 1; i < approach.length; i++) {
      assert.ok(Math.abs(approach[i].pose.shoulder - approach[i - 1].pose.shoulder) < 8)
    }
  }
  const miss = take({limit: 24})
  assert.equal(miss.trial.accepted, false)
  assert.equal(miss.frames.length, miss.contact + 1)
  assert.ok(short.trial.accepted && short.frames.length > short.contact + 1)
  assert.deepEqual(miss.frames.map(f => f.pose), short.frames.slice(0, miss.contact + 1).map(f => f.pose))
  assert.equal(take({sample: 'long', limit: 29}).trial.accepted, false)
  assert.equal(take({sample: 'long', limit: 30}).trial.accepted, true)
})

test('entry links carry all three controls without changing the original reference or other studies', () => {
  const link = readPosition('#entry/visible/69/0.25?sample=layout&time=180&start=55&limit=22')
  assert.deepEqual(link.trial, {sample: 'layout', time: 180, start: 55, limit: 22})
  const url = new URL(frameLink('https://local.test/shapes.html', {...link, athlete: 'female'}))
  assert.deepEqual(readPosition(url.hash), link)
  assert.equal(readPosition('#entry/visible').trial, undefined)
  assert.equal(readPosition('#entry/visible?sample=center').trial.time, 220)
  for (const bad of ['time=222', 'time=0', 'time=405', 'start=101', 'limit=36', 'limit=19&limit=20', 'foo=25']) {
    assert.ok(readPosition('#entry/visible?sample=short&' + bad).invalid)
  }
  assert.ok(readPosition('#entry/blind?sample=short').invalid)
})

function displayTick(game) {
  game.advance(.005 / game.settings.speed)
  const live = springFrame(game)
  const {turns, curve, ...frame} = live
  const visible = reach(live.pose, {...live, time: game.total - game.stepSize, count: game.count,
    stroke: game.stroke, incomingSpin: game.incomingSpin})
  frame.displayPose = visible === live.pose ? undefined : visible
  frame.touchPose = game.stroke?.touch
  frame.finishing = !!game.outBounce?.pose
  return frame
}

// A keyboard replay on the public wall clock, independent of the studio's
// event-driven cuts. Use fixed input ticks from the first High Bounce jump.
function play(id, direction) {
  const [from, to] = id.split('-')
  const first = from === 'takeoff' ? to : from
  const arrow = direction === 'forward' ? 'ArrowRight' : 'ArrowLeft'
  const game = createPracticeFlight(meter, clips)
  const at = new Map()
  const change = first === 'twist' ? 51 : 20
  if (from !== 'takeoff') {
    at.set(change, () => {
      if (key[from]) game.release(key[from])
      if (key[to]) game.press(key[to])
    })
  }
  if (id.includes('twist')) {
    const start = first === 'twist' ? 0 : change
    const before = at.get(start)
    at.set(start, () => { before?.(); game.press('ArrowUp') })
    at.set(start + 5, () => game.release('ArrowUp'))
    at.set(start + 15, () => game.press('ArrowUp'))
    at.set(start + 20, () => game.release('ArrowUp'))
  }
  game.press('Space')
  game.press(arrow)
  const frames = []
  let launch, bottom = 0
  for (let tick = 0; tick < 300; tick++) {
    if (game.stage === 'rebound' && game.keys.has(arrow)) {
      game.release(arrow)
      if (key[first]) game.press(key[first])
    }
    if (game.count) at.get(tick - launch)?.()
    const frame = displayTick(game)
    frames.push(frame)
    if (game.count && launch === undefined) launch = tick + 1
    if (frame.airY < frames[bottom].airY && !game.count) bottom = tick
  }
  const start = from === 'takeoff' ? bottom : launch - 1 + change
  return {frames: frames.slice(start), lift: from === 'takeoff' ? launch - 1 - bottom : null,
    speed: game.settings.speed, step: game.stepSize}
}

test('all 16 paths come from Free Play with no self-transitions or reverse takeoffs', () => {
  assert.deepEqual(shapes, ['straight', 'pike', 'tuck', 'twist'])
  assert.deepEqual(directions, ['forward', 'backward'])
  assert.equal(new Set(pairs).size, 16)
  for (const id of ['tuck-tuck', 'straight-takeoff', 'puck-pike']) assert.throws(() => read(id, 'forward'))
  assert.throws(() => read('takeoff-tuck', 'reverse'))
})

test('held shape keys and queued twist taps have the same effect as input at liftoff', () => {
  // Deliver the input before integrating the tick that confirms takeoff.
  // Waiting until the counter changes would miss that first 5 ms of flight.
  const take = read('takeoff-straight', 'backward')
  const lift = take.firstTick - 1 + take.lift
  function replay(input, at) {
    const game = createPracticeFlight(meter, clips)
    game.press('Space')
    game.press('ArrowLeft')
    const frames = []
    for (let i = 0; i <= lift + 60; i++) {
      if (game.stage === 'rebound' && game.keys.has('ArrowLeft')) game.release('ArrowLeft')
      if (i === at) game.press(input)
      if (input === 'ArrowUp') {
        if (i === at + 5 || i === at + 20) game.release(input)
        if (i === at + 15) game.press(input)
      }
      const frame = displayTick(game)
      assert.equal(game.count, i < lift ? 0 : 1)
      frames.push({pose: frame.pose, angle: frame.angle, yaw: frame.yaw, x: frame.x, airY: frame.airY, spin: game.spin})
    }
    return frames
  }
  for (const input of [...Object.values(key), 'ArrowUp']) {
    const atLift = replay(input, lift)
    assert.deepEqual(replay(input, lift - 25), atLift, input + ' queued on rebound')
    assert.notDeepEqual(replay(input, lift + 5), atLift, input + ' pressed after liftoff')
  }
})

test('both backward arm paths follow Free Play yaw and flip from the first tap through the opening', () => {
  const library = workspaces(read, 'male')
  const stock = read('takeoff-twist', 'backward')
  const lift = stock.firstTick - 1 + stock.lift
  for (const arms of ['straight', 'bent']) for (const keyMs of [0, 5, 125, 300]) {
    const game = createPracticeFlight(meter, clips)
    const take = library.resolve({id: 'takeoff-twist', direction: 'backward', arms, keyMs})
    const first = lift + keyMs / 5
    const second = first + (arms === 'bent' ? 15 : 30)
    game.press('Space')
    game.press('ArrowLeft')
    let eighth, quarter, half, full, peak = 0, yaw = 0, speed = 0, flipSpeed
    for (let i = 0; i < lift + take.frames.length - take.lift; i++) {
      if (game.stage === 'rebound' && game.keys.has('ArrowLeft')) game.release('ArrowLeft')
      if (i === first || i === second) game.press('ArrowUp')
      if (i === first + 5 || i === second + 5) game.release('ArrowUp')
      const live = displayTick(game)
      if (i <= lift) continue
      const index = take.lift + i - lift
      const frame = take.frames[index]
      assert.equal(frame.yaw, live.yaw)
      assert.equal(frame.spin, live.spin)
      assert.ok(Math.abs(frame.angle - live.angle - 2 * Math.PI) < 1e-9)
      if (i - lift >= 14) {
        const error = Math.abs(frame.visualAngle - live.visualAngle - 2 * Math.PI)
        const boost = i >= first + 15 && i <= first + 23
        assert.ok(error < (boost ? Math.PI / 180 : 1e-9))
        const flip = frame.visualAngle - take.frames[index - 1].visualAngle
        if (boost) assert.ok(Math.abs(flip - flipSpeed) < .003, 'smooth flip boost at ' + index)
        flipSpeed = flip
      }
      const change = frame.visualYaw - yaw
      if (i <= first) assert.equal(frame.visualYaw, 0, 'no turn before the tap')
      else if (!half) {
        assert.ok(change > 0, 'turn from the first tick after the tap')
        const limit = i <= first + 3 ? .024 : .004
        assert.ok(Math.abs(change - speed) < limit, 'no step into cruise speed at ' + index)
      }
      if (i === first + 5) assert.ok(frame.visualYaw > .10 && frame.visualYaw < .14, 'visible twist after 25 ms')
      if (i === first + 11) assert.ok(frame.visualYaw > .27 && frame.visualYaw < .32, 'turn through the arch at 55 ms')
      if (live.yaw >= Math.PI) assert.equal(frame.visualYaw, live.yaw)
      yaw = frame.visualYaw
      speed = change
      if (yaw >= Math.PI / 4) eighth ??= index
      if (yaw >= Math.PI / 2) quarter ??= index
      if (live.yaw >= Math.PI) half ??= index
      if (live.yaw >= 2 * Math.PI) full ??= index
      if (half) {
        // The game still drives the arms and opening. Only the bent
        // hold adds a little thoracic flexion in the study.
        const hold = arms === 'bent' && live.pose.twistPull
        assert.deepEqual(frame.pose, hold
          ? {...live.pose, middle: 4 * hold, chest: 4 * hold, upperChest: 4 * hold, neck: -3 * hold}
          : live.pose)
      }
      peak = Math.max(peak, live.pose.twistPull ?? 0)
    }
    assert.equal(peak, arms === 'bent' ? 1 : 0)
    assert.equal(take.eighthTwist, eighth)
    assert.equal(take.quarterTwist, quarter)
    assert.equal(take.arrival, half)
    assert.equal(take.fullTwist, full)
  }
})

test('entry depends on the incoming flip and half-twist parity, independent of facing', () => {
  for (const facing of ['left', 'right']) for (const twist of [0, .5, 1, 1.5, 2, -1.5]) {
    const odd = !Number.isInteger(twist)
    assert.equal(entrySide({direction: 'front', facing, twist}), odd ? 'visible' : 'blind')
    assert.equal(entrySide({direction: 'back', facing, twist}), odd ? 'blind' : 'visible')
  }
  assert.throws(() => entrySide({direction: 'back', twist: .25}))
})

// Two real, untwisted singles. The fixed keyboard replay runs through
// both parts of each bounce without consulting the recorder's cut points.
for (const [arrival, exit, arrow, first, low, release, end] of [
  ['blind', 'forward', 'ArrowRight', 397, 472, 476, 507],
  ['visible', 'backward', 'ArrowLeft', 396, 473, 477, 511]
]) {
  test(arrival + ' entry and ' + exit + ' exit share the exact bottom of a connected bounce', () => {
    const game = createPracticeFlight(meter, clips)
    game.press('Space')
    const ticks = []
    for (let t = 0; t < end; t++) {
      if (t === 31 || t === 294) game.press(arrow)
      if (t === 113 || t === release) game.release(arrow)
      ticks[t + 1] = displayTick(game)
    }
    const a = read('entry', arrival), b = read('exit', exit)
    assert.equal(game.lastLanding.to, 'feet')
    assert.equal(entrySide(game.lastLanding), arrival)
    assert.ok(Math.abs(game.lastLanding.flip - 1) < .02)
    assert.equal(game.lastLanding.twist, 0)
    assert.equal(a.firstTick, first)
    assert.equal(b.firstTick, low)
    assert.equal(a.contact * a.step, .215)
    assert.equal(b.lift, end - low)
    assert.deepEqual(a.frames, ticks.slice(first, low + 1))
    assert.deepEqual(b.frames, ticks.slice(low, end + 1))
    assert.deepEqual(a.frames.at(-1), b.frames[0])
    assert.notEqual(a.frames.at(-1).pose, b.frames[0].pose)
    assert.equal(b.frames[0].airY, Math.min(...ticks.slice(first).map(f => f.airY)))
    assert.equal(b.frames.at(-1).phase, 'air')
    // At toe-off the picture samples the tick just before the impulse.
    assert.equal(Math.sign(game.spin), exit === 'forward' ? -1 : 1)
  })
}

for (const athlete of ['male', 'female']) {
  test(athlete + ' socks meet and leave the displayed sheet at the marked frames', () => {
    const rig = castRig(athlete), bed = createTrampoline()
    const actor = figure(rig, bed), support = soleSupport(rig, bed.bed)
    function gap(frame) {
      actor.place(frame)
      return -support(0, -Infinity)
    }
    for (const key of studies) {
      const take = read(...key.split('/'))
      const marker = take.contact ?? take.lift
      const before = gap(take.frames[marker - 1]), at = gap(take.frames[marker])
      if (take.id === 'entry') assert.ok(before > .001 && Math.abs(at) < 1e-6)
      else assert.ok(Math.abs(before) < 1e-6 && at > .001)
    }
    bed.dispose()
  })
}

test('bed studies have their own links and preserve both transition workspaces', () => {
  const library = workspaces(read)
  library.remember(library.open(readPosition('#pike-straight/backward/5')))
  assert.deepEqual(studies, ['entry/blind', 'entry/visible', 'exit/forward', 'exit/backward'])
  for (const [i, key] of studies.entries()) {
    const position = library.open(readPosition('#' + key))
    assert.equal(position.frame, i < 2 ? 43 : 0)
    assert.equal(position.rate, .1)
    const saved = {...position, frame: 3 + i, loop: true, rate: .25}
    library.remember(saved)
    const url = new URL(frameLink('https://local.test/shapes.html', {...saved, athlete: 'female'}))
    const shared = library.open(readPosition(url.hash))
    assert.equal(shared.frame, 3 + i)
    assert.equal(shared.rate, .25)
  }
  for (const [i, key] of studies.entries()) assert.equal(library.resume(readPosition('#' + key)).frame, 3 + i)
  assert.equal(library.lastDirection, 'backward')
  assert.equal(library.resume({direction: 'backward'}).frame, 5)
  assert.equal(library.resume({direction: 'forward'}).id, 'takeoff-tuck')
  for (const key of ['entry/forward', 'exit/blind', 'entry/both', 'exit/both', 'tuck-pike/visible']) {
    assert.equal(readPosition('#' + key).invalid, true)
    assert.throws(() => read(...key.split('/')))
  }
})

for (const direction of directions) for (const id of pairs) {
  test(id + ' ' + direction + ' matches every Free Play display tick', () => {
    const take = read(id, direction)
    const actual = play(id, direction)
    assert.equal(take.lift, actual.lift)
    assert.equal(take.step, actual.step)
    assert.equal(take.speed, actual.speed)
    // The game's twist clock depends on the shape the player leaves.
    const twistEntry = {takeoff: 51, straight: 61, pike: 47, tuck: 47}
    const [from, to] = id.split('-')
    const duration = to === 'twist' ? twistEntry[from] : from === 'twist' ? 51
      : id === 'straight-pike' ? 29 : take.lift ? 20 : 21
    assert.equal(take.frames.length, (take.lift ?? 0) + duration + 1)
    if (id === 'straight-pike') {
      assert.equal(take.arrival, 21)
      assert.deepEqual(take.frames[take.arrival].pose, poses.pike)
    }
    for (const [i, frame] of take.frames.entries()) {
      assert.deepEqual(frame, actual.frames[i], 'display tick ' + i)
    }
    const end = take.frames.at(-1)
    if (to === 'twist') {
      assert.ok(end.pose.twistPull > .999)
      assert.ok(take.frames.at(-2).yaw < Math.PI && end.yaw >= Math.PI)
    } else assert.deepEqual(end.pose, poses[to])
  })
}

test('every position is independent, even during a shared overhead hold', () => {
  const frames = pairs.flatMap(id => directions.flatMap(dir => read(id, dir).frames))
  assert.equal(new Set(frames.map(f => f.pose)).size, frames.length)
  assert.equal(new Set(frames.map(f => f.surface.heights)).size, frames.length)
  const local = recordings(saved)
  const {frames: forward, lift} = local('takeoff-tuck', 'forward')
  const value = poses.takeoff.shoulder
  forward[lift].pose.shoulder -= 5
  assert.equal(forward[lift - 1].pose.shoulder, value)
  assert.equal(local('takeoff-tuck', 'backward').frames[lift].pose.shoulder, value)
  assert.equal(local('takeoff-pike', 'forward').frames[lift].pose.shoulder, value)
  assert.equal(poses.takeoff.shoulder, value)
})

test('each direction records its own flip input and simulation frames', () => {
  for (const id of pairs) {
    const forward = read(id, 'forward'), backward = read(id, 'backward')
    assert.equal(forward.direction, 'forward')
    assert.equal(backward.direction, 'backward')
    assert.notEqual(forward.frames, backward.frames)
    assert.ok(forward.frames.at(-1).angle < 0 && backward.frames.at(-1).angle > 0)
  }
})

test('the game defines the loaded bed, liftoff and wrap at the shared cut points', () => {
  for (const direction of directions) {
    const {frames, lift} = read('takeoff-tuck', direction)
    assert.equal(frames[0].phase, 'bed')
    assert.ok(frames[0].airY < frames[lift].airY)
    assert.equal(frames[lift - 1].phase, 'bed')
    assert.equal(frames[lift].phase, 'air')
    assert.deepEqual(frames[lift].pose, poses.takeoff)
    assert.deepEqual(frames.at(-1), read('tuck-pike', direction).frames[0])
    const wrapped = read('takeoff-twist', direction).frames.at(-1)
    assert.deepEqual(wrapped, read('twist-tuck', direction).frames[0])
    assert.equal(wrapped.pose.twistPull, 1)
  }
})

test('switching direction and scrubbing are independent of the preceding rig pose', () => {
  const rig = castRig()
  const bed = createTrampoline()
  const actor = figure(rig, bed)
  const take = read('takeoff-tuck', 'forward')
  const before = structuredClone(take)
  function place(frame) {
    const {position} = actor.place(frame)
    assert.equal(position.x, frame.x)
    assert.equal(actor.pivot.rotation.y, -frame.yaw)
    assert.equal(actor.pivot.rotation.z, frame.visualAngle)
    return {position: position.toArray(), wrist: rig.joints.wrist.matrixWorld.toArray(),
      sole: rig.joints.ankle.matrixWorld.toArray(), sheet: bed.heightAt(position.x, 0)}
  }
  const low = place(take.frames[0])
  const lift = place(take.frames[take.lift])
  assert.ok(low.sheet < lift.sheet)
  place(read('twist-pike', 'backward').frames[12])
  assert.deepEqual(place(take.frames[take.lift]), lift)
  assert.deepEqual(place(take.frames[0]), low)
  assert.deepEqual(take, before)
  bed.dispose()
})

test('review settings follow a single transition and direction, even with different lengths', () => {
  const library = workspaces((id, direction) => id === 'straight-tuck'
    ? {lift: null, frames: Array(direction === 'forward' ? 10 : 50)}
    : read(id, direction), 'male')
  const camera = {azimuth: .5, polar: 1.1, zoom: 2}
  const forward = library.open(readPosition('#straight-tuck/forward/33/0.25'))
  assert.equal(forward.frame, 9)
  library.remember({...forward, loop: true, preset: 1}, camera)
  assert.equal(library.resume({direction: 'backward'}).id, 'takeoff-tuck')
  const backward = library.resume({direction: 'backward', id: 'straight-tuck'})
  assert.equal(backward.frame, 25)
  assert.equal(backward.rate, 1)
  assert.equal(backward.loop, false)
  assert.equal(backward.camera, undefined)
  library.remember({...backward, frame: 40})
  library.remember(library.resume({direction: 'backward', id: 'twist-pike'}))
  assert.equal(library.resume({direction: 'backward'}).id, 'twist-pike')
  assert.deepEqual(library.resume({direction: 'forward'}), {...forward, loop: true, preset: 1, camera})
  const link = readPosition('#straight-tuck/backward/0/0.1')
  assert.equal(library.resume(link).frame, 40)
  assert.equal(library.open(link).frame, 0)
})

test('all 32 transition links point to one direction and one recording', () => {
  for (const id of pairs) for (const direction of directions) {
    const link = readPosition('#' + id + '/' + direction + '/0/0.1')
    assert.deepEqual(link, {id, direction, frame: 0, rate: .1})
    assert.equal(workspaces(read).open(link).frame, 0)
  }
  const legacy = readPosition('#tuck-pike/both/11/0.25')
  assert.deepEqual(legacy, {id: 'tuck-pike', direction: 'forward', frame: 11, rate: .25, legacy: true})
  assert.throws(() => frameLink('https://local.test/', {...legacy, direction: 'both'}), RangeError)
})

test('frame links identify a tick, camera and review speed, without embedding editable poses', () => {
  const position = {id: 'tuck-pike', direction: 'backward', frame: 11, rate: .25, camera: {azimuth: .2, polar: 1.5, zoom: 1.1}}
  const url = new URL(frameLink('https://local.test/shapes.html#review=discard', {...position, athlete: 'female'}))
  assert.deepEqual(readPosition(url.hash), position)
  assert.equal(url.searchParams.get('athlete'), 'female')
  assert.equal(readPosition('#takeoff-twist/backward').direction, 'backward')
  assert.equal(readPosition('#straight-tuck/forward/0').frame, 0)
  for (const invalid of ['#review=old', '#tuck-tuck/forward', '#takeoff-tuck/front', '#twist-tuck/both/1.5']) {
    assert.equal(readPosition(invalid).invalid, true)
  }
})
