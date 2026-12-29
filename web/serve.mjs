import {createServer} from 'node:http'
import {readFile,access} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {gameAsset,siteFiles} from './home/site.mjs'
import {liveDatabase} from '../server/db.js'
import {handler} from '../server/handler.js'
import {iosHandler} from '../server/ios.js'
import {attachLive} from '../server/live.js'
import {leaderboardEnabled} from '../server/leaderboard-flag.js'
import {featureHandler} from '../api/features.js'

const game=new URL('index.html',import.meta.url)
const study=new URL('turntable.html',import.meta.url)
const routes=new Map([['/',game],['/index.html',game],['/turntable.html',study]])
const events=[['dmt','Double Mini']]
for(const [slug] of events){
  const page=new URL(slug+'/index.html',import.meta.url)
  for(const suffix of ['','/','/index.html'])routes.set('/'+slug+suffix,page)
}

const siteRoutes=new Map(siteFiles.map(name=>['/'+name,new URL('../dist/'+name,import.meta.url)]))
siteRoutes.set('/',siteRoutes.get('/index.html'))
for(const route of ['/dmt','/dmt/'])siteRoutes.set(route,siteRoutes.get('/dmt/index.html'))
const mime={css:'text/css',js:'text/javascript',svg:'image/svg+xml',webp:'image/webp',jpg:'image/jpeg',
  png:'image/png',bin:'application/octet-stream'}

export function gameServer({site=false,db=site?liveDatabase():null,
  enabled=()=>process.env.TRAMPED_LOCAL_BOARD==='1' || leaderboardEnabled()}={}){
  const files=site?siteRoutes:routes
  const api=handler(db,enabled)
  const ios=iosHandler(db,enabled)
  const features=featureHandler(enabled)
  const server=createServer(async (request,response)=>{
    const path=request.url.split('?')[0]
    const end=code=>{response.writeHead(code);response.end()}
    if(site&&path==='/api/leaderboard')return api(request,response)
    if(site&&path==='/api/ios')return ios(request,response)
    if(site&&path==='/api/features')return features(request,response)
    if(site&&path==='/api/ranked')return end(await enabled()?426:404)
    if(!['GET','HEAD'].includes(request.method))return end(405)
    if(site&&path==='/dmt/touch.html'){
      response.writeHead(308,{Location:'/dmt/'+request.url.slice(path.length)})
      return response.end()
    }
    if(path==='/favicon.ico')return end(204)
    const hashed=site && path.startsWith('/game/') && gameAsset.test(path.slice(6))
    const versioned=site && /^\/(?:assets\/|arenas\/|(?:home|return)\.css$)/.test(path) &&
      /\?v=[a-f0-9]{16}$/.test(request.url)
    const target=hashed?new URL('../dist'+path,import.meta.url):files.get(path)
    if(!target)return end(404)
    try{
      const page=await readFile(target)
      response.writeHead(200,{'Content-Type':mime[path.split('.').at(-1)]??'text/html; charset=utf-8',
        'Cache-Control':hashed||versioned?'public, max-age=31536000, immutable':'no-store',
        'X-Content-Type-Options':'nosniff','Content-Length':page.length})
      response.end(request.method==='HEAD'?undefined:page)
    }catch{end(hashed?404:503)}
  })
  if(site)attachLive(server,db,enabled)
  return server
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
