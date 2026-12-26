import {appendFile, copyFile, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {games, homeFiles, hostedGame, previews} from './site.mjs'

const source = path => new URL(path, import.meta.url)
const dest = path => new URL('../../dist/' + path, import.meta.url)
// Clear the old generated page on incremental builds as well as fresh deploys.
await rm(dest('tumbling/index.html'), {force:true})
await mkdir(dest('assets'), {recursive:true})
for (const file of homeFiles) await copyFile(source(file), dest(file))
await appendFile(dest('home.css'), '\n' + await readFile(source('../arenas/wardrobe.css'), 'utf8'))
await appendFile(dest('home.css'), '\n' + await readFile(source('leaderboard.css'), 'utf8'))
const card = await readFile(source('../ranked/scorecard.css'), 'utf8')
await appendFile(dest('home.css'), '\n' + card)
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
  await copyFile(source('../../mobile/modules/arena/ios/ArenaPreviews/' + file), dest('arenas/' + file))
}
await copyFile(source('../turntable.html'), dest('turntable.html'))
for (const [route, file] of Object.entries(games)) {
  await mkdir(new URL('.', dest(route)), {recursive:true})
  const page = await readFile(source(file), 'utf8')
  await writeFile(dest(route), hostedGame(page, route))
}
console.log('Built the game selector, Trampoline, Double Mini and the athlete viewer in dist/')
