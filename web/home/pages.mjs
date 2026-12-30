import {readFile, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {deflateSync} from 'node:zlib'
import {build} from 'esbuild'
import sharp from 'sharp'
import {embedArtwork} from '../../scripts/venue/embed.mjs'
import {engineBundle} from '../../engine/bundle.mjs'
import {previewStats} from '../../scripts/preview.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const web = path => new URL('../' + path, import.meta.url)
const read = path => readFile(web(path), 'utf8')
const wardrobe = ['arenas/picker.css', 'arenas/wardrobe.css']
export const preview = previewStats()

// The hosted and file:// editions share their markup, styles and game entry.
export const pages = {
  trampoline: {entry:'practice.js', template:'template.html', styles:['hud.css', 'camera-controls.css', ...wardrobe]},
  dmt: {entry:'dmt/game.js', template:'dmt/template.html', styles:['hud.css', 'dmt/game.css', ...wardrobe, 'dmt/examples.css']},
  turntable: {entry:'visuals/viewer.js', template:'visuals/viewer.html', styles:['visuals/viewer.css']},
  phone: {entry:'../mobile/dmt/game.mjs', template:'../mobile/dmt/template.html', styles:['../mobile/dmt/game.css', ...wardrobe, 'dmt/examples.css']}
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
  const notices = ['../node_modules/three/LICENSE']
  if (name !== 'phone') notices.push('cast/ORIGIN.md', 'cast/LICENSE.txt')
  const [html, licenses, css] = await Promise.all([read(template), Promise.all(notices.map(read)), Promise.all(sheets.map(read))])
  const license = licenses.join('\n\n')
  const text = css.join('')
  const style = publishStyle ? '<link rel="stylesheet" href="' + await publishStyle(text) + '">' : '<style>' + text + '</style>'
  return html.replace('<style>/* STYLE */</style>', () => style)
    .replace('/* LICENSE */', () => license)
    .replace(/<script>\/\* (?:GAME|BUNDLE) \*\/<\/script>/, () => script)
}

export async function bundleOptions(hosted, phone = false) {
  const loader = {...engineBundle.loader, '.webp':'dataurl'}
  if (hosted) Object.assign(loader, {'.png':'file', '.webp':'file', '.bin':'file'})
  return {
    bundle:true, platform:'browser', target:['es2021', 'safari16'], minify:true, loader,
    define:{__CLIPS__:JSON.stringify(await savedClips()), __PACKED_LIGHT__:String(phone), __CONTACT_REVIEW__:'false',
      __FILM_CAST__:String(!phone), __GAME_REVISION__:JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA||null),
      __PREVIEW_STATS__:String(preview)},
    plugins:[embedArtwork, {name:'game-art', setup(b) {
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
      if (phone) b.onLoad({filter:/shading\.bin$/}, async ({path}) => ({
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

async function inlineCourt() {
  const worker = await build({...workerOptions, write:false})
  const launch = await build({
    stdin:{
      contents:"import {warmCourt} from './warm.js';warmCourt(true, null, " +
        JSON.stringify(worker.outputFiles[0].text) + ")",
      resolveDir:fileURLToPath(web('home/'))
    },
    bundle:true, target:workerOptions.target, minify:true, format:'iife', write:false
  })
  return launch.outputFiles[0].text.replaceAll('</script', '<\\/script')
}

export async function standalonePage(name, defines = {}) {
  const options = await bundleOptions(false, name === 'phone')
  Object.assign(options.define, defines)
  const bundle = await build({
    ...options, entryPoints:[entry(name)], format:'iife', write:false,
    legalComments:'inline'
  })
  const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')
  let page = await pageHTML(name, '<script>' + script + '</script>')
  if (name === 'phone') {
    const launch = await inlineCourt()
    page = page.replace('<title>', () => '<script>' + launch + '</script>\n<title>')
  }
  return page
}

export async function standalone(name, destination) {
  const page = await standalonePage(name)
  await writeFile(destination, page)
  return Buffer.byteLength(page)
}
