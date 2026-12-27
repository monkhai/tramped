import test from 'node:test'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync, readdirSync, readFileSync} from 'node:fs'
import {inflateSync} from 'node:zlib'
import sharp from 'sharp'
import {gameServer} from './serve.mjs'
import {gameAsset, games, homeFiles, hostedGame, siteFiles, previews} from './home/site.mjs'
import {athleteKey, readAthlete, athleteUrl} from './home/options.js'
import {arenas} from './arenas/catalog.js'
import {packMesh} from './home/pages.mjs'
import {readMesh} from './home/mesh.js'

test('the browser decodes the complete body and pelvis JSON including signed zero', () => {
  for (const file of ['body', 'pelvis']) {
    const source = readFileSync(new URL('../pose/assets/'+file+'.json', import.meta.url))
    const packed = packMesh(source)
    assert.ok(packed.length < source.length / 2)
    assert.deepStrictEqual(readMesh(packed), JSON.parse(source))
  }
  const fixture = '{"points":[-0,0.0000001],"name":"½ twist"}'
  assert.deepStrictEqual(readMesh(packMesh(fixture)), JSON.parse(fixture))
})

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the home screen uses only published resources and links to both games', () => {
  for (const file of homeFiles) assert.ok(existsSync(new URL('home/' + file, import.meta.url)), file)
  const html = read('home/index.html')
  for (const [, src] of html.matchAll(/(?:src|href)="\/([^"]+)"/g)) {
    assert.ok(siteFiles.includes(src) || siteFiles.includes(src + 'index.html'), src)
  }
  assert.match(html, /href="\/trampoline\.html" aria-label="Play Trampoline"/)
  assert.match(html, /href="\/dmt\/" aria-label="Play Double Mini"/)
  assert.doesNotMatch(html, /<canvas|<iframe|rel="prefetch"/)
})

test('Settings shares two room views and both gymnasts per sport and event with iOS', () => {
  assert.equal(new Set(previews).size, arenas.length * 8)
  for (const name of previews) {
    assert.ok(existsSync(new URL('../mobile/modules/arena/ios/ArenaPreviews/' + name, import.meta.url)), name)
    assert.ok(siteFiles.includes('arenas/' + name))
  }
})

test('gymnast links keep the venue and can override storage without writing to it', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  const url = 'https://example.org/dmt/?arena=tokyo-2019#play'
  Object.defineProperty(globalThis, 'localStorage', {configurable:true, get() { throw Error('blocked') }})
  assert.equal(readAthlete(''), 'male')
  assert.equal(readAthlete('?athlete=invalid'), 'male')
  assert.equal(athleteUrl(url, 'male').href, url)
  const link = athleteUrl(url, 'female')
  assert.equal(link.searchParams.get('arena'), 'tokyo-2019')
  assert.equal(link.hash, '#play')
  assert.equal(readAthlete(link.search), 'female')
  Object.defineProperty(globalThis, 'localStorage', {configurable:true, value: {
    getItem(key) { return key === athleteKey ? 'female' : null }
  }})
  assert.equal(readAthlete(''), 'female')
  assert.equal(readAthlete(athleteUrl(link, 'male').search), 'male')
  assert.equal(readAthlete(''), 'female')
})

test('the hosted header replaces only the brand in each standalone game', () => {
  for (const [path, template] of Object.entries({
    'trampoline.html':'template.html',
    'dmt/index.html':'dmt/template.html',
    'dmt/touch.html':'dmt/template.html'
  })) {
    assert.ok(path in games)
    const standalone = read(template)
    const hosted = hostedGame(standalone, path)
    assert.match(standalone, /<div class="brand"/)
    assert.doesNotMatch(hosted, /<div class="brand"/)
    assert.equal(hosted.match(/aria-label="Back to games"/g)?.length, 1)
    assert.match(hosted, /href="\/" aria-label="Back to games"/)
    assert.equal(hosted.slice(hosted.indexOf('</header>')), standalone.slice(standalone.indexOf('</header>')))
  }
  assert.throws(() => hostedGame('<header></header>', 'broken'), /Missing game header/)
})

