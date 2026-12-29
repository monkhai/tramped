import {roomType} from './format.js'

// Only publish a room when its plate, furniture and any print are ready.
// A failed switch can retry. Events sharing an interior share the transfer.
export function roomLibrary(plate,mesh,portraits,mural){
  const images={seats:{}},pending=new Map()
  // The two permanent banks and the portable bleachers use the same
  // sheet. Leave it out of a gym-only visit and retry failed requests.
  let gallery
  function load(type){
    if(images[type])return
    if(!pending.has(type)){
      if(type!=='gym'&&portraits)gallery??=portraits().catch(error=>{
        gallery=undefined
        throw error
      })
      const parts=[plate(type),mesh(type),type==='gym'?null:gallery,type==='drape'?mural?.():null]
      const ready=Promise.all(parts).then(([image,geometry,people,skyline])=>{
        images[type]=image
        if(type==='gym')images.gear=geometry
        else{
          images.seats[type]=geometry
          if(people)images.gallery=people
          if(skyline)images.skyline=skyline
        }
      }).finally(()=>pending.delete(type))
      pending.set(type,ready)
    }
    return pending.get(type)
  }
  return {images,load,prepareRoom:entry=>load(roomType(entry))}
}
