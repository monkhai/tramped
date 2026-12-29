// Optional desktop art build. No server, site build or deployment required.
// CHROMIUM_PATH=/path/to/chromium node scripts/venue/stills.mjs <outputDir> [gym birmingham-2023 ...]
import {mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {previews} from '../../web/home/site.mjs'
import {arenas} from '../../web/arenas/catalog.js'
import {savedClips} from '../../transition/saved-clips.mjs'

const sizes={
  landscape:{width:1920,height:960,metres:7.2},
  portrait:{width:828,height:1792,metres:12},
  square:{width:960,height:960,metres:3.6}
}

// One page per sport and layer. Reuse its rig, shader programs and maps,
// and keep both views of a course together before disposing its meshes.
function batches(ids){
  const catalog=new Set(arenas.map(entry=>entry.id))
  const chosen=ids.length?new Set(ids):catalog
  for(const id of chosen)if(!catalog.has(id))throw Error('Unknown venue or kit: '+id)
  const groups=new Map()
  for(const name of previews){
    const match=/^(.+)-(trampoline|dmt)-(landscape|portrait|athlete|female)\.webp$/.exec(name)
    if(!match)throw Error('Unrecognized preview: '+name)
    const [,id,sport,view]=match
    if(!chosen.has(id))continue
    const layer=sizes[view]?'course':view
    const key=sport+'-'+layer
    if(!groups.has(key))groups.set(key,{sport,layer,first:id,files:[]})
    groups.get(key).files.push({id,name,...(sizes[view]??sizes.square)})
  }
  return groups.values()
}

// Check the encoded file, including actual WebP coverage after compression.
// A silent canvas clear or an opaque plate would spoil every combination.
function validator({createCanvas,loadImage}){
  const size=64,ctx=createCanvas(size,size).getContext('2d')
  ctx.imageSmoothingQuality='high'
  return async (url,{name,width,height},cutout)=>{
    const prefix='data:image/webp;base64,'
    if(!url.startsWith(prefix))throw Error('Chromium did not encode WebP for '+name)
    const bytes=Buffer.from(url.slice(prefix.length),'base64')
    const image=await loadImage(bytes)
    if(image.width!==width||image.height!==height)throw Error('Wrong dimensions for '+name)
    ctx.clearRect(0,0,size,size)
    ctx.drawImage(image,0,0,size,size)
    const {data}=ctx.getImageData(0,0,size,size)
    let dark=765,light=0,opaque=0
    let left=size,right=0,top=size,bottom=0
    for(let y=0,k=0;y<size;y++)for(let x=0;x<size;x++,k+=4){
      const alpha=data[k+3]
      if(!cutout&&alpha!==255)throw Error('Transparent course: '+name)
      if(cutout&&alpha){
        left=Math.min(left,x);right=Math.max(right,x)
        top=Math.min(top,y);bottom=Math.max(bottom,y)
      }
      if(alpha<224)continue
      opaque++
      const value=data[k]+data[k+1]+data[k+2]
      dark=Math.min(dark,value)
      light=Math.max(light,value)
    }
    if(opaque<32||light-dark<64)throw Error('Empty or unlit preview: '+name)
    if(cutout){
      const edge=size-1
      if(Math.min(left,top,edge-right,edge-bottom)<3)throw Error('Clipped or opaque cutout: '+name)
      if(Math.max(Math.abs(left+right-edge),Math.abs(top+bottom-edge))>6)
        throw Error('Off-centre cutout: '+name)
    }
    return bytes
  }
}

async function run(output,ids){
  const jobs=batches(ids)
  const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
  const {build}=await import('esbuild')
  const {engineBundle}=await import('../../engine/bundle.mjs')
  const validate=validator(await import('@napi-rs/canvas'))
  const bundle=await build({
    entryPoints:[fileURLToPath(new URL('./stills.js',import.meta.url))],
    platform:'browser',target:'es2021',format:'iife',bundle:true,minify:true,write:false,
    ...engineBundle,loader:{...engineBundle.loader,'.webp':'dataurl'},
    define:{__FILM_CAST__:'true',__CLIPS__:JSON.stringify(await savedClips())}
  })
  const script=bundle.outputFiles[0].text
  await mkdir(output,{recursive:true})
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==='darwin'?['--enable-gpu','--use-angle=metal']:['--enable-unsafe-swiftshader']})
  try{
    for(const {files,...setup} of jobs){
      const page=await browser.newPage({offline:true,deviceScaleFactor:1})
      const errors=[]
      page.on('pageerror',error=>errors.push(error.message))
      page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(-3000))})
      try{
        await page.addScriptTag({content:script})
        await page.evaluate(options=>window.startStills(options),setup)
        for(const file of files){
          const url=await page.evaluate(options=>window.captureStill(options),file)
          if(errors.length)throw Error(file.name+'\n'+errors.join('\n'))
          const bytes=await validate(url,file,setup.layer!=='course')
          await writeFile(join(output,file.name),bytes)
          console.log(file.name,file.width,file.height,bytes.length)
        }
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}

const [output,...ids]=process.argv.slice(2)
if(!output||output==='--help'){
  console.log('Usage: node scripts/venue/stills.mjs <outputDir> [venue ID ...]  (default: all venues and kits)')
  if(!output)process.exitCode=1
}else await run(resolve(output),ids)
