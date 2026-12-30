import test from 'node:test'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync, readdirSync, readFileSync} from 'node:fs'
import {WebSocket} from 'ws'
import {unpack} from './film/inflate.js'
import sharp from 'sharp'
import {gameServer} from './serve.mjs'
import {gameAsset, games, homeFiles, hostedGame, siteFiles, previews} from './home/site.mjs'
import {athleteKey, readAthlete, athleteUrl, viewerOptions} from './home/options.js'
import {detectMobileBrowser, mobileGateContent, safeDownloadUrl} from './home/mobile-gate.js'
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

test('comparison art follows the pose link, visible kit and explicit preference',()=>{
  const options=(query,athlete='male')=>viewerOptions(new URLSearchParams(query),athlete,{standing:1,seat:1})
  assert.deepEqual(options(''),{name:'standing',compare:false,compareArt:false})
  assert.deepEqual(options('pose=seat'),{name:'seat',compare:true,compareArt:true})
  assert.equal(options('pose=seat&compare=0').compare,false)
  assert.equal(options('pose=seat','female').compare,false)
  assert.deepEqual(options('pose=seat&compare=1','female'),{name:'seat',compare:false,compareArt:true})
  assert.deepEqual(options('pose=missing'),options(''))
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

test('desktop games share one immutable set of venue and athlete artwork', async t => {
  if (!existsSync(new URL('../dist/trampoline.html', import.meta.url))) return t.skip('Build the hosted games first')
  const modules=[]
  for (const route of [...Object.keys(games),'turntable.html']) {
    const html=read('../dist/'+route)
    assert.ok(Buffer.byteLength(html)<28_000,route+' should keep only markup, preloads and licenses inline')
    assert.match(html,/<link rel="stylesheet" href="\/game\/[a-z]+-[A-Z0-9]{8}\.css"/)
    assert.doesNotMatch(html,/data:image\/|\/\* (?:GAME|BUNDLE) \*\//)
    const src=html.match(/<script type="module" src="\/game\/([^"]+)"/)?.[1]
    const preload=[...html.matchAll(/rel="modulepreload" href="\/game\/([^"]+)"/g)].map(m=>m[1])
    assert.ok(preload.includes(src)&&preload.every(file=>existsSync(new URL('../dist/game/'+file,import.meta.url))),route)
    modules.push(preload.filter(name=>name.startsWith('shared-')))
  }
  assert.deepEqual(modules[0],modules[1],'both sports share the same modules')
  assert.ok(modules[2].some(file=>modules[0].includes(file)),'all three share the renderer')
  const server=gameServer({site:true,db:null}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const request=path=>fetch('http://127.0.0.1:'+server.address().port+path)
  const study=await (await request('/turntable.html')).text()
  assert.match(study,/Momentum Human Rig v1\.2\.2/)
  assert.match(study,/Apache License/)
  assert.match(study,/<script type="module" src="\/game\/turntable-[A-Z0-9]{8}\.js">/)
  const panels=new Set(study.match(/\/game\/[a-z-]+-[A-Z0-9]{8}\.webp/g))
  const art=new URL('../design/reference-turns/',import.meta.url)
  const sources=readdirSync(art).filter(f=>f.endsWith('.png'))
  assert.equal(sources.length,9)
  for(const file of sources){
    const url=[...panels].find(f=>f.slice(6,-14)===file.slice(0,-4))
    assert.ok(url,file+' needs its own comparison sheet')
    const pixels=bytes=>sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true})
    const source=readFileSync(new URL(file,art))
    const packed=readFileSync(new URL('../dist'+url,import.meta.url))
    assert.ok(packed.length<source.length,file)
    const [a,b]=await Promise.all([pixels(source),pixels(packed)])
    assert.equal(a.info.width,b.info.width)
    assert.equal(a.info.height,b.info.height)
    assert.ok(a.data.equals(b.data),file+' changed a pixel')
  }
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
        assert.ok(study.includes(asset),'viewer and games must reuse '+asset)
      }
    }
    for(const asset of [...files,...models]){
      const file=asset.slice(6).replace(/-[A-Z0-9]{8}\./,'.')
      const folder=/^(male|female|textile)\./.test(file)?'cast':
        /^(elbow|knee|womens-arm)\./.test(file)?'visuals':'film/assets'
      const original=readFileSync(new URL(folder+'/'+file,import.meta.url))
      const bytes=readFileSync(new URL('../dist'+asset,import.meta.url))
      const compressed=folder==='film/assets'&&file.endsWith('.bin')
      assert.ok(original.equals(compressed?unpack(bytes):bytes),file+' changed during bundling')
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

test('mobile browser detection separates phones and tablets from narrow or touch desktop browsers', () => {
  assert.deepEqual(detectMobileBrowser({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    platform: 'MacIntel', maxTouchPoints: 0, coarsePointer: false, noHover: false
  }), {mobile: false, platform: 'desktop'})

  // Touchscreen desktop laptops keep a fine primary pointer and hover support.
  assert.deepEqual(detectMobileBrowser({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    platform: 'Win32', maxTouchPoints: 10, coarsePointer: false, noHover: false
  }), {mobile: false, platform: 'desktop'})

  assert.deepEqual(detectMobileBrowser({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
  }), {mobile: true, platform: 'ios'})

  // iPadOS Safari defaults to a Macintosh user agent with multi-touch support.
  assert.deepEqual(detectMobileBrowser({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15',
    platform: 'MacIntel', maxTouchPoints: 5, coarsePointer: true, noHover: true
  }), {mobile: true, platform: 'ios'})

  assert.deepEqual(detectMobileBrowser({
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'
  }), {mobile: true, platform: 'android'})

  assert.deepEqual(detectMobileBrowser({
    userAgent: 'Mozilla/5.0', userAgentData: {mobile: true}
  }), {mobile: true, platform: 'other'})

  assert.deepEqual(detectMobileBrowser({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', coarsePointer: true, noHover: true
  }), {mobile: true, platform: 'other'})
})

test('mobile gate defaults to coming soon and renders sanitized download links when configured', () => {
  assert.equal(safeDownloadUrl(''), null)
  assert.equal(safeDownloadUrl('   '), null)
  assert.equal(safeDownloadUrl('http://apps.apple.com/app/tramped'), null)
  assert.equal(safeDownloadUrl('javascript:alert(1)'), null)
  assert.equal(safeDownloadUrl(' https://apps.apple.com/app/tramped/id123 '), 'https://apps.apple.com/app/tramped/id123')

  for (const platform of ['ios', 'android', 'other']) {
    const fallback = mobileGateContent(platform)
    assert.equal(fallback.comingSoon, true)
    assert.equal(fallback.ctaHref, null)
    assert.equal(fallback.eyebrow, 'Mobile browser')
    assert.equal(fallback.heading, 'Coming soon')
    assert.match(fallback.body, /mobile browser/i)
  }

  const appStore = mobileGateContent('ios', {iosUrl: 'https://apps.apple.com/app/tramped/id123456789'})
  assert.equal(appStore.comingSoon, false)
  assert.equal(appStore.ctaLabel, 'Download on the App Store')
  assert.equal(appStore.ctaHref, 'https://apps.apple.com/app/tramped/id123456789')

  const testFlight = mobileGateContent('ios', {iosUrl: 'https://testflight.apple.com/join/abc123'})
  assert.equal(testFlight.comingSoon, false)
  assert.equal(testFlight.ctaLabel, 'Download on TestFlight')

  const customIos = mobileGateContent('ios', {iosUrl: 'https://tramped.app/download'})
  assert.equal(customIos.comingSoon, false)
  assert.equal(customIos.ctaLabel, 'Download for iPhone')

  // An iOS link does not show a broken App Store button on Android.
  const androidWithoutLink = mobileGateContent('android', {iosUrl: 'https://apps.apple.com/app/tramped/id123456789'})
  assert.equal(androidWithoutLink.comingSoon, true)
  assert.equal(androidWithoutLink.ctaHref, null)

  const playStore = mobileGateContent('android', {androidUrl: 'https://play.google.com/store/apps/details?id=com.tramped'})
  assert.equal(playStore.comingSoon, false)
  assert.equal(playStore.ctaLabel, 'Get it on Google Play')

  const unsafe = mobileGateContent('ios', {iosUrl: 'javascript:alert(1)'})
  assert.equal(unsafe.comingSoon, true)
  assert.equal(unsafe.ctaHref, null)
})
