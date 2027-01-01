import {build} from 'esbuild'
import {mkdir, readFile, writeFile, copyFile, cp} from 'node:fs/promises'
import {createServer} from 'node:http'
import {dirname, extname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {engineBundle} from '../../engine/bundle.mjs'
import {embedArtwork} from '../../scripts/venue/embed.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')
const outDir = resolve(repoRoot, 'dist/realism-v2')

// Study-only esbuild hook allowing Realism v2 theories to reuse cached
// decoded assets & cloned geometry in web/visuals/appearance.js with
// zero edits to tracked game files.
const appearanceCachePlugin = {
  name: 'realism-v2-appearance-cache',
  setup(b) {
    b.onLoad({filter: /[\\/]web[\\/]visuals[\\/]appearance\.js$/}, async ({path}) => {
      let src = await readFile(path, 'utf8')
      const sigBefore = 'export async function appearance(athlete){'
      const inBefore = 'const [{texture,size},limb,packed,yarn,legStudy]=await Promise.all(['
      const compBefore = 'const complexion={value:complexionMap(limb)},textile={value:complexionMap(yarn)}'
      const legBefore = 'const legDetail={value:legStudy&&complexionMap(legStudy)}'
      const geoBefore = 'const geometry=unpackAthlete(packed,rig.female)'
      for (const [label, needle] of [
        ['signature', sigBefore],
        ['inputs', inBefore],
        ['complexion/textile', compBefore],
        ['legDetail', legBefore],
        ['geometry', geoBefore]
      ]) {
        if (!src.includes(needle)) {
          throw new Error(`Unexpected web/visuals/appearance.js layout: missing ${label} anchor`)
        }
      }
      src = src
        .replace(sigBefore, 'export async function appearance(athlete,cached){')
        .replace(inBefore, 'const [{texture,size},limb,packed,yarn,legStudy]=cached?.inputs??await Promise.all([')
        .replace(compBefore, 'const complexion=cached?.complexion??{value:complexionMap(limb)},textile=cached?.textile??{value:complexionMap(yarn)}')
        .replace(legBefore, 'const legDetail=cached?.legDetail??{value:legStudy&&complexionMap(legStudy)}')
        .replace(geoBefore, 'const geometry=cached?.geometry?.()??unpackAthlete(packed,rig.female)')
      return {contents: src, loader: 'js', resolveDir: dirname(path), watchFiles: [path]}
    })
  }
}

export async function buildStudio({
  minify = !process.argv.includes('--dev'),
  mhrV3Assets = process.env.MHR_V3_ASSETS
} = {}) {
  await mkdir(outDir, {recursive: true})
  const clips = await savedClips()

  const result = await build({
    entryPoints: [join(here, 'app.js'), join(here, 'uv-proof.js')],
    outdir: outDir,
    bundle: true,
    minify,
    sourcemap: process.argv.includes('--dev') ? 'inline' : false,
    platform: 'browser',
    format: 'esm',
    target: ['es2022'],
    define: {
      __FILM_CAST__: 'true',
      __CLIPS__: JSON.stringify(clips),
      __PREVIEW_STATS__: 'true',
      'process.env.NODE_ENV': '"production"'
    },
    ...engineBundle,
    plugins: [appearanceCachePlugin, embedArtwork],
    loader: {
      ...engineBundle.loader,
      '.webp': 'dataurl',
      '.svg': 'dataurl',
      '.png': 'dataurl'
    },
    logLevel: 'info'
  })

  await copyFile(join(here, 'index.html'), join(outDir, 'index.html'))
  await copyFile(join(here, 'uv-proof.html'), join(outDir, 'uv-proof.html'))
  await copyFile(join(here, 'studio.css'), join(outDir, 'studio.css'))
  // Blender exports stay external to the study bundle and tracked assets.
  // A remote capture can stage the same directory beside uv-proof.html.
  if (mhrV3Assets) {
    await cp(resolve(mhrV3Assets), join(outDir, 'mhr-v3-assets'), {recursive: true})
  }

  // Also emit a tiny convenience redirect at dist/realism-v2.html -> realism-v2/index.html
  const redirectHtml = `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=./realism-v2/index.html"><title>Realism v2 Studio</title><p>Redirecting to <a href="./realism-v2/index.html">Realism v2 Studio</a>…</p>`
  await writeFile(resolve(repoRoot, 'dist/realism-v2.html'), redirectHtml)

  console.log('Built Realism v2 Studio in dist/realism-v2/ (ESM)')
  return result
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream'
}

function startServer() {
  const port = Number(process.env.PORT ?? 5284)
  const server = createServer(async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405).end()
      return
    }
    const rawPath = (req.url || '/').split('?')[0]
    let relPath
    if (rawPath === '/' || rawPath === '/realism-v2.html' || rawPath === '/index.html' || rawPath === '/realism-v2/') {
      relPath = 'index.html'
    } else if (rawPath.startsWith('/realism-v2/')) {
      relPath = rawPath.slice('/realism-v2/'.length)
    } else {
      relPath = rawPath.replace(/^\/+/, '')
    }
    const target = resolve(outDir, relPath)
    if (!target.startsWith(outDir)) {
      res.writeHead(403).end('Forbidden')
      return
    }
    try {
      const data = await readFile(target)
      const mime = MIME[extname(target).toLowerCase()] || 'application/octet-stream'
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-store'
      })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch {
      res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'}).end('Not Found: ' + rawPath)
    }
  })

  server.listen(port, '127.0.0.1', () => {
    const addr = server.address()
    console.log(`Realism v2 Studio listening at http://127.0.0.1:${addr.port}/`)
  })
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  await buildStudio()
  if (process.argv.includes('--serve')) {
    startServer()
  }
}
