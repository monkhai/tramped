import {createServer} from 'node:http'
import {readFile,access} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const game=new URL('index.html',import.meta.url)
const study=new URL('turntable.html',import.meta.url)
const routes=new Map([['/',game],['/index.html',game],['/turntable.html',study]])
const events=[['dmt','Double Mini'],['tumbling','Power Tumbling']]
for(const [slug] of events){
  const page=new URL(slug+'/index.html',import.meta.url)
  for(const suffix of ['','/','/index.html'])routes.set('/'+slug+suffix,page)
}

export function gameServer(){
  return createServer(async (request,response)=>{
    const path=request.url.split('?')[0]
    const end=code=>{response.writeHead(code);response.end()}
    if(!['GET','HEAD'].includes(request.method))return end(405)
    if(path==='/favicon.ico')return end(204)
    const target=routes.get(path)
    if(!target)return end(404)
    try{
      const page=await readFile(target)
      response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Content-Length':page.length})
      response.end(request.method==='HEAD'?undefined:page)
    }catch{end(503)}
  })
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  await Promise.all([access(game),access(study)])
  const port=Number(process.env.PORT??5280)
  const server=gameServer()
  server.listen(port,'127.0.0.1',async()=>{
    const origin='http://127.0.0.1:'+server.address().port
    console.log('Free Play at '+origin+'/?start=1&feel=spring&bed=return&stats=max')
    for(const [slug,label] of events){
      const route='/'+slug+'/'
      const built=await access(routes.get(route)).then(()=>true,()=>false)
      console.log(label+' at '+origin+route+(built?'':' (build first with npm run '+slug+')'))
    }
    console.log('Athlete study at '+origin+'/turntable.html?pose=seat')
  })
}
