import test from 'node:test'
import assert from 'node:assert/strict'
import {limits, valid} from '../../pose/poses.js'
import {keyFrames, retimeFrame, unpack} from '../../transition/clips.js'
import {makeClip, sample} from '../../transition/motion.js'
import {poses} from '../../web/flight.js'
import {feetBend} from '../../web/spring-flight.js'
import {stillPose} from '../../web/visuals/stills.js'
import {changeLength, curves, directions, entryFrame, exportDraft, minFrames, motion, moveKey,
  pairs, pin, progress, reference, removeKey, reverse, rollAt, shapes, slot, sources, startingDraft, unpin} from './motion.js'
import {changed, edit, isDraft, loadLibrary, parseFile, readLink, saveItem, shareLink, stepHistory} from './drafts.js'

test('all 16 transitions have distinct forward and backward motion and exact game end poses', () => {
  assert.deepEqual(shapes, ['straight', 'pike', 'tuck', 'twist'])
  assert.deepEqual(sources, ['takeoff', ...shapes])
  assert.deepEqual(directions, ['forward', 'backward'])
  assert.equal(new Set(pairs).size, 16)
  const slots = new Set()
  for (const from of sources) for (const to of shapes) {
    const id = from + '-' + to
    if (from === to) {
      assert.throws(() => startingDraft(id))
      continue
    }
    assert.equal(reverse(id), from === 'takeoff' ? null : to + '-' + from)
    assert.throws(() => startingDraft(to + '-takeoff'))
    assert.ok(pairs.includes(id))
    const [front, back] = directions.map(dir => startingDraft(id, dir))
    assert.notDeepEqual(front.windows, back.windows)
    const forward = motion(front), backward = motion(back)
    const middle = Math.round(((front.launch?.push ?? 0) + front.frames) / 2)
    assert.notDeepEqual(forward(middle).pose, backward(middle).pose, id + ' even with flip off')
    for (const draft of [front, back]) {
      assert.ok(isDraft(draft))
      slots.add(slot(draft))
      const at = motion(draft)
      assert.deepEqual(at(0).pose, draft.launch ? feetBend : stillPose(from), id)
      assert.deepEqual(at(draft.frames).pose, stillPose(to), id)
      for (let f = 0; f <= draft.frames; f += .25) {
        const {pose, yaw} = at(f)
        assert.ok(valid(pose), id + ' at ' + f)
        assert.ok(Number.isFinite(yaw))
        if (!id.includes('tuck') && f >= (draft.launch?.push ?? 0)) assert.equal(pose.knee, 0)
      }
    }
  }
  assert.equal(slots.size, 32)
})

test('all nine non-twist clips export to the existing editor with frame zero at the start of flight', () => {
  for (const id of pairs.filter(s => !s.includes('twist'))) {
    const original = makeClip(id, poses)
    assert.deepEqual(reference(id), original)
    const draft = startingDraft(id)
    draft.curve = curves.Linear
    for (const track in draft.windows) draft.windows[track] = [0, 100]
    const data = exportDraft(draft)
    assert.deepEqual(unpack(data), data.clips)
    if (draft.launch) {
      assert.equal(data.drive.length, draft.launch.push)
      assert.deepEqual(data.drive[0], feetBend)
    }
    assert.equal(data.clips[id].frames, original.frames)
    for (let frame = 0; frame <= original.frames; frame++) {
      const expected = sample(original, frame)
      for (const [name, v] of Object.entries(data.clips[id].keys[frame])) {
        assert.ok(Math.abs(v - expected[name]) < 1e-9)
      }
    }
  }
})

