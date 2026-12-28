import {roomType} from './format.js'

// A plate and its mesh are a pair. Only publish complete pairs and let a
// failed switch retry. Events sharing an interior share one transfer.
export function roomLibrary(plate,mesh,portraits){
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
      const ready=Promise.all([plate(type),mesh(type),type==='gym'?null:gallery]).then(([image,geometry,people])=>{
        images[type]=image
        if(type==='gym')images.gear=geometry
        else{
          images.seats[type]=geometry
          if(people)images.gallery=people
        }
      }).finally(()=>pending.delete(type))
      pending.set(type,ready)
    }
    return pending.get(type)
  }
  return {images,load,prepareRoom:entry=>load(roomType(entry))}
}
