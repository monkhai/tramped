import test from 'node:test'
import assert from 'node:assert/strict'
import {limits, valid} from '../../pose/poses.js'
import {keyFrames, retimeFrame, unpack} from '../../transition/clips.js'
import {makeClip, sample} from '../../transition/motion.js'
import {poses} from '../../web/flight.js'
import {stillPose} from '../../web/visuals/stills.js'
import {changeLength, curves, directions, exportDraft, motion, moveKey, pairs, pin, progress,
  reference, removeKey, reverse, shapes, slot, startingDraft, unpin} from './motion.js'
import {changed, edit, isDraft, loadLibrary, parseFile, readLink, saveItem, shareLink, stepHistory} from './drafts.js'

test('the 12 ordered pairs have independent front and back drafts and exact game end poses', () => {
  assert.deepEqual(shapes, ['straight', 'pike', 'tuck', 'twist'])
  assert.deepEqual(directions, ['forward', 'backward'])
  assert.equal(new Set(pairs).size, 12)
  const slots = new Set()
  for (const from of shapes) for (const to of shapes) {
    const id = from + '-' + to
    if (from === to) {
      assert.throws(() => startingDraft(id))
      continue
    }
    assert.equal(reverse(id), to + '-' + from)
    assert.ok(pairs.includes(id))
    const [front, back] = directions.map(dir => startingDraft(id, dir))
    assert.notDeepEqual(front.windows, back.windows)
    for (const draft of [front, back]) {
      assert.ok(isDraft(draft))
      slots.add(slot(draft))
      const at = motion(draft)
      assert.deepEqual(at(0).pose, stillPose(from), id)
      assert.deepEqual(at(draft.frames).pose, stillPose(to), id)
      for (let f = 0; f <= draft.frames; f += .25) {
        const {pose, yaw} = at(f)
        assert.ok(valid(pose), id + ' at ' + f)
        assert.ok(Number.isFinite(yaw))
        if (!id.includes('tuck')) assert.equal(pose.knee, 0)
      }
    }
  }
  assert.equal(slots.size, 24)
})

test('ordinary clips use the authored motion and export to the existing editor', () => {
  for (const id of pairs.filter(s => !s.includes('twist'))) {
    const original = makeClip(id, poses)
    assert.deepEqual(reference(id), original)
    const draft = startingDraft(id)
    draft.curve = curves.Linear
    for (const track in draft.windows) draft.windows[track] = [0, 100]
    const data = exportDraft(draft)
    assert.deepEqual(unpack(data), data.clips)
    for (let frame = 0; frame <= draft.frames; frame++) {
      const expected = sample(original, frame)
      for (const [name, v] of Object.entries(data.clips[id].keys[frame])) {
        assert.ok(Math.abs(v - expected[name]) < 1e-9)
      }
    }
  }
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
  assert.equal(Object.keys(library).length, 24)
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
