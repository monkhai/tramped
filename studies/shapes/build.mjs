import {build} from 'esbuild'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {engineBundle} from '../../engine/bundle.mjs'
import {embedArtwork} from '../../scripts/venue/embed.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const file = name => fileURLToPath(new URL(name, import.meta.url))
const read = (name, encoding = 'utf8') => readFile(file(name), encoding)
const {outputFiles} = await build({
  entryPoints: [file('studio.jsx')], bundle: true, write: false, minify: true,
  platform: 'browser', target: ['es2021', 'safari16'], format: 'iife', jsx: 'automatic',
  define: {__FILM_CAST__: 'true', __CLIPS__: JSON.stringify(await savedClips()), 'process.env.NODE_ENV': '"production"'},
  ...engineBundle, plugins: [embedArtwork], loader: {...engineBundle.loader, '.svg': 'dataurl', '.webp': 'dataurl'}
})
const licenses = ['three', 'react', '@radix-ui/react-toggle-group', '@floating-ui/dom', 'lucide-react']
const notices = await Promise.all(licenses.map(name => read('../../node_modules/' + name + '/LICENSE')))
notices.push(await read('ui/LICENSE.md'), await read('../../web/cast/ORIGIN.md'), await read('../../web/cast/LICENSE.txt'))
const script = outputFiles[0].text.replaceAll('</script', '<\\/script')
const html = `<!doctype html>
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#121316">
<title>Shape Studio · Tramped</title>
<link rel="icon" href="data:image/svg+xml;base64,${await read('../../web/home/assets/favicon.svg', 'base64')}">
<style>${await read('studio.css')}</style>
</head>
<body>
<div id="root"></div>
<!-- ${notices.join('\n')} -->
<script>${script}</script>
</body>
</html>`
const out = file('../../dist/shapes.html')
await mkdir(file('../../dist'), {recursive: true})
await writeFile(out, html)
console.log('Built the standalone Shape Studio in dist/shapes.html')

if (process.argv.includes('--serve')) {
  // The entry editor and the practice floor link to one another.
  await import('./build-play.mjs')
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    if (!['/', '/shapes.html', '/contact.html'].includes(path)) return res.writeHead(404).end()
    let page
    try { page = await readFile(path === '/contact.html' ? file('../../dist/contact.html') : out) }
    catch { return res.writeHead(503).end('Rebuild Shape Studio and refresh.') }
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'})
    res.end(req.method === 'HEAD' ? undefined : page)
  })
  server.listen(Number(process.env.PORT ?? 5276), '127.0.0.1', () => {
    console.log('Shape Studio at http://127.0.0.1:' + server.address().port + '/shapes.html')
  })
}
