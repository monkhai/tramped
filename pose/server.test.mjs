import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { initial, limits } from './poses.js'
import { createStudioServer } from './server.mjs'

async function openStudio(t) {
  const root = await mkdtemp(join(tmpdir(), 'tramped-studio-'))
  const server = createStudioServer(root).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = path => fetch(origin + path)
  const save = (id, data, headers = {}) => fetch(origin + '/api/poses/' + id, {
    method: 'PUT',
    headers: { origin, 'content-type': 'application/json', ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data)
  })
  const render = (body, headers = {}) => fetch(origin + '/api/turnaround', {
    method: 'PUT',
    headers: { origin, 'content-type': 'image/png', ...headers },
    body
  })
  return { root, get, save, render }
}

test('serves only the studio and round-trips separate poses on disk', async t => {
  const { root, get, save } = await openStudio(t)
  await writeFile(join(root, 'pose-studio.html'), '<title>Studio</title>')
  assert.equal(await (await get('/')).text(), '<title>Studio</title>')
  assert.equal((await get('/README.md')).status, 404)
  assert.deepEqual(await (await get('/api/poses')).json(), {})
  for (const [name, pose] of Object.entries(initial)) {
    assert.equal((await save(name, pose)).status, 200)
  }
  assert.deepEqual(await (await get('/api/poses')).json(), initial)
  const custom = { ...initial.tuck, knee: 129.25 }
  assert.equal((await save('tuck', custom)).status, 200)
  const folder = join(root, 'design', 'poses')
  assert.deepEqual(JSON.parse(await readFile(join(folder, 'tuck.json'), 'utf8')), custom)
  await writeFile(join(folder, 'pike.json'), '{')
  assert.deepEqual(await (await get('/api/poses')).json(), { tuck: custom, straight: initial.straight })
})

test('rejects cross-origin, unknown, invalid and oversized writes', async t => {
  const { get, save } = await openStudio(t)
  const pose = initial.tuck
  assert.equal((await save('other', pose)).status, 404)
  assert.equal((await save('tuck', pose, { origin: 'https://example.com' })).status, 403)
  assert.equal((await save('tuck', pose, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await save('tuck', ' '.repeat(9000))).status, 413)
  for (const data of ['{', null, [], {}, { ...pose, extra: 1 }, { ...pose, knee: '40' },
    { ...pose, knee: limits.knee[1] + 1 }, { ...pose, knee: undefined }]) {
    assert.equal((await save('tuck', data)).status, 400)
  }
  assert.deepEqual(await (await get('/api/poses')).json(), {})
})

// An opaque, single-color RGB PNG with real checksums and scanlines.
function sheet(width = 1774, height = 887, gray = 0) {
  function chunk(type, data) {
    const bytes = Buffer.alloc(data.length + 12)
    bytes.writeUInt32BE(data.length)
    bytes.write(type, 4)
    data.copy(bytes, 8)
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4)
    return bytes
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  const stride = 1 + width * 3
  const pixels = Buffer.alloc(stride * height, gray)
  for (let row = 0; row < height; row++) pixels[row * stride] = 0
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))
  ])
}

test('saves only complete, same-origin turnaround PNGs and preserves the previous render on failure', async t => {
  const { root, render, get } = await openStudio(t)
  const file = join(root, 'design', 'renders', 'athlete.png')
  const original = sheet()
  assert.equal((await render(original)).status, 200)
  assert.deepEqual(await readFile(file), original)
  assert.equal((await get('/api/turnaround')).status, 405)
  assert.equal((await render(original, { origin: 'https://example.com' })).status, 403)
  assert.equal((await render(original, { 'content-type': 'application/json' })).status, 415)
  assert.equal((await render(Buffer.alloc(7 * 1024 * 1024 + 1))).status, 413)
  const badCrc = Buffer.from(original)
  badCrc[44] ^= 1
  const wrongSignature = Buffer.from(original)
  wrongSignature[0] = 0
  for (const invalid of [sheet(1773), sheet(1774, 888), wrongSignature, badCrc, original.subarray(0, 32),
    original.subarray(0, -12), Buffer.concat([original.subarray(0, 33), original.subarray(-12)]),
    Buffer.concat([original, Buffer.from('trailing data')])]) {
    assert.equal((await render(invalid)).status, 400)
  }
  assert.deepEqual(await readFile(file), original)
  const replacement = sheet(1774, 887, 128)
  assert.equal((await render(replacement)).status, 200)
  assert.deepEqual(await readFile(file), replacement)
  assert.deepEqual(await (await get('/api/poses')).json(), {})
})