test('tramp takeoffs drive from the compressed bed, reach overhead and hold once before moving', () => {
  for (const to of shapes) {
    const id = 'takeoff-' + to
    const [forward, backward] = directions.map(dir => startingDraft(id, dir))
    const front = motion(forward), back = motion(backward)
    assert.ok(front(4).pose.shoulder > back(4).pose.shoulder)
    assert.ok(front(4).pose.knee > back(4).pose.knee)
    for (const draft of [forward, backward]) {
      const {push, hold} = draft.launch
      assert.equal(push, 8)
      assert.equal(entryFrame(draft), push)
      assert.equal(hold, 6)
      const at = motion(draft)
      for (let f = 0; f <= push; f += .5) {
        assert.equal(rollAt(draft, f, true), 0)
        assert.equal(at(f).yaw, 0)
        assert.ok(at(f).pose.knee >= at(f + .5).pose.knee)
        assert.ok(at(f).pose.shoulder <= at(f + .5).pose.shoulder)
      }
      for (let f = push; f <= push + hold; f += .5) assert.deepEqual(at(f).pose, poses.takeoff)
      assert.notDeepEqual(at(push + hold + 5).pose, poses.takeoff)
      const file = exportDraft(draft)
      assert.deepEqual(parseFile(JSON.stringify(file)), draft)
      assert.equal(file.yaw.length, draft.frames - push + 1)
      assert.equal(file.yaw.at(-1), to === 'twist' ? 180 : 0)
    }
  }
})

test('lift, drive and hold can be edited independently and survive pins and duration changes', () => {
  const d = startingDraft('takeoff-tuck')
  const tuned = {...d, launch: {...d.launch, arms: [50, 100], legs: [0, 50], push: 12, hold: 3}}
  const at = motion(tuned)
  assert.equal(at(6).pose.shoulder, feetBend.shoulder)
  assert.equal(at(6).pose.knee, 0)
  assert.deepEqual(at(12).pose, poses.takeoff)
  assert.deepEqual(at(15).pose, poses.takeoff)
  const lowered = motion(pin(tuned, 12, {shoulder: 155}))
  for (let f = 12; f <= 15; f += .5) assert.equal(lowered(f).pose.shoulder, 155)
  assert.deepEqual(lowered(tuned.frames).pose, poses.tuck)
  const keyed = pin(pin(tuned, 7, {elbow: 91}), 23, {knee: 101})
  assert.deepEqual(motion(keyed)(12).pose, poses.takeoff)
  assert.deepEqual(motion(keyed)(15).pose, poses.takeoff)
  assert.equal(motion(keyed)(23).pose.knee, 101)
  assert.equal(minFrames(keyed), 4)
  assert.equal(changeLength(keyed, 3), keyed)
  for (const n of [4, 5, 9, 22, 70, 180]) {
    const retimed = changeLength(keyed, n)
    assert.ok(isDraft(retimed))
    assert.equal(retimed.frames, n)
    assert.equal(keyFrames(retimed).length, 4)
    assert.ok(unpack(exportDraft(retimed)))
  }
  for (const change of [{push: 0}, {hold: -1}, {hold: 30}, {push: 7.5}, {arms: [0, 0]}, {legs: [0, 110]}]) {
    assert.equal(isDraft({...d, launch: {...d.launch, ...change}}), false)
  }
  assert.equal(isDraft({...d, launch: undefined}), false)
  assert.equal(isDraft({...startingDraft('straight-tuck'), launch: d.launch}), false)
})

test('fronts and backs rotate in opposite directions and gain speed as the gymnast folds', () => {
  for (const id of pairs) for (const direction of directions) {
    const draft = startingDraft(id, direction)
    const sign = direction === 'forward' ? -1 : 1
    const lift = draft.launch?.push ?? 0
    let previous = 0
    for (let f = lift + .5; f <= draft.frames; f += .5) {
      const angle = sign * rollAt(draft, f, true)
      assert.ok(angle > previous && angle <= Math.PI)
      assert.equal(rollAt(draft, f, false), 0)
      previous = angle
    }
    assert.equal(previous, Math.PI)
    if (id === 'takeoff-tuck') assert.ok(Math.abs(rollAt(draft, lift + 15, true)) < Math.PI / 2)
  }
})

