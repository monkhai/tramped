import {roomType} from './format.js'

// A plate and its mesh are a pair. Only publish complete pairs and let a
// failed switch retry. Events sharing an interior share one transfer.
export function roomLibrary(plate,mesh){
  const images={seats:{}},pending=new Map()
  function load(type){
    if(images[type])return
    if(!pending.has(type)){
      const ready=Promise.all([plate(type),mesh(type)]).then(([image,geometry])=>{
        images[type]=image
        if(type==='gym')images.gear=geometry
        else images.seats[type]=geometry
      }).finally(()=>pending.delete(type))
      pending.set(type,ready)
    }
    return pending.get(type)
  }
  return {images,load,prepareRoom:entry=>load(roomType(entry))}
}