test('the site server exposes only the release pages and their assets', async t => {
  const server = gameServer({site:true}).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const request = (path, method = 'HEAD') => fetch('http://127.0.0.1:' + server.address().port + path, {method})
  for (const path of ['/home/build.mjs', '/web/dmt/game.js', '/assets/', '/package.json', '/tumbling', '/tumbling/', '/tumbling/index.html', '/mobile/App.js',
    '/game/', '/game/trampoline.js', '/game/missing-AAAAAAAA.bin', '/game/nested/a-ABCD1234.js']) {
    assert.equal((await request(path)).status, 404, path)
  }
  assert.equal((await request('/', 'POST')).status, 405)
  if (!existsSync(new URL('../dist/index.html', import.meta.url))) return
  assert.equal(existsSync(new URL('../dist/tumbling/index.html', import.meta.url)), false)
  for (const path of ['/', '/dmt', '/dmt/', '/?demo=seat', ...siteFiles.map(file => '/' + file)]) {
    assert.equal((await request(path)).status, 200, path)
  }
  assert.equal((await request('/assets/entry.webp')).headers.get('content-type'), 'image/webp')
  assert.equal((await request('/assets/orbit.svg')).headers.get('content-type'), 'image/svg+xml')
  assert.equal((await request('/arenas/gym-trampoline-landscape.webp')).headers.get('content-type'), 'image/webp')
  assert.equal((await request('/arenas/gym-trampoline-female.webp')).headers.get('content-type'), 'image/webp')
  assert.equal((await request('/game/assets.js')).status,404)
  assert.equal((await request('/trampoline.html')).headers.get('cache-control'), 'no-store')
  const key = '?v=0123456789abcdef'
  assert.equal((await request('/trampoline.html'+key)).headers.get('cache-control'), 'no-store')
  for (const path of ['/home.css','/return.css','/assets/tramped.svg','/arenas/gym-dmt-landscape.webp']) {
    assert.equal((await request(path)).headers.get('cache-control'), 'no-store')
    assert.match((await request(path+key)).headers.get('cache-control'), /immutable/)
    assert.equal((await request(path+'?v=invalid')).headers.get('cache-control'), 'no-store')
  }
  const types = {css:'text/css', js:'text/javascript', png:'image/png', webp:'image/webp', bin:'application/octet-stream'}
  for (const name of readdirSync(new URL('../dist/game/', import.meta.url))) {
    assert.match(name, gameAsset)
    const response = await request('/game/' + name)
    assert.equal(response.status, 200, name)
    assert.equal(response.headers.get('content-type'), types[name.split('.').at(-1)])
    assert.match(response.headers.get('cache-control'), /immutable/)
  }
})

test('only versioned media and styles are reused when entering a game from Home', t => {
  const dir = new URL('../dist/',import.meta.url)
  if (!existsSync(new URL('index.html',dir))) return t.skip('Run npm run build:site first')
  const bytes = path => readFileSync(new URL(path,dir))
  const key = files => {
    const hash = createHash('sha256')
    for (const [name,path] of files) hash.update(name).update(bytes(path))
    return '?v='+hash.digest('hex').slice(0,16)
  }
  const art = key(homeFiles.filter(f => f.startsWith('assets/')).map(f => [f,f]))
  const rooms = key(previews.map(f => [f,'arenas/'+f]))
  for (const path of ['index.html',...Object.keys(games)]) {
    const home = path==='index.html'
    const html = bytes(path).toString()
    const sheet = home?'home.css':'return.css'
    const css = '?v='+createHash('sha256').update(bytes(sheet)).digest('hex').slice(0,16)
    assert.ok(html.includes('/'+sheet+css), path+' stylesheet')
    assert.ok(html.includes('/assets/tramped.svg'+art), path+' wordmark')
    const logic = home ? bytes(html.match(/<script src="\/(game\/home-[A-Z0-9]{8}\.js)"/)[1]).toString() : html
    assert.ok(logic.includes(rooms), path+' previews')
    if (home) assert.ok(logic.includes(art), 'Home posters')
  }
})

test('hosted pages share the renderer and serve the original artwork losslessly', async t => {
  const directory = new URL('../dist/game/', import.meta.url)
  if (!existsSync(directory)) return t.skip('Run npm run build:site first')
  const files = readdirSync(directory)
  const worker = files.find(name => name.startsWith('court-'))
  assert.ok(worker && readFileSync(new URL(worker, directory)).length < 10_000, 'small court worker')
  const modules = []
  for (const route of [...Object.keys(games), 'turntable.html']) {
    const html = read('../dist/' + route)
    assert.ok(Buffer.byteLength(html) < 15_000, route)
    const css = html.match(/<link rel="stylesheet" href="\/game\/([^"]+\.css)"/)?.[1]
    assert.ok(css && files.includes(css), route+' cached styles')
    assert.doesNotMatch(html, /data:image\/|\/\* (?:GAME|BUNDLE) \*\//)
    const src = html.match(/<script type="module" src="\/game\/([^"]+)"/)?.[1]
    const preload = [...html.matchAll(/rel="modulepreload" href="\/game\/([^"]+)"/g)].map(m => m[1])
    assert.ok(preload.includes(src) && preload.every(file => files.includes(file)), route)
    modules.push(preload)
  }
  assert.ok(modules[0].some(file => modules.every(list => list.includes(file))), 'shared renderer')
  assert.deepEqual(modules[1], modules[2], 'both input modes share Double Mini')
  const paint = new URL('../design/reference-turns/', import.meta.url)
  const pictures = readdirSync(paint).filter(file => file.endsWith('.png'))
  const maps = ['weave.png','shading.bin','female-shading.bin','fiber.png','female-fiber.png']
  for (const source of [...maps, ...pictures]) {
    const expected = source.replace(/\.png$/, '.webp')
    const matches = files.filter(file => file.replace(/-[A-Z0-9]{8}\./, '.') === expected)
    assert.equal(matches.length, 1, source)
    const packed = readFileSync(new URL(matches[0], directory))
    const original = readFileSync(new URL(source, maps.includes(source) ? new URL('visuals/', import.meta.url) : paint))
    assert.ok(packed.length < original.length, source)
    if (source.endsWith('.bin')) {
      const data = inflateSync(packed)
      assert.ok(original.equals(data), source + ' changed a lighting sample')
    } else {
      const rgba = bytes => sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true})
      const [before, after] = await Promise.all([rgba(original), rgba(packed)])
      assert.equal(after.info.width, before.info.width, source)
      assert.equal(after.info.height, before.info.height, source)
      assert.ok(after.data.equals(before.data), source + ' changed pixels')
    }
  }
})
