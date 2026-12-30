import {readFile} from 'node:fs/promises'
import {dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {storageStreams} from '../../web/film/inflate.js'

const assets=fileURLToPath(new URL('../../web/film/assets',import.meta.url))
const embedded=path=>dirname(path)===assets&&path.endsWith('.bin')

// Share one lossless encoding between cached URLs and inline pages.
// Only the selected room is inflated. Cast files already carry compressed
// geometry and visibility streams, so keep them out of this loader.
export const embedArtwork={
  name:'embed-artwork',
  setup(build){
    const hosted=build.initialOptions?.loader?.['.bin']==='file'
    build.onLoad({filter:/\.bin$/,namespace:'file'},({path})=>{
      if(!embedded(path))return
      return {loader:'js',resolveDir:assets,contents:`
        import packed from 'art:gzip'
        import {unpack${hosted?'Remote':''}} from '../inflate.js'
        export default async()=>unpack${hosted?'Remote':''}(packed)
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
      return {loader:hosted?'file':'binary',contents:gzipSync(bytes,{level:9}),watchFiles:[path]}
    })
  }
}
