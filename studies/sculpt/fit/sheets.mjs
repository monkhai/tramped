import {readFileSync} from 'node:fs'
import {PNG} from 'pngjs'
import registration from '../../../web/visuals/registration.json' with {type:'json'}

// Use the very same crop and handedness as the comparison pane. Paper is
// warm, the socks cool and the highlights can be brighter than either.
export function sheet(name){
  const {width,height,data}=PNG.sync.read(readFileSync(
    new URL('../../../design/reference-turns/'+name+'.png',import.meta.url)))
  const {rects,size}=registration[name]
  if(width!==size[0]||height!==size[1])throw Error('Update the registration for '+name)
  return rects.map(([x0,y0,w,h])=>{
    const mask=new Uint8Array(w*h)
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=4*((y+y0)*width+x+x0)
      const r=data[j],g=data[j+1],b=data[j+2]
      mask[y*w+x]=+(r<=226||g<=218||b<=203||r<=b)
    }
    return {mask,w,h}
  })
}
