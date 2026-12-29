import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync, readFileSync} from 'node:fs'
import {WebSocket} from 'ws'
import {gameServer} from './serve.mjs'
import {games, homeFiles, hostedGame, siteFiles, previews} from './home/site.mjs'
import {athleteKey, readAthlete, athleteUrl} from './home/options.js'
import {arenas} from './arenas/catalog.js'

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

test('Settings includes both desktop views and both gymnasts per sport and event', () => {
  assert.equal(new Set(previews).size, arenas.length * 8)
  for (const name of previews) {
    assert.ok(existsSync(new URL('home/arenas/' + name, import.meta.url)), name)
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

for (const [path, template] of Object.entries({
  'trampoline.html':'template.html',
  'dmt/index.html':'dmt/template.html'
})) {
  test('the hosted header replaces only the brand on ' + path, () => {
    assert.ok(path in games)
    const standalone = read(template)
    const hosted = hostedGame(standalone, path)
    assert.match(standalone, /<div class="brand"/)
    assert.doesNotMatch(hosted, /<div class="brand"/)
    assert.equal(hosted.match(/aria-label="Back to games"/g)?.length, 1)
    assert.match(hosted, /href="\/" aria-label="Back to games"/)
    assert.equal(hosted.slice(hosted.indexOf('</header>')), standalone.slice(standalone.indexOf('</header>')))
  })
}

test('the host detects a missing game header', () => {
  assert.throws(() => hostedGame('<header></header>', 'broken'), /Missing game header/)
})

test('the site server exposes only the release pages and their assets', async t => {
  const server = gameServer({site:true}).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const request = (path, method = 'HEAD') => fetch('http://127.0.0.1:' + server.address().port + path, {method})
  for (const path of ['/home/build.mjs', '/web/dmt/game.js', '/assets/', '/package.json', '/tumbling', '/tumbling/', '/tumbling/index.html', '/mobile/App.js']) {
    assert.equal((await request(path)).status, 404, path)
  }
  const oldTouch = '/dmt/touch.html?arena=birmingham-2011&athlete=female&lab=twist'
  const redirected = await fetch('http://127.0.0.1:' + server.address().port + oldTouch, {redirect:'manual'})
  assert.equal(redirected.status, 308)
  assert.equal(redirected.headers.get('Location'), '/dmt/' + new URL(oldTouch, 'https://example.org').search)
  assert.equal((await request('/', 'POST')).status, 405)
  if (!existsSync(new URL('../dist/index.html', import.meta.url))) return
  assert.equal(existsSync(new URL('../dist/tumbling/index.html', import.meta.url)), false)
  assert.equal(existsSync(new URL('../dist/dmt/touch.html', import.meta.url)), false)
  for (const path of ['/', '/dmt', '/dmt/', '/?demo=seat', ...siteFiles.map(file => '/' + file)]) {
    assert.equal((await request(path)).status, 200, path)
  }
  assert.equal((await request('/assets/entry.webp')).headers.get('content-type'), 'image/webp')
  assert.equal((await request('/assets/orbit.svg')).headers.get('content-type'), 'image/svg+xml')
  assert.equal((await request('/arenas/gym-trampoline-landscape.webp')).headers.get('content-type'), 'image/webp')
  assert.equal((await request('/arenas/gym-trampoline-female.webp')).headers.get('content-type'), 'image/webp')
  assert.equal((await request('/game/assets.js')).status,404)
  const shared = new Set()
  for (const path of Object.keys(games)) {
    const page = await (await request('/'+path,'GET')).text()
    assert.ok(page.length<125000,'hosted pages must not include the offline renderer or both athlete kits')
    assert.match(page,/<script type="module" src="\/game\/(trampoline|dmt)-[A-Z0-9]{8}\.js">/)
    const urls = new Set(page.match(/\/game\/[a-z-]+-[A-Z0-9]{8}\.(?:png|bin|js|webp)/g))
    assert.ok(urls.size>=7)
    for (const url of urls) {
      const response = await request(url)
      assert.equal(response.status,200,url)
      assert.match(response.headers.get('Cache-Control'),/immutable/)
      if (url.startsWith('/game/shared-')) shared.add(url)
    }
  }
  assert.equal(shared.size,1,'both sports must share the renderer')
})

test('desktop games share one immutable set of venue and athlete artwork', async t => {
  if (!existsSync(new URL('../dist/trampoline.html', import.meta.url))) return t.skip('Build the hosted games first')
  const server=gameServer({site:true,db:null}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const request=path=>fetch('http://127.0.0.1:'+server.address().port+path)
  const study=await (await request('/turntable.html')).text()
  assert.ok(study.length<125000,'the hosted study should leave the model and paintings in separate files')
  assert.match(study,/Momentum Human Rig v1\.2\.2/)
  assert.match(study,/Apache License/)
  const module=study.match(/<script type="module" src="(\/game\/viewer-[A-Z0-9]{8}\.js)">/)
  assert.ok(module,'the study needs a hashed browser entry')
  const viewer=await (await request(module[1])).text()
  const panels=new Set(viewer.match(/\/game\/[a-z-]+-[A-Z0-9]{8}\.png/g))
  assert.equal(panels.size,9,'each pose must have a separate comparison sheet')
  let shared
  for(const path of ['/trampoline.html','/dmt/']){
    const page=await (await request(path)).text()
    const files=[...new Set(page.match(/\/game\/[a-z-]+-[A-Z0-9]{8}\.webp/g))].sort()
    assert.deepEqual(files.map(name=>name.slice(6,-14)).sort(),
      ['bowl','drape','elbow','floor','gallery','gym','knee','officials','petersburg','textile','timber','womens-arm'])
    if(shared)assert.deepEqual(files,shared)
    shared=files
    const models = [...new Set(page.match(/\/game\/[a-z-]+-[A-Z0-9]{8}\.bin/g))]
    assert.match(page,/Momentum Human Rig v1\.2\.2/)
    assert.match(page,/Apache License/)
    for(const name of ['male','female','lighting','storage','bowl-seats','drape-seats','timber-seats']){
      assert.ok(models.some(file=>file.slice(6,-13)===name),name)
    }
    for(const asset of [...models,...files]){
      if(/^\/game\/(male|female|lighting|elbow|womens-arm|knee|textile)-/.test(asset)){
        assert.ok(viewer.includes(asset),'viewer and games must reuse '+asset)
      }
    }
    for(const asset of files){
      const response=await request(asset)
      assert.equal(response.status,200)
      assert.equal(response.headers.get('content-type'),'image/webp')
      assert.match(response.headers.get('cache-control'),/immutable/)
      if(/\/(officials|petersburg)-/.test(asset)){
        assert.ok(!study.includes(asset),'the model viewer should not preload '+asset)
      }
      await response.body.cancel()
    }
  }
})

test('the leaderboard flag controls discovery, reads, writes and live admission', async t => {
  let enabled = false
  const db = {query:() => assert.fail('A disabled request must not reach Postgres')}
  const server = gameServer({site:true,db,enabled:()=>enabled}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:'+server.address().port
  const request = (path,method='GET') => fetch(origin+path,{method})
  const features = await request('/api/features')
  assert.equal(features.headers.get('Cache-Control'),'no-store')
  assert.deepEqual(await features.json(),{leaderboard:false})
  for (const path of ['/api/leaderboard','/api/ios']) {
    assert.equal((await request(path+'?event=trampoline')).status,404)
    assert.equal((await request(path,'POST')).status,404)
  }
  assert.equal((await request('/api/ranked')).status,404)
  await Promise.all(['event=trampoline','event=dmt','run=00000000-0000-0000-0000-000000000000'].map(query =>
    new Promise((resolve,reject) => {
      const ws = new WebSocket(origin.replace(/^http/,'ws')+'/api/ranked?'+query,{
        headers:query.startsWith('run') ? {authorization:'Bearer '+'a'.repeat(43)} : {origin}
      })
      ws.on('error',reject)
      ws.on('open',() => { ws.close(); reject(Error('A disabled socket upgraded')) })
      ws.on('unexpected-response',(_,response) => {
        response.resume()
        if (response.statusCode===404) resolve()
        else reject(Error('Unexpected upgrade status '+response.statusCode))
      })
    })
  ))
  enabled = true
  assert.deepEqual(await (await request('/api/features')).json(),{leaderboard:true})
  assert.equal((await request('/api/leaderboard')).status,400)
  assert.equal((await request('/api/ios')).status,400)
  assert.equal((await request('/api/ranked')).status,426)
})
