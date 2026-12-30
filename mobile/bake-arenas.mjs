// Use the actual film sets. A hall is shared across meets but the lower
// seating, cameras, lettering, safety equipment and colour belong to a meet.
import {createCanvas,loadImage,Path2D} from '@napi-rs/canvas'
import {readFileSync} from 'node:fs'
import {Color} from 'three'
import {printBytes} from './print.mjs'
import {arenas,gym} from '../web/arenas/catalog.js'
import {badge} from '../web/arenas/art.js'
import {leotardArt} from '../web/arenas/leotards.js'
import {competitionPrint} from '../web/arenas/womens-art.js'
import {women} from '../web/arenas/finals.js'
import {venue} from '../web/film/hall.js'
import {eventFloor} from '../web/film/competition.js'
import {roomType,interiors} from '../web/film/format.js'

export async function bakeArenas(asset,collect){
  const rooms={},catalog=[],sources=new WeakMap()
  const read=name=>readFileSync('../web/film/assets/'+name)
  async function image(name){
    const bytes=read(name+'.webp'),item=await loadImage(bytes)
    sources.set(item,bytes)
    return item
  }
  const images={floor:await image('floor'),skyline:await image('petersburg'),seats:{},
    gallery:{people:await image('gallery'),staff:await image('officials')},gear:new Uint8Array(read('storage.bin'))}
  for(const kind of interiors){
    images[kind]=await image(kind)
    if(kind!=='gym')images.seats[kind]=new Uint8Array(read(kind+'-seats.bin'))
  }
  // Restore the caller's environment even if the art compiler rejects a set.
  const {document,Path2D:original}=globalThis
  globalThis.document={createElement:()=>createCanvas(1,1)}
  globalThis.Path2D=Path2D
  try{
    for(const entry of arenas){
      const {id,city,year,venue:building,series,winner,team}=entry
      const floor=entry===gym?null:eventFloor(entry)
      const room=venue(images,()=>{},floor,'trampoline')
      const kind=roomType(floor)
      // Lower seats have one compact SEA1 prototype file per interior.
      // Placing all the chairs at build time duplicates them for every event.
      let seats
      if(floor){
        const lower=room.getObjectByName('Lower tier')
        lower.removeFromParent()
        seats={kind,bytes:asset.stream(images.seats[kind]),image:asset.artwork(sources.get(images.gallery.people))}
      }
      const objects=await collect(room,sources)
      rooms[id]={objects,seats,interior:interiors.indexOf(kind),pad:new Color(floor?.pad??0xffffff).toArray()}
      const print=async(swatch,female=false)=>{
        const canvas=leotardArt(swatch?createCanvas(512,640):createCanvas(256,320),entry,swatch,female)
        return asset.artwork(swatch?canvas.toBuffer('image/webp',84):await printBytes(canvas))
      }
      const pattern=createCanvas(1536,1024)
      competitionPrint(pattern,entry)
      catalog.push({id,city,year,venue:building,series,winner,team,swatch:await print(true),femaleSwatch:await print(true,true),
        winnerFemale:women[id].finalist,teamFemale:women[id].team,
        fabric:entry===gym?undefined:await print(false),femaleFabric:asset.artwork(await printBytes(pattern)),
        art:entry===gym?undefined:asset.artwork(Buffer.from(badge(entry,'image/webp').split(',')[1],'base64'))})
      room.traverse(o=>{
        o.geometry?.dispose()
        o.material?.dispose()
      })
    }
  }finally{
    if(document)globalThis.document=document
    else delete globalThis.document
    if(original)globalThis.Path2D=original
    else delete globalThis.Path2D
  }
  return {rooms,catalog}
}