test('direction links carry both independent drafts and reject unrelated or invalid partners', () => {
  const draft = startingDraft('takeoff-pike', 'backward')
  const partner = changeLength(startingDraft(draft.id, 'forward'), 50)
  const view = {frame: 47, flip: true, speed: .25, compare: 'directions', partner}
  const link = change => new URL(shareLink('https://example.test/shapes.html', draft, {...view, ...change})).hash
  assert.deepEqual(readLink(link({})), {draft, ...view, camera: undefined})
  for (const change of [{partner: draft}, {partner: null}, {partner: startingDraft('takeoff-twist')},
    {frame: 51}, {compare: 'other'}]) assert.throws(() => readLink(link(change)))
})

test('twist entries open before the wrap and exits release before full closure', () => {
  for (const other of ['straight', 'tuck', 'pike']) {
    for (const exit of [true, false]) {
      const id = exit ? 'twist-' + other : other + '-twist'
      const draft = {...startingDraft(id), turn: 360}
      const {yaw} = exportDraft(draft)
      assert.equal(yaw[0], exit ? -360 : 0)
      assert.equal(yaw.at(-1), exit ? 0 : 360)
      assert.ok(yaw.every((v, i) => i === 0 || v >= yaw[i - 1]))
      const source = reference(id)
      const first = exit ? 0 : source.frames
      const dir = exit ? 1 : -1
      assert.ok(source.keys[first].elbow > 140)
      assert.equal(source.keys[first + 6 * dir].hip, 0)
      assert.equal(Math.sign(source.keys[first + 6 * dir].neckTwist), dir * -1)
      assert.ok(source.keys[first + 6 * dir].elbow < 120)
      assert.equal(motion({...draft, turn: 0})(draft.frames / 2).yaw + 0, 0)
    }
  }
})

test('custom Bézier easing, narrow movement windows and held joints stay bounded', () => {
  for (const curve of [...Object.values(curves), [0, 1, 0, 1], [1, 1, 0, 0]]) {
    let previous = progress(0, curve)
    for (let i = 1; i <= 100; i++) {
      const y = progress(i / 100, curve)
      assert.ok(y >= previous && y <= 1)
      previous = y
    }
    assert.equal(previous, 1)
  }
  const draft = startingDraft('straight-tuck')
  const base = motion(draft)
  const at = motion({...draft, windows: {...draft.windows, Knees: [61, 62]}})
  assert.equal(at(.6 * draft.frames).pose.knee, poses.straight.knee)
  assert.equal(at(.63 * draft.frames).pose.knee, poses.tuck.knee)
  for (let f = 0; f <= draft.frames; f++) assert.equal(at(f).pose.hip, base(f).pose.hip)
})

test('pinning a joint survives timing changes without bending unrelated tracks', () => {
  const d = startingDraft('straight-pike')
  const a = pin(d, 9, {hip: 127})
  const b = pin(a, 13, {elbow: 120})
  const hips = motion(a), edited = motion(b)
  for (let i = 0; i <= b.frames; i++) assert.equal(edited(i).pose.hip, hips(i).pose.hip)
  const at = motion({...b, curve: curves['Ease in']})
  assert.equal(at(9).pose.hip, 127)
  assert.equal(at(13).pose.elbow, 120)
  for (let i = 0; i <= b.frames; i += .1) assert.ok(valid(at(i).pose))
  assert.deepEqual(removeKey(removeKey(b, 13), 9), d)
  assert.deepEqual(removeKey(pin(d, 0, {elbow: 4}), 0), d)
  assert.deepEqual(unpin(pin(b, 9, {knee: 121}), 9, 'knee'), b)
  assert.deepEqual(unpin(a, 9, 'hip'), d)
  assert.deepEqual(unpin(pin(d, 0, {knee: 80}), 0, 'knee'), d)
})

