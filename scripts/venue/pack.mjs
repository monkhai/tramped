// node scripts/venue/pack.mjs <bake directory> [asset directory] [--arenas | --hall=timber]
// Each interior gets one mipmapped atlas. The floor draws at full
// resolution in a separate pass, including the camera-dependent gloss.
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {scatter} from './scatter.mjs'
import {floorAtlas,hallAtlas,interiors,training,championship} from '../../web/film/format.js'
import {splitLighting} from '../../web/film/irradiance.js'

const arenasOnly=process.argv.includes('--arenas')
const only=process.argv.slice(2).find(arg=>arg.startsWith('--hall='))?.slice(7)
if(only!==undefined&&(arenasOnly||!interiors.includes(only)||only==='gym')){
  throw Error('Choose one competition hall, or --arenas for all three')
}
const args=process.argv.slice(2).filter(arg=>arg!=='--arenas'&&!arg.startsWith('--hall='))
const root=resolve(args[0]??'.')
const dest=resolve(args[1]??fileURLToPath(new URL('../../web/film/assets/',import.meta.url)))
await mkdir(dest,{recursive:true})

async function save(canvas,name,quality){
  const bytes=await canvas.encode('webp',quality)
  await writeFile(join(dest,name+'.webp'),bytes)
  console.log(name,canvas.width,canvas.height,bytes.length)
}

// Extend the perimeter before the GPU generates mipmaps. Wrap wood
// veneer instead, including its four corners, to meet the next plank.
function tile(context,rect,image,wrap=false,expose,face){
  const [x,y,w,h]=rect,p=16
  context.imageSmoothingQuality='high'
  context.drawImage(image,x,y,w,h)
  expose?.(context,rect,face)
  const columns=wrap?[[x+w-p,p,x-p,p],[x,w,x,w],[x,p,x+w,p]]:
    [[x,1,x-p,p],[x,w,x,w],[x+w-1,1,x+w,p]]
  const rows=wrap?[[y+h-p,p,y-p,p],[y,h,y,h],[y,p,y+h,p]]:
    [[y,1,y-p,p],[y,h,y,h],[y+h-1,1,y+h,p]]
  context.imageSmoothingEnabled=false
  for(const [a,b,c,d] of columns)for(const [u,v,s,t] of rows){
    if(c!==x||s!==y)context.drawImage(context.canvas,a,u,b,v,c,s,d,t)
  }
  context.imageSmoothingEnabled=true
}

async function hall(name){
  const atlas=createCanvas(hallAtlas.width,hallAtlas.height),ctx=atlas.getContext('2d')
  const gym=name==='gym'
  const expose=scatter(await readFile(join(root,name,'glare.bin')),
    gym?training:championship,gym?.16:1)
  for(const face of ['front','left','right','vault']){
    const image=await loadImage(join(root,name,face+'.png'))
    tile(ctx,hallAtlas[face],image,false,expose,face)
  }
  await save(atlas,name,gym?93:90)
}

async function occlusion(room){
  const data=await readFile(join(root,room,'contact.rgb'))
  const step=Math.sqrt(data.length/(10*8*3))
  if(!Number.isInteger(step))throw Error('Expected a 10 m × 8 m shadow patch')
  const canvas=createCanvas(10*step,8*step),ctx=canvas.getContext('2d')
  const rgba=ctx.createImageData(canvas.width,canvas.height)
  const linear=Uint8Array.from({length:256},(_,i)=>{
    const x=i/255
    return Math.round(255*(x<=.0031308?x*12.92:1.055*x**(1/2.4)-.055))
  })
  for(let i=0,k=0;i<data.length;i+=3){
    rgba.data[k++]=linear[data[i]]
    rgba.data[k++]=linear[data[i+1]]
    rgba.data[k++]=linear[data[i+2]]
    rgba.data[k++]=255
  }
  ctx.putImageData(rgba,0,0)
  return canvas
}

async function floor(){
  const atlas=createCanvas(floorAtlas.width,floorAtlas.height),ctx=atlas.getContext('2d')
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,atlas.width,atlas.height)
  tile(ctx,floorAtlas.court,await loadImage(join(root,'gym','court.png')))
  tile(ctx,floorAtlas.carpet,await loadImage(join(root,'bowl','court.png')))
  tile(ctx,floorAtlas.frame,await occlusion('gym'))
  tile(ctx,floorAtlas.event,await occlusion('bowl'))
  tile(ctx,floorAtlas.veneer,await loadImage(join(root,'white_maple_veneer_diff_1k.jpg')),true)
  await save(atlas,'floor',96)
}

async function audience(){
  // Leave a solid white strip at v=0 for untextured hardware in the
  // same draw. Each portrait has transparent borders on all four sides.
  const canvas=createCanvas(384,800),ctx=canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(await loadImage(join(root,'bowl','gallery.png')),0,0,384,768)
  ctx.fillStyle='white'
  ctx.fillRect(0,768,384,32)
  await save(canvas,'gallery',90)

  const staff=createCanvas(864,348),c=staff.getContext('2d')
  c.imageSmoothingQuality='high'
  c.drawImage(await loadImage(join(root,'bowl','officials.png')),0,0,864,348)
  await save(staff,'officials',93)
}

const probes=[],fields=[]
// Updating one interior must not change the reflection or diffuse grid
// of the others. Keep their two slices from the previous bake verbatim.
const previous=arenasOnly||only?splitLighting(await readFile(join(dest,'lighting.bin'))):null
for(const name of interiors){
  if(only?name!==only:arenasOnly&&name==='gym'){
    const index=interiors.indexOf(name),stride=previous.field.length/interiors.length
    probes.push(previous.probes[index])
    fields.push(previous.field.subarray(index*stride,(index+1)*stride))
    continue
  }
  await hall(name)
  const probe=await readFile(join(root,name,'light.bin'))
  if(probe.length!==128*64*4)throw Error('Incomplete reflection panorama for '+name)
  probes.push(probe)
  const field=await readFile(join(root,name,'bounce.f16'))
  if(field.length!==11*5*9*4*2)throw Error('Incomplete lighting grid for '+name)
  fields.push(field)
}
await writeFile(join(dest,'lighting.bin'),Buffer.concat([...probes,...fields]))
if(!arenasOnly&&!only){
  await floor()
  await copyFile(join(root,'gym','storage.bin'),join(dest,'storage.bin'))
}
if(!only)await audience()
for(const name of only?[only]:['bowl','drape','timber']){
  await copyFile(join(root,name,'seats.bin'),join(dest,name+'-seats.bin'))
}
