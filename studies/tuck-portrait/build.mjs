// Package a file that can be opened directly, with no server or asset fetches.
import {createReadStream} from 'node:fs'
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {pipeline} from 'node:stream/promises'

const path = name => fileURLToPath(new URL(name, import.meta.url))
const text = name => readFile(path(name), 'utf8')
const binary = async name => (await readFile(path(name))).toString('base64')
const poses = ['tuck', 'pike', 'straight', 'twist', 'takeoff']
const assets = '../../design/renders/flight/'
const three = '../../node_modules/three/'
const decoder = three + 'examples/jsm/libs/draco/gltf/'
const output = '../../dist/flight-poses/'
const scenes = poses.map(p => p[0].toUpperCase() + p.slice(1) + '.blend')

async function pack() {
  const {build} = await import('esbuild')
  const shapes = await Promise.all(poses.map(async id => ({
    id, title:id[0].toUpperCase() + id.slice(1),
    still:'data:image/webp;base64,' + await binary(assets + id + '.webp'),
    model:await binary(assets + id + '.glb'),
  })))
  const data = {
    shapes,
    wasm:'data:application/wasm;base64,' + await binary(decoder + 'draco_decoder.wasm'),
    wrapper:'data:application/javascript;base64,' + await binary(decoder + 'draco_wasm_wrapper.js'),
  }
  const {outputFiles} = await build({
    entryPoints:[path('viewer/main.js')], bundle:true, write:false, minify:true,
    platform:'browser', target:'es2022', format:'iife',
  })
  const js = outputFiles[0].text.replaceAll('</script','<\\/script')
  const css = await text('viewer/style.css')
  const logo = (await text('../../web/home/assets/tramped.svg'))
    .replaceAll('#f6f5ed','#182541').replaceAll('#ffb345','#eb6616')
  const notices = [
    await text(three + 'LICENSE'),
    'Draco geometry decoder · Copyright Google LLC · Apache License 2.0',
    await text('viewer/LICENSE.draco.txt'),
  ].join('\n').replaceAll('--','- -')
  return (await text('viewer/index.html'))
    .replace('<!-- wordmark -->', () => logo)
    .replace('<!-- style -->', () => '<style>' + css + '</style>')
    .replace('<!-- notices -->', () => '<!--\n' + notices + '\n-->')
    .replace('<!-- data -->', () => '<script id="assets" type="application/json">' + JSON.stringify(data) + '</script>')
    .replace('<!-- script -->', () => '<script>' + js + '</script>')
}

// The optional high-resolution scene files stay on this computer. Only
// advertise downloads for files present when the preview starts.
async function preview(page) {
  const allowed = new Set()
  for (const name of scenes) {
    const file = await stat(path(output + name)).catch(() => null)
    if (file?.isFile()) allowed.add(name)
  }
  const html = Buffer.from(page.replace('<body>', '<body data-scenes="' + [...allowed].join(' ') + '">'))
  const server = createServer(async (req, res) => {
    if (req.headers.host !== '127.0.0.1:' + server.address().port || !['HEAD','GET'].includes(req.method)) {
      return res.writeHead(404).end()
    }
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    if (req.url === '/' || req.url === '/index.html') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; connect-src blob: data:; base-uri 'none'; form-action 'none'")
      res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Content-Length':html.length})
      return res.end(req.method === 'HEAD' ? undefined : html)
    }
    const name = req.url.slice(1)
    if (!allowed.has(name)) return res.writeHead(404).end()
    const file = path(output + name)
    try {
      const {size} = await stat(file)
      res.writeHead(200, {'Content-Type':'application/octet-stream', 'Content-Length':size,
        'Content-Disposition':'attachment; filename="Tramped-' + name + '"'})
      if (req.method === 'HEAD') return res.end()
      await pipeline(createReadStream(file), res)
    } catch {
      if (!res.headersSent) res.writeHead(404).end()
      else res.destroy()
    }
  })
  server.listen(Number(process.env.PORT || 0), '127.0.0.1', () => {
    console.log('http://127.0.0.1:' + server.address().port + '/')
  })
}

const index = path(output + 'index.html')
if (!process.argv.includes('--serve-only')) {
  const html = await pack()
  await mkdir(path(output), {recursive:true})
  await writeFile(index, html)
  console.log('Built dist/flight-poses/index.html')
}
if (process.argv.includes('--serve') || process.argv.includes('--serve-only')) {
  await preview(await readFile(index, 'utf8'))
}