test('adding a pose key, dragging its diamond and retiming keep the captured pose', () => {
  const draft = startingDraft('twist-tuck')
  const original = motion(draft)(10).pose
  const pinned = pin(draft, 10)
  assert.deepEqual(pinned.keys[10], original)
  const moved = moveKey(pinned, 10, 19)
  assert.deepEqual(motion(moved)(19).pose, original)
  assert.deepEqual(keyFrames(moved), [0, 19, draft.frames])
  assert.equal(moveKey(moved, 19, 0), moved)
  assert.equal(moveKey(moved, 0, 1), moved)
  const short = changeLength(moved, 3)
  assert.deepEqual(motion(short)(retimeFrame(moved, short, 19)).pose, original)
  assert.ok(isDraft(short))
})

test('links, JSON and storage round-trip isolated drafts and ignore corrupted data', t => {
  const storage = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k)
  }})
  const {library} = loadLibrary()
  assert.equal(Object.keys(library).length, 32)
  const id = 'pike-twist'
  const a = startingDraft(id, 'backward')
  const draft = pin(a, 7, {elbow: 76, spread: 20})
  saveItem(edit(library[slot(a)], draft))
  const {library: restored} = loadLibrary()
  for (const [k, item] of Object.entries(restored)) {
    assert.equal(changed(item), k === slot(a))
    if (k === slot(a)) assert.deepEqual(item.draft, draft)
  }
  const view = {frame: 7, flip: true, compare: true, speed: .25, camera: {azimuth: -.2, polar: .3, zoom: 2}}
  const url = new URL(shareLink('https://example.test/shapes.html?athlete=female#other', draft, view))
  assert.equal(url.search, '?athlete=female')
  assert.deepEqual(readLink(url.hash), {draft, ...view})
  assert.deepEqual(parseFile(JSON.stringify(exportDraft(draft))), draft)
  assert.throws(() => readLink('#review=invalid'))
  for (const change of [{frame: 999}, {camera: null}, {camera: {...view.camera, zoom: 15}},
    {speed: 0}, {compare: 5}, {flip: 'true'}]) {
    assert.throws(() => readLink(new URL(shareLink(url, draft, {...view, ...change})).hash))
  }
  assert.throws(() => parseFile('{"version":1,"fps":60,"draft":{}}'))
  storage.set([...storage.keys()][0], '{')
  assert.deepEqual(loadLibrary().library[slot(a)].draft, a)
})

test('untrusted imports cannot add transitions, joints or impossible timings', () => {
  const d = startingDraft('straight-tuck')
  for (const change of [{id: 'straight-straight'}, {direction: 'up'}, {frames: 181},
    {curve: [0, Infinity, 1, 1]}, {extra: true}, {windows: {}}, {windows: {...d.windows, Arms: [70, 40]}},
    {turn: 180}, {keys: {}}, {keys: {...d.keys, '01': {}}}, {keys: {...d.keys, 4: {knee: limits.knee[1] + 1}}},
    {keys: {...d.keys, 2: {constructor: 2}}}, {keys: {...d.keys, 2: []}}]) {
    assert.equal(isDraft({...d, ...change}), false, JSON.stringify(change))
  }
})

test('a drag is a single undo step, separate from a reset and the opposite direction', () => {
  const initial = startingDraft()
  const start = {draft: initial, original: initial, past: [], future: []}
  const drag = {frame: 6}
  const a = edit(start, pin(initial, 6, {elbow: 30}), drag)
  const b = edit(a, pin(initial, 6, {elbow: 70}), drag)
  assert.equal(b.past.length, 1)
  assert.equal(stepHistory(b).draft, initial)
  assert.equal(stepHistory(b).frame, 6)
  assert.equal(stepHistory(stepHistory(b, false, 11), true).frame, 11)
  assert.deepEqual(stepHistory(stepHistory(b), true).draft, b.draft)
  const reset = edit(b, initial)
  assert.ok(!changed(reset))
  assert.deepEqual(stepHistory(reset).draft, b.draft)
  assert.throws(() => edit(reset, startingDraft('straight-pike', 'backward')))
})
