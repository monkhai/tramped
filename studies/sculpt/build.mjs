import {build} from 'esbuild'
import {createServer} from 'node:http'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bake} from './fit/bake.mjs'

const path=name=>fileURLToPath(new URL(name,import.meta.url))
const read=(name,encoding='utf8')=>readFile(path(name),encoding)
const out=path('../../dist/sculpt.html')

if(!process.argv.includes('--serve-only')){
  const {fields,frames,bounds,report}=bake()
  const source=Buffer.concat(fields.map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)))
  const {outputFiles}=await build({
    entryPoints:[path('studio.js')],bundle:true,write:false,minify:true,
    platform:'browser',target:'es2022',format:'iife',
    define:{__CLIPS__:JSON.stringify(await savedClips()),__FRAMES__:JSON.stringify(frames),
      __BOUNDS__:JSON.stringify(bounds),__CAPTURE__:JSON.stringify(process.argv.includes('--capture'))},
    ...engineBundle,
    plugins:[{
      name:'pose-field',
      setup(b){
        b.onResolve({filter:/^sculpt:field$/},()=>({path:'field',namespace:'sculpt'}))
        b.onLoad({filter:/.*/,namespace:'sculpt'},()=>({contents:gzipSync(source),loader:'binary'}))
      }
    }]
  })
  const js=outputFiles[0].text.replaceAll('</script','<\\/script')
  const notices=await Promise.all(['../../node_modules/three/LICENSE','../../pose/assets/LICENSE.ASSETS.md'].map(p=>read(p)))
  const css=await read('studio.css')
  const mark=await read('../../web/home/assets/mark.svg')
  const page=(await read('index.html')).replace('<!-- style -->',()=>'<style>'+css+'</style>')
    .replace('<!-- mark -->',()=>mark)
    .replace('<!-- script -->',()=>'<script>'+js+'</script>')
    .replace('<!-- notices -->',()=>'<!--\n'+notices.join('\n').replaceAll('--','- -')+'\n-->')
  await mkdir(path('../../dist'),{recursive:true})
  await writeFile(out,page)
  await writeFile(path('../../dist/sculpt-fit.json'),JSON.stringify(report,null,2)+'\n')
  console.log('Built dist/sculpt.html and dist/sculpt-fit.json')
}
if(process.argv.includes('--serve')||process.argv.includes('--serve-only')){
  const server=createServer(async(req,res)=>{
    const pathname=req.url.split('?')[0]
    if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end()
    if(!['/','/sculpt.html'].includes(pathname))return res.writeHead(404).end()
    try{
      const page=await readFile(out)
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
      res.end(req.method==='HEAD'?undefined:page)
    }catch{res.writeHead(503).end('Build the athlete study first.')}
  })
  server.listen(Number(process.env.PORT??5281),'127.0.0.1',()=>{
    console.log('Athlete study at http://127.0.0.1:'+server.address().port+'/sculpt.html')
  })
}
