import {readFile} from 'node:fs/promises'
import {dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {storageStreams} from '../../web/film/inflate.js'

const assets=fileURLToPath(new URL('../../web/film/assets',import.meta.url))
const embedded=path=>dirname(path)===assets&&path.endsWith('.bin')

// Only the standalone pages embed these bytes. Give esbuild a compressed
// stream, but leave inflation to the selected room. Cast files already
// contain their own compressed geometry and visibility streams.
export const embedArtwork={
  name:'embed-artwork',
  setup(build){
    build.onLoad({filter:/\.bin$/,namespace:'file'},({path})=>{
      if(!embedded(path))return
      return {loader:'js',resolveDir:assets,contents:`
        import packed from 'art:gzip'
        import {unpack} from '../inflate.js'
        export default async()=>unpack(packed)
      `}
    })
    build.onResolve({filter:/^art:gzip$/,namespace:'file'},({importer})=>{
      if(embedded(importer))return {path:importer,namespace:'art-gzip'}
    })
    build.onLoad({filter:/\.bin$/,namespace:'art-gzip'},async({path})=>{
      const bytes=await readFile(path)
      // Walk backwards so each subtraction reads its original predecessor.
      storageStreams(bytes,(view,start,end,stride)=>{
        for(let i=end-2;i>=start+stride;i-=2)
          view.setUint16(i,view.getUint16(i,true)-view.getUint16(i-stride,true),true)
      })
      return {loader:'binary',contents:gzipSync(bytes,{level:9}),watchFiles:[path]}
    })
  }
}
