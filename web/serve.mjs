import {createServer} from 'node:http'
import {readFile,access} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {siteFiles} from './home/site.mjs'

const game=new URL('index.html',import.meta.url)
const study=new URL('turntable.html',import.meta.url)
const routes=new Map([['/',game],['/index.html',game],['/turntable.html',study]])
const events=[['dmt','Double Mini'],['diving','Diving']]
for(const [slug] of events){
  const page=new URL(slug+'/index.html',import.meta.url)
  for(const suffix of ['','/','/index.html'])routes.set('/'+slug+suffix,page)
}

const siteRoutes=new Map(siteFiles.map(name=>['/'+name,new URL('../dist/'+name,import.meta.url)]))
siteRoutes.set('/',siteRoutes.get('/index.html'))
for(const [slug] of events){
  const page=siteRoutes.get('/'+slug+'/index.html')
  for(const suffix of ['','/'])siteRoutes.set('/'+slug+suffix,page)
}
const mime={css:'text/css',js:'text/javascript',svg:'image/svg+xml',webp:'image/webp',jpg:'image/jpeg'}

export function gameServer({site=false}={}){
  const files=site?siteRoutes:routes
  return createServer(async (request,response)=>{
    const path=request.url.split('?')[0]
    const end=code=>{response.writeHead(code);response.end()}
    if(!['GET','HEAD'].includes(request.method))return end(405)
    if(path==='/favicon.ico')return end(204)
    const target=files.get(path)
    if(!target)return end(404)
    try{
      const page=await readFile(target)
      response.writeHead(200,{'Content-Type':mime[path.split('.').at(-1)]??'text/html; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Content-Length':page.length})
      response.end(request.method==='HEAD'?undefined:page)
    }catch{end(503)}
  })
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const site=process.argv.includes('--site')
  await Promise.all((site?[...siteRoutes.values()]:[game,study]).map(file=>access(file)))
  const port=Number(process.env.PORT??5280)
  const server=gameServer({site})
  server.listen(port,'127.0.0.1',async()=>{
    const origin='http://127.0.0.1:'+server.address().port
    if(site)return console.log('Tramped preview at '+origin+'/')
    console.log('Free Play at '+origin+'/')
    for(const [slug,label] of events){
      const route='/'+slug+'/'
      const built=await access(routes.get(route)).then(()=>true,()=>false)
      console.log(label+' at '+origin+route+(built?'':' (build first with npm run '+slug+')'))
    }
    console.log('Athlete study at '+origin+'/turntable.html?pose=seat')
  })
}
