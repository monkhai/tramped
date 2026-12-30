import {mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {basename} from 'node:path'
import {build} from 'esbuild'
import {arenas} from '../arenas/catalog.js'
import {interiors,roomType} from '../film/format.js'
import registration from '../visuals/registration.json' with {type:'json'}
import {gameAsset, games, homeFiles, hostedGame, previews} from './site.mjs'
import {safeDownloadUrl} from './mobile-gate.js'
import {bundleOptions, entry, pageHTML, preview} from './pages.mjs'

const source = path => new URL(path, import.meta.url)
const dest = path => new URL('../../dist/' + path, import.meta.url)
async function inline(name, define) {
  const result = await build({
    entryPoints:[fileURLToPath(source(name))], bundle:true, target:['es2021','safari16'],
    format:'iife', minify:true, write:false, define
  })
  return result.outputFiles[0].text
}
// Clear the old generated page on incremental builds as well as fresh deploys.
await rm(dest('tumbling/index.html'), {force:true})
await rm(dest('dmt/touch.html'), {force:true})
await mkdir(dest('assets'), {recursive:true})
await mkdir(dest('arenas'), {recursive:true})
// Incremental builds can still contain the old full-frame JPEGs.
for (const name of await readdir(dest('arenas'))) {
  if (/^[a-z0-9-]+-(trampoline|dmt)-(portrait|landscape|athlete|female)\.(jpg|png|webp)$/.test(name) && !previews.includes(name)) {
    await rm(dest('arenas/' + name))
  }
}

// Retain public URLs. A changed collection gets a new cache key on Home,
// on the leaderboard and in both game loading screens.
async function copyImages(files, sourceFolder, directory) {
  const hash = createHash('sha256')
  for (const file of files) {
    const bytes = await readFile(source(sourceFolder+file))
    hash.update(file).update(bytes)
    await writeFile(dest(directory+file), bytes)
  }
  return '?v='+hash.digest('hex').slice(0,16)
}
const [assets, rooms] = await Promise.all([
  copyImages(homeFiles.filter(file => file.startsWith('assets/')), '', ''),
  copyImages(previews, 'arenas/', 'arenas/')
])
const media = {
  __ASSETS__:JSON.stringify(assets),
  __PREVIEWS__:JSON.stringify(rooms),
  __IOS_APP_URL__:JSON.stringify(safeDownloadUrl(process.env.TRAMPED_IOS_APP_URL) ?? ''),
  __ANDROID_APP_URL__:JSON.stringify(safeDownloadUrl(process.env.TRAMPED_ANDROID_APP_URL) ?? '')
}
const icons = text => text.replace(/\/assets\/[a-z-]+\.svg/g, file => file+assets)
const version = bytes => createHash('sha256').update(bytes).digest('hex').slice(0,16)
async function styles(path, parts) {
  const css = (await Promise.all(parts.map(name => readFile(source(name),'utf8')))).join('\n')
  const bytes = icons(css)
  await writeFile(dest(path),bytes)
  return '/'+path+'?v='+version(bytes)
}
const [homeStyle, returnStyle, home, posters, bundle] = await Promise.all([
  styles('home.css',['home.css','../arenas/wardrobe.css','leaderboard.css']),
  styles('return.css',['return.css','../ranked/scorecard.css','../ranked/game.css']),
  readFile(source('index.html'), 'utf8'), inline('posters.js',media), inline('home.js',media)
])
// Build all three entry points together. Only files with a content hash
// live under /game, so the same art and renderer survive page changes.
const routes = {...games, 'turntable.html':'turntable'}
const outdir = fileURLToPath(dest('game/'))
await mkdir(outdir,{recursive:true})
const generated = []
async function publish(name, ext, bytes) {
  const file = name+'-'+version(bytes).slice(0,8).toUpperCase()+'.'+ext
  if (!generated.includes(file)) {
    await writeFile(dest('game/'+file),bytes)
    generated.push(file)
  }
  return '/game/'+file
}
// A small entry page can start requests immediately. The existing inert
// attribute holds game links until preferences and navigation are ready.
const menu = await publish('home','js',bundle)
const start = icons(home).replace('/home.css',homeStyle)
  .replace('/* POSTERS */', () => posters)
  .replace('<script>/* BUNDLE */</script>', '<script src="'+menu+'"></script>')
await writeFile(dest('index.html'), start.replace('</head>', '<link rel="preload" href="'+menu+'" as="script">\n</head>'))
const {metafile} = await build({
  ...await bundleOptions(true),
  entryPoints:Object.fromEntries(Object.values(routes).map(name => [name, entry(name)])),
  format:'esm', splitting:true, outdir, metafile:true, publicPath:'/game',
  entryNames:'[name]-[hash]', chunkNames:'shared-[hash]', assetNames:'[name]-[hash]'
})
const outputs = Object.keys(metafile.outputs)
const url = path => '/game/' + basename(path)
const byName = new Map(outputs.map(path => [basename(path).replace(/-[A-Z0-9]{8}\./, '.'), path]))
function find(name) {
  const path = byName.get(name)
  if (!path) throw Error('Missing game asset ' + name)
  return path
}
const asset = name => url(find(name))
const art = {
  male:[asset('male.bin'), asset('elbow.webp')],
  female:[asset('female.bin'), asset('womens-arm.webp'), asset('knee.webp')],
  shared:[asset('lighting.bin'), asset('textile.webp')]
}
const halls = Object.fromEntries(interiors.map(id => [id, id === 'gym' ?
  [asset('gym.webp'), asset('storage.bin')] :
  [asset(id+'.webp'), asset(id+'-seats.bin'), asset('gallery.webp'), asset('officials.webp'),
    ...id === 'drape' ? [asset('petersburg.webp')] : []]]))
const paintings = Object.fromEntries(Object.keys(registration).map(pose => [pose, asset(pose+'.webp')]))
const [viewerPreload, gamePreload] = await Promise.all([
  inline('preload.js', {__ART__:JSON.stringify({...art, paintings})}),
  inline('../ranked/preload.js', {
    ...media, __ART__:JSON.stringify({...art, floor:asset('floor.webp'), rooms:halls}),
    __VENUES__:JSON.stringify(Object.fromEntries(arenas.map(entry => [entry.id,roomType(entry)])))
  })
])
function modules(path, seen = new Set()) {
  if (seen.has(path)) return seen
  seen.add(path)
  for (const dep of metafile.outputs[path].imports) {
    if (dep.kind === 'import-statement') modules(dep.path, seen)
  }
  return seen
}
for (const [route, name] of Object.entries(routes)) {
  await mkdir(new URL('.', dest(route)), {recursive:true})
  const script = find(name + '.js')
  const hints = [...modules(script)].map(path => '<link rel="modulepreload" href="' + url(path) + '">')
  const preload = name === 'turntable' ? viewerPreload : gamePreload
  hints.unshift('<script data-page="' + name + '">' + preload + '</script>')
  const html = await pageHTML(name, '<script type="module" src="' + url(script) + '"></script>',
    css => publish(name,'css',icons(css)))
  const page = name === 'turntable' ? html.replace('href="index.html"','href="/trampoline.html"') : hostedGame(html, route)
  const light = icons(page).replace('/return.css',returnStyle)
  await writeFile(dest(route), light.replace('<title>', () => hints.join('\n') + '\n<title>'))
}
const files = new Set([...outputs.map(path => basename(path)), ...generated])
for (const file of await readdir(outdir)) {
  if (gameAsset.test(file) && !files.has(file)) await rm(dest('game/' + file))
}
console.log('Built the game selector, Trampoline, Double Mini and the athlete viewer in dist/')
console.log('Preview frame timings ' + (preview ? 'enabled' : 'disabled'))
