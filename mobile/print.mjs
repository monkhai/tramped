// Keep lettering, fabric and crystal masks lossless. Use the WebP library
// already installed with the project, including on a clean build machine.
import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs'

const options={lossless:true,effort:5}
const dir='.expo/prints'
mkdirSync(dir,{recursive:true})
export async function printBytes(canvas){
  const {width,height}=canvas,raw={width,height,channels:4}
  const rgba=canvas.getContext('2d').getImageData(0,0,width,height).data
  const key=createHash('sha256').update(JSON.stringify([raw,sharp.versions.webp,options])).update(rgba).digest('hex')
  const path=dir+'/'+key+'.webp'
  try{return readFileSync(path)}catch(error){if(error.code!=='ENOENT')throw error}
  const bytes=await sharp(rgba,{raw}).webp(options).toBuffer()
  if(bytes.toString('ascii',12,16)!=='VP8L')throw Error('Expected a lossless WebP panel')
  const temp=path+'.'+process.pid
  writeFileSync(temp,bytes)
  renameSync(temp,path)
  return bytes
}
