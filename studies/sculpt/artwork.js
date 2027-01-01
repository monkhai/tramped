import {angles} from '../../web/visuals/stills.js'
import registration from '../../web/visuals/registration.json' with {type:'json'}
import tuck from '../../design/reference-turns/tuck.png'
import pike from '../../design/reference-turns/pike.png'
import straight from '../../design/reference-turns/straight.png'
import twist from '../../design/reference-turns/twist.png'
import takeoff from '../../design/reference-turns/takeoff.png'
import front from '../../design/reference-turns/front.png'
import back from '../../design/reference-turns/back.png'
import seat from '../../design/reference-turns/seat.png'
import standing from '../../design/reference-turns/standing.png'

const art={tuck,pike,straight,twist,takeoff,front,back,seat,standing}
export const sheets=Object.keys(art)
export const nearest=angle=>angles[(Math.round(angle/45)%8+8)%8]

const images={}
export async function loadPaintings(){
  await Promise.all(sheets.map(async name=>{
    const img=new Image()
    img.src=art[name]
    await img.decode()
    // Key the paper once at source resolution. This keeps the overlay
    // and thumbnails clear without reading the live canvas on every drag.
    const cutout=document.createElement('canvas')
    cutout.width=img.naturalWidth
    cutout.height=img.naturalHeight
    const ctx=cutout.getContext('2d')
    ctx.drawImage(img,0,0)
    const pixels=ctx.getImageData(0,0,cutout.width,cutout.height)
    const p=pixels.data
    for(let i=0;i<p.length;i+=4){
      const delta=Math.max(250-p[i],242-p[i+1],232-p[i+2],3*(p[i+2]-p[i]+9))
      p[i+3]*=Math.min(1,Math.max(0,(delta-6)/17))
    }
    ctx.putImageData(pixels,0,0)
    images[name]=cutout
  }))
}

// Every view comes from the original sheet. Use the established crop
// table, including the reversed rear diagonals in the tuck sheet. Never
// warp, mirror or interpolate paintings to fill missing camera angles.
export function paint(canvas,name,angle,{zoom=1,panX=0,panY=0,padding=.88,rect}={}){
  const ctx=canvas.getContext('2d')
  const [x,y,w,h]=registration[name].rects[nearest(angle)/45]
  const scale=rect?Math.max(rect.width,rect.height)/Math.max(w,h):Math.min(canvas.width/w,canvas.height/h)*zoom*padding
  const cx=rect?.x??canvas.width*(.5+panX),cy=rect?.y??canvas.height*(.5+panY)
  ctx.clearRect(0,0,canvas.width,canvas.height)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(images[name],x-2,y-2,w+4,h+4,cx-(w/2+2)*scale,cy-(h/2+2)*scale,(w+4)*scale,(h+4)*scale)
}
