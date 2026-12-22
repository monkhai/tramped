import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises'
import {games, homeFiles, hostedGame} from './site.mjs'

const source = path => new URL(path, import.meta.url)
const dest = path => new URL('../../dist/' + path, import.meta.url)
await mkdir(dest('assets'), {recursive:true})
for (const file of homeFiles) await copyFile(source(file), dest(file))
await copyFile(source('../turntable.html'), dest('turntable.html'))
for (const [route, file] of Object.entries(games)) {
  await mkdir(new URL('.', dest(route)), {recursive:true})
  const page = await readFile(source(file), 'utf8')
  await writeFile(dest(route), hostedGame(page, route))
}
console.log('Built the game selector, Trampoline, Double Mini, Power Tumbling and the athlete viewer in dist/')
