import {appendFile, copyFile, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {basename} from 'node:path'
import {build} from 'esbuild'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'
import {arenas} from '../arenas/catalog.js'
import {interiors,roomType} from '../film/format.js'
import {games, homeFiles, hostedGame, previews} from './site.mjs'

const source = path => new URL(path, import.meta.url)
const dest = path => new URL('../../dist/' + path, import.meta.url)
// Clear retired pages left by earlier builds.
await rm(dest('tumbling/index.html'), {force:true})
await rm(dest('dmt/touch.html'), {force:true})
await mkdir(dest('assets'), {recursive:true})
for (const file of homeFiles) await copyFile(source(file), dest(file))
await appendFile(dest('home.css'), '\n' + await readFile(source('../arenas/wardrobe.css'), 'utf8'))
await appendFile(dest('home.css'), '\n' + await readFile(source('leaderboard.css'), 'utf8'))
const card = await readFile(source('../ranked/scorecard.css'), 'utf8')
await appendFile(dest('return.css'), '\n' + card + '\n' + await readFile(source('../ranked/game.css'), 'utf8'))
// Set both game links before the poster accepts a tap, even on a slow connection.
const bundle = await build({
  entryPoints:[fileURLToPath(source('home.js'))], bundle:true, target:['es2021','safari16'],
  format:'iife', minify:true, write:false
})
const home = await readFile(source('index.html'), 'utf8')
await writeFile(dest('index.html'), home.replace('/* BUNDLE */', () => bundle.outputFiles[0].text))
await mkdir(dest('arenas'), {recursive:true})
// Incremental builds can still contain the old full-frame JPEGs.
for (const name of await readdir(dest('arenas'))) {
  if (/^[a-z0-9-]+-(trampoline|dmt)-(portrait|landscape|athlete|female)\.(jpg|png|webp)$/.test(name) && !previews.includes(name)) {
    await rm(dest('arenas/' + name))
  }
}
for (const file of previews) {
  await copyFile(source('arenas/' + file), dest('arenas/' + file))
}
// Cache the same model and texture URLs across the games and study. Keep
// the viewer separate so it can load a painting on demand without adding
// the physics engine to the study or any painting imports to the games.
const hosted = {
  bundle:true, platform:'browser', target:['es2021','safari16'], format:'esm',
  minify:true, outdir:fileURLToPath(dest('game/')), publicPath:'/game', metafile:true,
  entryNames:'[name]-[hash]', loader:{'.bin':'file','.png':'file','.webp':'file'},
  define:{__FILM_CAST__:'true'}
}
const output = await build({
  ...hosted, ...engineBundle,
  entryPoints:{trampoline:fileURLToPath(source('../practice.js')),dmt:fileURLToPath(source('../dmt/game.js'))},
  splitting:true,chunkNames:'shared-[hash]',loader:{...engineBundle.loader,...hosted.loader},
  define:{...hosted.define,__GAME_REVISION__:JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA||null),
    __CLIPS__:JSON.stringify(await savedClips())}
})
const study = await build({...hosted,entryPoints:{viewer:fileURLToPath(source('../visuals/viewer.js'))}})
const files = Object.keys({...output.metafile.outputs,...study.metafile.outputs}).map(path=>basename(path))
function asset(name) {
  const file = files.find(file=>file.slice(0,file.lastIndexOf('-'))===name)
  if (!file) throw Error('Missing hosted game asset '+name)
  return '/game/'+file
}
const shared = files.filter(file=>file.startsWith('shared-')).map(file=>
  '<link rel="modulepreload" href="/game/'+file+'">').join('\n')
const art = {
  male:[asset('male'),asset('elbow')],
  female:[asset('female'),asset('womens-arm'),asset('knee')],
  shared:['lighting','floor','textile'].map(asset),
  rooms:Object.fromEntries(interiors.map(id=>[id,id==='gym'?
    [asset(id),asset('storage')]:[asset(id),asset(id+'-seats'),asset('gallery'),asset('officials'),
      ...id==='drape'?[asset('petersburg')]:[]]]))
}
const early = await build({
  entryPoints:[fileURLToPath(source('../ranked/preload.js'))], bundle:true, target:['es2021','safari16'],
  format:'iife', minify:true, write:false,
  define:{__ART__:JSON.stringify(art),__VENUES__:JSON.stringify(Object.fromEntries(arenas.map(entry=>[entry.id,roomType(entry)])))}
})
async function modulePage(file, script) {
  const page = await readFile(source(file), 'utf8')
  const shell = page.replace(/<script>[\s\S]*?<\/script>/,'<script type="module" src="'+script+'"></script>')
  if (shell===page) throw Error('Missing standalone script in '+file)
  return shell
}
const viewer = await modulePage('../turntable.html', asset('viewer'))
await writeFile(dest('turntable.html'), viewer.replace('href="index.html"', 'href="/trampoline.html"'))
for (const [route, file] of Object.entries(games)) {
  await mkdir(new URL('.', dest(route)), {recursive:true})
  const script = asset(route==='trampoline.html'?'trampoline':'dmt')
  const shell = await modulePage(file, script)
  await writeFile(dest(route), hostedGame(shell, route).replace('<title>',() =>
    '<script>'+early.outputFiles[0].text+'</script>\n'+shared+'\n<link rel="modulepreload" href="'+script+'">\n<title>'))
}
console.log('Built the game selector, Trampoline, Double Mini and the athlete viewer in dist/')
