// Capture material inputs on the game mesh. Cycles is the only renderer
// of the finished still. Pass --steps 0 for geometry-only light bakes.
import {once} from 'node:events'
import {mkdir,writeFile} from 'node:fs/promises'
import {createWriteStream} from 'node:fs'
import {createServer} from 'node:http'
import {join,resolve} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {names} from '../../../web/visuals/stills.js'
import {arenaById} from '../../../web/arenas/catalog.js'

const {values}=parseArgs({options:{
  out:{type:'string'},kit:{type:'string',default:'gym'},model:{type:'string',default:'both'},
  poses:{type:'string',default:'standing'},steps:{type:'string',default:'10'}
}})
if(!values.out)throw Error('Give a directory with --out')
const {kit,model}=values
const step=Number(values.steps)
assert.ok(Number.isInteger(step)&&step>=0&&step<=32)
assert.equal(arenaById(kit).id,kit)
const poses=values.poses==='all'?Object.keys(names):values.poses.split(',')
for(const pose of poses)assert.ok(Object.hasOwn(names,pose))
const models=model==='both'?['male','female']:[model]
for(const who of models)assert.ok(['male','female'].includes(who))

const {outputFiles}=await build({
  entryPoints:[fileURLToPath(new URL('./plates.js',import.meta.url))],bundle:true,platform:'browser',
  target:'es2021',define:{__FILM_CAST__:'true'},write:false,loader:{'.png':'dataurl','.webp':'dataurl','.bin':'binary','.obj':'text'}
})
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-gpu',...process.platform==='darwin'?['--use-angle=metal']:[]]})
// Stream intermediate float buffers directly to the scratch directory.
// The sole writer is our own isolated page on an ephemeral loopback port.
let origin,directory
const server=createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/'){
    res.writeHead(200,{'Content-Type':'text/html'})
    return res.end('<!doctype html><link rel="icon" href="data:,"><title>Tramped surface export</title>')
  }
  if(!directory||req.headers.origin!==origin||req.method!=='POST'||!/^\/\d+\.(mesh|layers|edge)$/.test(req.url)){
    res.writeHead(403)
    return res.end()
  }
  try{
    await pipeline(req,createWriteStream(join(directory,req.url.slice(1))))
    res.writeHead(204)
  }catch(e){
    console.error(e)
    res.writeHead(500)
  }
  res.end()
})
try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  origin='http://127.0.0.1:'+server.address().port
  for(const who of models){
    const page=await browser.newPage()
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{
      if(m.type()==='error'||/INVALID_OPERATION|INVALID_FRAMEBUFFER/.test(m.text())){
        errors.push(m.text())
        console.error(m.text().slice(0,3000))
      }
    })
    await page.goto(origin)
    await page.addScriptTag({content:outputFiles[0].text})
    await page.evaluate(([who,kit])=>window.prepare(who,kit),[who,kit])
    for(const pose of poses){
      directory=resolve(values.out,who,pose)
      await mkdir(directory,{recursive:true})
      const info=await page.evaluate(([pose,step])=>window.capture(pose,step),[pose,step])
      assert.equal(errors.length,0,errors[0])
      assert.deepEqual(info.parts.map(s=>s.part),step?['body','hair','wisps']:['body','hair'])
      const [body]=info.parts
      assert.ok(body.id===0&&body.count>0&&body.faces===2*body.count-4,'Expected one continuous body')
      await writeFile(join(directory,'figure.json'),JSON.stringify(info,null,2)+'\n')
      console.log(who,pose,info.parts.reduce((a,b)=>a+b.count,0),'vertices',info.parts.length,'pieces')
      directory=undefined
    }
    await page.close()
  }
}finally{
  await browser.close()
  server.close()
}
