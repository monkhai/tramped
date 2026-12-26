import {appendFile, copyFile, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {basename} from 'node:path'
import {build} from 'esbuild'
import {arenas} from '../arenas/catalog.js'
import registration from '../visuals/registration.json' with {type:'json'}
import {gameAsset, games, homeFiles, hostedGame, previews} from './site.mjs'
import {bundleOptions, entry, pageHTML} from './pages.mjs'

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
await mkdir(dest('assets'), {recursive:true})
for (const file of homeFiles) await copyFile(source(file), dest(file))
await appendFile(dest('home.css'), '\n' + await readFile(source('../arenas/wardrobe.css'), 'utf8'))
await appendFile(dest('home.css'), '\n' + await readFile(source('leaderboard.css'), 'utf8'))
const card = await readFile(source('../ranked/scorecard.css'), 'utf8')
await appendFile(dest('return.css'), '\n' + card + '\n' + await readFile(source('../ranked/game.css'), 'utf8'))
// Set both game links before the poster accepts a tap, even on a slow connection.
const [home, posters, bundle] = await Promise.all([
  readFile(source('index.html'), 'utf8'), inline('posters.js'), inline('home.js')
])
await writeFile(dest('index.html'), home.replace('/* POSTERS */', () => posters).replace('/* BUNDLE */', () => bundle))
await mkdir(dest('arenas'), {recursive:true})
// Incremental builds can still contain the old full-frame JPEGs.
for (const name of await readdir(dest('arenas'))) {
  if (/^[a-z0-9-]+-(trampoline|dmt)-(portrait|landscape|athlete|female)\.(jpg|png|webp)$/.test(name) && !previews.includes(name)) {
    await rm(dest('arenas/' + name))
  }
}
for (const file of previews) {
  await copyFile(source('../../mobile/modules/arena/ios/ArenaPreviews/' + file), dest('arenas/' + file))
}
// Build all three entry points together. Only files with a content hash
// live under /game, so the same art and renderer survive page changes.
const routes = {...games, 'turntable.html':'turntable'}
const outdir = fileURLToPath(dest('game/'))
const worker = await build({
  entryPoints:[fileURLToPath(source('court.js'))], bundle:true, target:['es2021','safari16'],
  format:'iife', minify:true, outdir, metafile:true, entryNames:'court-[hash]'
})
const {metafile} = await build({
  ...await bundleOptions(true),
  entryPoints:Object.fromEntries(Object.values(routes).map(name => [name, entry(name)])),
  format:'esm', splitting:true, outdir, metafile:true, publicPath:'/game',
  entryNames:'[name]-[hash]', chunkNames:'shared-[hash]', assetNames:'[name]-[hash]'
})
const outputs = [...Object.keys(metafile.outputs), ...Object.keys(worker.metafile.outputs)]
const files = new Set(outputs.map(path => basename(path)))
for (const file of await readdir(outdir)) {
  if (gameAsset.test(file) && !files.has(file)) await rm(dest('game/' + file))
}
const url = path => '/game/' + basename(path)
const byName = new Map(outputs.map(path => [basename(path).replace(/-[A-Z0-9]{8}\./, '.'), path]))
function find(name) {
  const path = byName.get(name)
  if (!path) throw Error('Missing game asset ' + name)
  return path
}
const art = {
  court:url(find('court.js')),
  male:[url(find('shading.bin')), url(find('fiber.webp'))],
  female:[url(find('female-shading.bin')), url(find('female-fiber.webp'))],
  weave:url(find('weave.webp'))
}
const paintings = Object.fromEntries(Object.keys(registration).map(pose => [pose, url(find(pose + '.webp'))]))
const [viewerPreload, gamePreload] = await Promise.all([
  inline('preload.js', {__ART__:JSON.stringify({...art, paintings})}),
  inline('../ranked/preload.js', {
    __ART__:JSON.stringify(art), __VENUES__:JSON.stringify(arenas.map(entry => entry.id))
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
  const html = await pageHTML(name, '<script type="module" src="' + url(script) + '"></script>')
  const page = name === 'turntable' ? html : hostedGame(html, route)
  await writeFile(dest(route), page.replace('<title>', () => hints.join('\n') + '\n<title>'))
}
console.log('Built the game selector, Trampoline, Double Mini and the athlete viewer in dist/')
