import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { initial } from '../pose/poses.js'
import { ids, makeClip } from './motion.js'
import { createTransitionServer } from './server.mjs'

async function openStudio(t) {
  const root = await mkdtemp(join(tmpdir(), 'tramped-transitions-'))
  const server = createTransitionServer(root).listen(0, '127.0.0.1')
  t.after(async () => {
    server.close()
    await rm(root, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = path => fetch(origin + path)
  const load = async () => (await get('/api/transitions')).json()
  const save = (id, clip, headers = {}) => fetch(origin + '/api/transitions/' + id, {
    method: 'PUT',
    headers: { origin, 'content-type': 'application/json; charset=utf-8', ...headers },
    body: typeof clip === 'string' ? clip : JSON.stringify(clip)
  })
  return { root, get, load, save }
}

function example(id) {
  return makeClip(id)
}

test('Transition Studio reads the saved poses and writes each direction independently', async t => {
  const { root, get, load, save } = await openStudio(t)
  await writeFile(join(root, 'transition-studio.html'), '<title>Transitions</title>')
  const page = await get('/')
  assert.equal(page.headers.get('cache-control'), 'no-store')
  assert.equal(await page.text(), '<title>Transitions</title>')
  assert.equal((await get('/pose-studio.html')).status, 404)
  assert.deepEqual(await load(), { poses: {}, clips: {} })

  const poses = join(root, 'design', 'poses')
  const clips = join(root, 'design', 'transitions')
  await mkdir(poses, { recursive: true })
  for (const [id, pose] of Object.entries(initial)) {
    await writeFile(join(poses, id + '.json'), JSON.stringify(pose))
  }
  const expected = {}
  for (const id of ids) {
    expected[id] = example(id)
    assert.equal((await save(id, expected[id])).status, 200)
  }
  const revised = expected['straight-tuck']
  revised.keys[13] = { ...initial.tuck, hip: 117.5 }
  assert.equal((await save(revised.id, revised)).status, 200)
  assert.deepEqual(await load(), { poses: initial, clips: expected })
  assert.deepEqual((await readdir(clips)).sort(), ids.map(id => id + '.json').sort())
  assert.equal(await readFile(join(poses, 'tuck.json'), 'utf8'), JSON.stringify(initial.tuck))

  // Damage to one file must not hide a good clip or a valid reference pose.
  await writeFile(join(poses, 'straight.json'), '{}')
  await writeFile(join(clips, 'pike-tuck.json'), '{')
  await writeFile(join(clips, 'pike-straight.json'), JSON.stringify(revised))
  delete expected['pike-tuck']
  delete expected['pike-straight']
  assert.deepEqual(await load(), { poses: { tuck: initial.tuck, pike: initial.pike }, clips: expected })
})

test('unsupported requests and malformed edits leave the last saved transition intact', async t => {
  const { save, get, load } = await openStudio(t)
  const id = 'tuck-pike'
  const clip = example(id)
  assert.equal((await save(id, clip)).status, 200)
  assert.equal((await get('/api/transitions/' + id)).status, 405)
  assert.equal((await save('tuck', clip)).status, 404)
  assert.equal((await save('../poses/tuck', clip)).status, 404)
  assert.equal((await save(id, clip, { origin: 'http://127.0.0.1:5274' })).status, 403)
  assert.equal((await save(id, clip, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await save(id, ' '.repeat(400 * 1024))).status, 413)
  for (const bad of ['{', null, [], {}, example('pike-tuck'), { ...clip, frames: 181 },
    { ...clip, keys: { 0: initial.straight } },
    { ...clip, keys: { ...clip.keys, 7: { ...initial.tuck, knee: -1 } } }]) {
    assert.equal((await save(id, bad)).status, 400)
  }
  assert.deepEqual(await load(), { poses: {}, clips: { [id]: clip } })
})

test('an angle for every joint at every frame can round-trip at the maximum duration', async t => {
  const { load, save } = await openStudio(t)
  const id = 'straight-tuck'
  const keys = { 0: initial.straight, 180: initial.tuck }
  for (let frame = 1; frame < 180; frame++) {
    keys[frame] = Object.fromEntries(Object.keys(initial.tuck).map(k =>
      [k, initial.straight[k] + (initial.tuck[k] - initial.straight[k]) * frame / 180]))
  }
  const clip = { id, frames: 180, keys }
  assert.equal((await save(id, clip)).status, 200)
  assert.deepEqual((await load()).clips[id], clip)
})
