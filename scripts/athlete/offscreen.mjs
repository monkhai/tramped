import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'

export async function renderer(module,draw,{alias,define}={}){
  const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
  const bundle=await build({
    entryPoints:[fileURLToPath(new URL('../../web/'+module,import.meta.url))],
    bundle:true,alias,define,write:false,minify:true,loader:{'.png':'dataurl','.webp':'dataurl','.obj':'text','.bin':'binary'},format:'iife'
  })
  const device=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==='darwin'?['--enable-gpu','--use-angle=metal']:['--enable-unsafe-swiftshader']})
  try {
    const host=await device.newPage()
    const errors=[]
    host.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(-2200))})
    host.on('pageerror',err=>errors.push(err.message))
    await host.addScriptTag({content:bundle.outputFiles[0].text})
    const invoke=async(method,...args)=>{
      const value=await host.evaluate(([method,args])=>window.renderStudy[method](...args),[method,args])
      if(errors.length)throw Error(errors.join('\n'))
      return value
    }
    return await draw(invoke)
  }finally{await device.close()}
}

export function movie(input,output,fps=30,total=360){
  execFileSync('ffmpeg',['-nostdin','-y','-loglevel','error','-framerate',String(fps),'-start_number','0',
    '-i',input,'-frames:v',String(total),'-c:v','libx264','-crf',input.endsWith('.jpg')?'21':'16','-preset','fast','-pix_fmt','yuv420p',
    '-movflags','+faststart','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
    '-vf','scale=in_range=pc:out_range=tv:out_color_matrix=bt709',output])
  const frames=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
    'stream=nb_frames','-of','default=nw=1:nk=1',output],{encoding:'utf8'}).trim()
  if(Number(frames)!==total)throw Error('Incomplete encode of '+output)
}
