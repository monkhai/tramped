import test from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {embedArtwork} from '../../scripts/venue/embed.mjs'
import {build} from 'esbuild'
import {unpack} from './inflate.js'

// Exercise the real loader callbacks without bundling either game.
const file=name=>fileURLToPath(new URL(name,import.meta.url))
const loaders=new Map()
let resolve
embedArtwork.setup({
  onLoad({namespace,filter},load){
    loaders.set(namespace,path=>filter.test(path)?load({path}):undefined)
  },
  onResolve({filter},lookup){
    resolve=(path,importer)=>filter.test(path)?lookup({path,importer}):undefined
  }
})

test('the lazy loader stays scoped to the room binaries',()=>{
  const load=loaders.get('file')
  for(const name of ['../cast/female.bin','../visuals/shading.bin','assets/gym.webp','assets/nested/mesh.bin']){
    const path=file(name)
    assert.equal(load(path),undefined)
    assert.equal(resolve('art:gzip',path),undefined)
  }
  const source=load(file('assets/storage.bin'))
  assert.equal(source.loader,'js')
  assert.match(source.contents,/export default async\s*\(\)\s*=>\s*unpack\(/)
})

test('the desktop character bundle excludes the original study textures and visibility data',async()=>{
  const base=file('../visuals/')
  const {metafile}=await build({
    stdin:{contents:"export {performanceAthlete} from './athlete.js'",resolveDir:base},
    bundle:true,format:'esm',minify:true,write:false,metafile:true,
    define:{__FILM_CAST__:'true'},plugins:[embedArtwork],
    loader:{'.png':'dataurl','.webp':'dataurl','.bin':'binary'}
  })
  const inputs=Object.keys(Object.values(metafile.outputs)[0].inputs)
  assert.ok(inputs.some(path=>path.endsWith('visuals/rig.js')))
  assert.deepEqual(inputs.filter(path=>/visuals\/(female-)?(fiber\.png|weave\.png|shading\.bin)$/.test(path)),[])
})

test('every offline room asset expands to the original hosted bytes',async()=>{
  const names=readdirSync(file('assets')).filter(name=>name.endsWith('.bin'))
  assert.ok(names.includes('storage.bin'))
  for(const name of names){
    const path=file('assets/'+name)
    const packed=resolve('art:gzip',path)
    const {loader,contents}=await loaders.get(packed.namespace)(packed.path)
    const source=readFileSync(path)
    assert.equal(loader,'binary')
    assert.ok(contents.length<source.length,name)
    if(name==='storage.bin')assert.ok(contents.length<gzipSync(source,{level:9}).length,
      'equipment deltas should improve on gzip alone')
    assert.ok(source.equals(unpack(contents)),name)
  }
})
