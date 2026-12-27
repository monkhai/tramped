// Pack the CC0 HM08 anatomy from pose/assets/SOURCES.md. The desktop
// renderer needs the shape and quad indices, but none of the OBJ UVs.
import {readFile,writeFile} from 'node:fs/promises'
import {createCanvas,loadImage} from '@napi-rs/canvas'

const points=[],quads=[]
for(const name of ['head','eyes']){
  const obj=await readFile(new URL('../../pose/assets/'+name+'.obj',import.meta.url),'utf8')
  const base=points.length/3
  for(const line of obj.split('\n')){
    if(line.startsWith('v ')){
      const [x,y,z]=line.trim().split(/\s+/).slice(1).map(Number)
      // Units of 10 microns with the origin at eye level.
      for(const v of [x,y-8,z])points.push(Math.round(v*10000))
    }else if(line.startsWith('f ')){
      const quad=line.trim().split(/\s+/).slice(1).map(v=>base+parseInt(v,10)-1)
      if(quad.length!==4||quad.some(i=>i<base||i>=points.length/3))throw Error('Expected indexed quads')
      quads.push(...quad)
    }
  }
}
const bytes=Buffer.alloc(2*(1+points.length+quads.length))
bytes.writeUInt16LE(points.length/3)
let offset=2
for(const v of points)offset=bytes.writeInt16LE(v,offset)
for(const i of quads)offset=bytes.writeUInt16LE(i,offset)
await writeFile(new URL('../../web/visuals/head.bin',import.meta.url),bytes)

// Keep the front and profile in one texture, including the reference
// curls above the ear. No portrait or source OBJ is fetched during play.
const source=await loadImage(await readFile(new URL('../../pose/assets/face-card.png',import.meta.url)))
const atlas=createCanvas(1344,672)
atlas.getContext('2d').drawImage(source,0,0,atlas.width,atlas.height)
await writeFile(new URL('../../web/visuals/portrait.webp',import.meta.url),await atlas.encode('webp',87))
