import {readFile, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {deflateSync} from 'node:zlib'
import {build} from 'esbuild'
import sharp from 'sharp'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const web = path => new URL('../' + path, import.meta.url)
const read = path => readFile(web(path), 'utf8')
const wardrobe = ['arenas/picker.css', 'arenas/wardrobe.css']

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

// Each source column has a fixed decimal precision. Store its exact integer
// deltas, grouping bytes by significance so repeated high bytes compress.
export function packRows(rows) {
  const width = rows[0].length
  if (rows.some(row => row.length !== width)) throw Error('Uneven mesh rows')
  const plane = rows.length * width
  const data = Buffer.allocUnsafe(4 * plane)
  let i = 0, previous = 0
  const scales = rows[0].map((_, column) => {
    let scale = 1
    while (scale < 1e6 && rows.some(row => Math.round(row[column]*scale)/scale !== row[column])) scale *= 10
    for (const row of rows) {
      const value = row[column]
      const n = Math.round(value * scale)
      if (n / scale !== value || n <= -2147483648 || n > 2147483647) throw Error('Inexact mesh coordinate')
      const current = Object.is(value, -0) ? -2147483648 : n
      const change = current - previous
      const delta = (change << 1) ^ (change >> 31)
      for (let lane=0; lane<4; lane++) data[i + lane*plane] = delta >>> (8*lane)
      previous = current
      i++
    }
    return scale
  })
  return [deflateSync(data, {level:9}).toString('base64'), scales]
}

export async function pageHTML(name, script) {
  const {template, styles} = pages[name]
  const [html, license, ...css] = await Promise.all([template, '../node_modules/three/LICENSE', ...styles].map(read))
  return html.replace('/* STYLE */', () => css.join(''))
    .replace('/* LICENSE */', () => license)
    .replace(/<script>\/\* (?:GAME|BUNDLE) \*\/<\/script>/, () => script)
}

export async function bundleOptions(hosted) {
  const loader = {...engineBundle.loader, '.webp':'dataurl'}
  if (hosted) Object.assign(loader, {'.png':'file', '.webp':'file', '.bin':'file'})
  return {
    bundle:true, platform:'browser', target:['es2021', 'safari16'], minify:true, loader,
    define:{__CLIPS__:JSON.stringify(await savedClips()), __PACKED_LIGHT__:'true'},
    plugins:[{name:'game-art', setup(b) {
      b.onLoad({filter:/\/pose\/assets\/(body|pelvis)\.json$/}, async ({path}) => {
        const mesh = JSON.parse(await readFile(path, 'utf8'))
        const fields = Object.entries(mesh).map(([key, value]) => {
          const source = Array.isArray(value) ? 'meshRows(...' + JSON.stringify(packRows(value)) + ')' : JSON.stringify(value)
          return JSON.stringify(key) + ':' + source
        })
        return {
          contents:"import {meshRows} from './mesh.js';export default {" + fields.join(',') + '}',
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
      b.onLoad({filter:/shading\.bin$/}, async ({path}) => {
        // Adjacent vertices usually have similar brightness. Byte deltas
        // wrap modulo 256, so the browser restores every value exactly.
        const data = await readFile(path)
        for (let i=data.length-1; i>0; i--) data[i] -= data[i-1]
        return {contents:deflateSync(data), loader:loader['.bin']}
      })
    }}]
  }
}

export async function standalone(name, destination) {
  const bundle = await build({
    ...await bundleOptions(false), entryPoints:[entry(name)], format:'iife', write:false,
    legalComments:'inline'
  })
  const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')
  const page = await pageHTML(name, '<script>' + script + '</script>')
  await writeFile(destination, page)
  return Buffer.byteLength(page)
}
