import {createServer} from 'node:http'
import {readFile,access} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const game=new URL('index.html',import.meta.url)
const study=new URL('turntable.html',import.meta.url)
const routes=new Map([['/',game],['/index.html',game],['/turntable.html',study]])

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
  gameServer().listen(port,'127.0.0.1',()=>{
    console.log('Free Play at http://127.0.0.1:'+port+'/?start=1&feel=spring&bed=return&stats=max')
    console.log('Athlete study at http://127.0.0.1:'+port+'/turntable.html?pose=seat')
  })
}
