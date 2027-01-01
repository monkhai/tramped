import {MathUtils} from 'three'
import {angles} from '../../web/visuals/stills.js'

const {lerp,degToRad}=MathUtils

// Use the same orthographic scale for a painted pose, a live mesh and
// a paused frame. The locked framing depends only on the view, never
// on whether the gymnast is fully stretched or folded into the tuck.
export function framing({x0,x1,y0,y1},{width,height,angle,zoom=1,panX=0,panY=0,locked=0}){
  const aspect=width/height
  const full=lerp(Math.max(y1-y0,(x1-x0)/aspect),Math.max(2.47,1.82/aspect),+locked)
  const h=full/.88/zoom,w=aspect*h
  const x=lerp((x1+x0)/2,.13*Math.cos(degToRad(angle)),+locked)-w*panX
  const y=lerp((y1+y0)/2,.11,+locked)+h*panY
  return {w,h,x,y,rect:{
    width:(x1-x0)/w*width,height:(y1-y0)/h*height,
    x:width*(.5+((x1+x0)/2-x)/w),y:height*(.5-((y1+y0)/2-y)/h)
  }}
}

// At build time record the extents of each saved model, not of the
// changing live frame. A fixed reference must stay put while scrubbing.
export function extents(xyz){
  return angles.map(angle=>{
    const c=Math.cos(degToRad(angle)),s=Math.sin(degToRad(angle))
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for(let i=0;i<xyz.length;i+=3){
      const x=xyz[i]*c-xyz[i+2]*s,y=xyz[i+1]
      x0=Math.min(x0,x);x1=Math.max(x1,x)
      y0=Math.min(y0,y);y1=Math.max(y1,y)
    }
    return {x0,x1,y0,y1}
  })
}
