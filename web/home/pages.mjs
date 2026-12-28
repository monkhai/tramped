import {readFile, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {deflateSync} from 'node:zlib'
import {build} from 'esbuild'
import sharp from 'sharp'
import {engineBundle} from '../../engine/bundle.mjs'
import {previewStats} from '../../scripts/preview.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const web = path => new URL('../' + path, import.meta.url)
const read = path => readFile(web(path), 'utf8')
const wardrobe = ['arenas/picker.css', 'arenas/wardrobe.css']
export const preview = previewStats()

// The hosted and file:// editions share their markup, styles and game entry.
export const pages = {
  trampoline: {entry:'practice.js', template:'template.html', styles:['hud.css', ...wardrobe]},
  dmt: {entry:'dmt/game.js', template:'dmt/template.html', styles:['hud.css', 'dmt/game.css', ...wardrobe]},
  turntable: {entry:'visuals/viewer.js', template:'visuals/viewer.html', styles:['visuals/viewer.css']},
  phone: {entry:'../mobile/dmt/game.mjs', template:'../mobile/dmt/template.html', styles:['../mobile/dmt/game.css', ...wardrobe]}
}

export const entry = name => fileURLToPath(web(pages[name].entry))

// WebP is a delivery format only. Keep the original PNGs for baking, Metal
// and the studios. The two offline pages can reuse one encoding in memory.
const artwork = new Map()
function lossless(path) {
  if (!artwork.has(path)) artwork.set(path, sharp(path).webp({lossless:true, effort:5}).toBuffer())
  return artwork.get(path)
}

// Preserve the original text, including signed zero and arbitrary precision.
// All page variants parse the same JSON after a standard zlib round trip.
export function packMesh(json) {
  return deflateSync(json, {level:9}).toString('base64')
}

export async function pageHTML(name, script, publishStyle) {
  const {template, styles} = pages[name]
  const sheets = preview ? [...styles,'preview-stats.css'] : styles
  const [html, license, ...css] = await Promise.all([template, '../node_modules/three/LICENSE', ...sheets].map(read))
  const text = css.join('')
  const style = publishStyle ? '<link rel="stylesheet" href="' + await publishStyle(text) + '">' : '<style>' + text + '</style>'
  return html.replace('<style>/* STYLE */</style>', () => style)
    .replace('/* LICENSE */', () => license)
    .replace(/<script>\/\* (?:GAME|BUNDLE) \*\/<\/script>/, () => script)
}

export async function bundleOptions(hosted) {
  const loader = {...engineBundle.loader, '.webp':'dataurl'}
  if (hosted) Object.assign(loader, {'.png':'file', '.webp':'file', '.bin':'file'})
  return {
    bundle:true, platform:'browser', target:['es2021', 'safari16'], minify:true, loader,
    define:{__CLIPS__:JSON.stringify(await savedClips()), __PACKED_LIGHT__:'true',
      __PREVIEW_STATS__:String(preview)},
    plugins:[{name:'game-art', setup(b) {
      b.onLoad({filter:/\/pose\/assets\/(body|pelvis)\.json$/}, async ({path}) => {
        const data = packMesh(await readFile(path))
        return {
          contents:"import {readMesh} from './mesh.js';export default readMesh(" + JSON.stringify(data) + ")",
          loader:'js', resolveDir:fileURLToPath(web('home/'))
        }
      })
      b.onResolve({filter:/\.png$/}, ({path, resolveDir}) => {
        const file = resolve(resolveDir, path)
        return {path:file.replace(/\.png$/, '.webp'), namespace:'painting', pluginData:file}
      })
      b.onLoad({filter:/.*/, namespace:'painting'}, async ({pluginData}) => ({
        contents:await lossless(pluginData), loader:loader['.webp']
      }))
      b.onLoad({filter:/shading\.bin$/}, async ({path}) => ({
        contents:deflateSync(await readFile(path), {level:9}),
        loader:loader['.bin']
      }))
    }}]
  }
}

const workerOptions = {
  entryPoints:[fileURLToPath(web('home/court.js'))], bundle:true, target:['es2021','safari16'],
  format:'iife', minify:true
}

export function artWorker(options) {
  return build({...workerOptions, ...options})
}

async function inlineCourt(lane) {
  const worker = await artWorker({write:false})
  const launch = await build({
    stdin:{
      contents:"import {warmCourt} from './warm.js';warmCourt(" + lane + ", null, " +
        JSON.stringify(worker.outputFiles[0].text) + ")",
      resolveDir:fileURLToPath(web('home/'))
    },
    bundle:true, target:workerOptions.target, minify:true, format:'iife', write:false
  })
  return launch.outputFiles[0].text.replaceAll('</script', '<\\/script')
}

export async function standalone(name, destination) {
  const bundle = await build({
    ...await bundleOptions(false), entryPoints:[entry(name)], format:'iife', write:false,
    legalComments:'inline'
  })
  const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')
  let page = await pageHTML(name, '<script>' + script + '</script>')
  if (name !== 'turntable') {
    const launch = await inlineCourt(name !== 'trampoline')
    page = page.replace('<title>', () => '<script>' + launch + '</script>\n<title>')
  }
  await writeFile(destination, page)
  return Buffer.byteLength(page)
}
