import {sample} from './motion.js'
import {keyFrames} from './clips.js'
import {limits} from '../pose/poses.js'

// The graph and the filmstrip share the timeline's frame coordinates.
// Draw the exact interpolation used to pose the rig, including custom keys.
export function shoulderCurve(canvas){
  const ctx=canvas.getContext('2d')
  let scale,top,left,step,points=[],lastClip,curve
  function draw(clip,frame,angle,dragging){
    if(canvas.hidden)return
    const {width,height}=canvas.getBoundingClientRect()
    if(!width||!height)return
    const ratio=Math.min(2,window.devicePixelRatio||1)
    const w=Math.round(width*ratio),h=Math.round(height*ratio)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,width,height)
    left=(width-canvas.parentElement.getBoundingClientRect().width)/2
    step=(width-2*left)/clip.frames
    // Clips are immutable. Sampling a long, fully keyed motion every time
    // the playhead advances would waste most of the frame budget.
    if(lastClip!==clip){
      const times=keyFrames(clip)
      const angles=times.map(f=>clip.keys[f].shoulder)
      const samples=Array.from({length:4*clip.frames+1},(_,i)=>sample(clip,i/4).shoulder)
      curve={times,angles,samples}
      lastClip=clip
    }
    const {times,angles,samples}=curve
    if(!dragging||!scale){
      top=Math.max(180,...angles)
      scale=(height-22)/(top-Math.min(0,...angles))
    }
    const x=f=>left+step*f
    const y=v=>11+(top-v)*scale
    ctx.lineWidth=1
    ctx.textAlign='right'
    ctx.textBaseline='middle'
    ctx.font='10px -apple-system, sans-serif'
    for(const ref of [0,90,180]){
      ctx.fillStyle='#68707b'
      ctx.fillText(ref+'°',left-9,y(ref))
      ctx.fillStyle='#e2e3e3'
      ctx.fillRect(left,y(ref),width-left*2,1)
    }
    ctx.beginPath()
    samples.forEach((v,i)=>ctx.lineTo(x(i/4),y(v)))
    ctx.lineWidth=2
    ctx.strokeStyle='#34465c'
    ctx.stroke()
    const dot=(f,v,r,fill)=>{
      ctx.beginPath()
      ctx.arc(x(f),y(v),r,0,2*Math.PI)
      ctx.fillStyle=fill;ctx.fill()
      ctx.strokeStyle='white';ctx.lineWidth=1.3;ctx.stroke()
    }
    points=times.map(f=>{
      const value=clip.keys[f].shoulder
      dot(f,value,Math.min(4,step*.35),'#34465c')
      return {f,value,x:x(f),y:y(value)}
    })
    if(!clip.keys[frame])points.push({f:frame,value:angle,x:x(frame),y:y(angle)})
    dot(frame,angle,5,'#e65825')
  }
  function hit(e){
    const box=canvas.getBoundingClientRect()
    const x=e.clientX-box.left,y=e.clientY-box.top
    let closest=null,distance=11
    for(const p of points){
      const d=Math.hypot(p.x-x,p.y-y)
      if(d<distance){closest=p;distance=d}
    }
    return closest
  }
  function angle(start,dy){
    const [min,max]=limits.shoulder
    return Math.max(min,Math.min(max,Math.round((start-dy/scale)*10)/10))
  }
  canvas.onpointermove=e=>{canvas.style.cursor=hit(e)?'ns-resize':'ew-resize'}
  return {draw,hit,angle}
}
