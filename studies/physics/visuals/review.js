import {turntable,names} from './turntable.js'
import registry from './registration.json' with {type:'json'}

function canvas(w,h){
  const result=document.createElement('canvas')
  result.width=w;result.height=h
  return result
}
async function decode(data){
  const img=new Image()
  img.src='data:image/png;base64,'+data
  await img.decode()
  return img
}

// Measure each visible silhouette independently. Use one uniform scale,
// with no change to aspect ratio, limb lengths, lighting or image detail.
function bounds(image){
  const {width:w,height:h}=image
  const ctx=canvas(w,h).getContext('2d')
  ctx.drawImage(image,0,0)
  const pixels=ctx.getImageData(0,0,w,h).data
  let l=w,r=0,t=h,b=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(x+y*w)*4
    if(Math.abs(pixels[i]-pixels[0])+Math.abs(pixels[i+1]-pixels[1])+Math.abs(pixels[i+2]-pixels[2])<25)continue
    l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y)
  }
  return [l,t,r+1-l,b+1-t]
}
// For the film the 3D camera moves while the drawing stays still. Lock
// the framing for each arc so no automatic zoom can hide a shape change.
function matchScene(name,from,to,reference,index,count){
  const wide=['pike','seat','front','back'].includes(name)
  const upper=name==='twist'
  const [width,height]=wide?[1520,1024]:upper?[1192,2640]:[996,1600]
  const cw=wide?1080:540,ch=wide?501:1002
  const card=canvas(1080,1080),ctx=card.getContext('2d',{alpha:false})
  ctx.imageSmoothingQuality='high'
  ctx.textBaseline='middle'
  ctx.fillStyle='#172942'
  ctx.fillRect(0,0,1080,78)
  ctx.font='600 38px -apple-system, Helvetica, sans-serif'
  ctx.fillStyle='#fffaf6'
  ctx.fillText(names[name],32,40)
  ctx.textAlign='right'
  ctx.font='500 30px -apple-system, Helvetica, sans-serif'
  ctx.fillStyle='#efcfaa'
  ctx.fillText(String(index).padStart(2,'0')+'  /  '+count,1048,40)
  ctx.textAlign='center'
  const ref=registry[name].rects[to/45]
  const frames=[0,.25,.5,.75,1].map(t=>bounds(rig.draw(name,from+(to-from)*t,width,height)))
  const [,top,,size]=frames.at(-1)
  const extent=Math.max(...frames.map(([x,,w])=>Math.max(width-2*x,2*(x+w)-width)))
  const scale=Math.min((ch-106)/(upper?.465:1),(cw-52)*ref[3]/ref[2],(cw-44)*size/extent)
  const panel=(model,img,angle,[sx,sy,sw,sh])=>{
    const x=model||wide?0:cw,y=78+(model||!wide?0:ch),f=scale/sh
    const pad=upper?12:(ch-68-scale)/2
    ctx.save()
    ctx.beginPath();ctx.rect(x,y,cw,ch);ctx.clip()
    ctx.drawImage(img,0,0,1,1,x,y,cw,ch)
    ctx.drawImage(img,sx-2,sy-2,sw+4,sh+4,x+cw/2-(sw+4)*f/2,y+68+pad-2*f,(sw+4)*f,(sh+4)*f)
    ctx.fillStyle=model?'#203760':'#655b54'
    ctx.font='600 34px -apple-system, Helvetica, sans-serif'
    ctx.fillText((model?'3D model':'Reference art')+'   ·   '+((Math.round(angle)%360+360)%360)+'°',x+cw/2,y+41)
    ctx.restore()
  }
  panel(false,reference,to,ref)
  return angle=>{
    panel(true,rig.draw(name,angle,width,height),angle,[0,top,width,size])
    ctx.fillStyle='#e2d6c9'
    if(wide)ctx.fillRect(0,578,1080,2)
    else ctx.fillRect(539,78,2,1002)
    return card.toDataURL('image/jpeg',.976).split(',')[1]
  }
}
let rig,match
window.renderStudy={
  async start(){rig=await turntable(canvas(1,1),true)},
  async startMatch(name,from,to,art,index,count){match=matchScene(name,from,to,await decode(art),index,count)},
  matchFrame(angle){return match(angle)},
  motionLabel(label,skill){
    const bar=canvas(960,64),ctx=bar.getContext('2d',{alpha:false})
    ctx.fillStyle='#172942'
    ctx.fillRect(0,0,960,64)
    ctx.textBaseline='middle'
    ctx.font='600 34px -apple-system, Helvetica, sans-serif'
    ctx.fillStyle='#fffaf6'
    ctx.fillText(label,26,33)
    ctx.textAlign='right'
    ctx.font='500 30px -apple-system, Helvetica, sans-serif'
    ctx.fillStyle='#efcfaa'
    ctx.fillText(skill,934,33)
    return bar.toDataURL('image/png').split(',')[1]
  },
  async panel(name,angle,area,prior,art){
    const upper=area==='upper'
    const tall=upper||['standing','straight','takeoff'].includes(name)
    const wide=['pike','front','back'].includes(name)
    const [cw,ch]=upper?[526,732]:tall?[452,1170]:wide?[812,393]:name==='seat'?[680,582]:[518,780]
    const shot=rig.draw(name,angle,tall?1096:1772,tall?2500:1664)
    const reference=await decode(art)
    const cells=[
      ['Updated 3D',shot,bounds(shot)],
      ['Reference art',reference,registry[name].rects[angle/45]]
    ]
    if(prior){
      const original=await decode(prior)
      cells.unshift(['Earlier 3D',original,bounds(original)])
    }
    const h=ch+84,w=cw*cells.length,card=canvas(w,h)
    const ctx=card.getContext('2d',{alpha:false})
    ctx.imageSmoothingQuality='high'
    ctx.fillStyle='#fffaf4'
    ctx.fillRect(0,0,w,h)
    ctx.textBaseline='middle'
    ctx.textAlign='center'
    const scale=Math.min(...cells.map(([,img,[x,y,a,b]])=>Math.min((cw-48)*b/a,(ch-56)/(upper?.471:1))))
    for(const [index,[label,img,[sx,sy,sw,sh]]] of cells.entries()){
      const factor=scale/sh,left=index*cw,mid=left+cw/2
      const start=upper?24:(ch-scale)/2
      ctx.save()
      ctx.beginPath();ctx.rect(left,0,cw,ch);ctx.clip()
      ctx.drawImage(img,0,0,1,1,left,0,cw,ch)
      ctx.drawImage(img,sx-3,sy-3,sw+6,sh+6,mid-(sw+6)*factor/2,start-3*factor,(sw+6)*factor,(sh+6)*factor)
      ctx.restore()
      if(index){
        ctx.fillStyle='#dfd4c9'
        ctx.fillRect(left,0,1,ch)
      }
      ctx.fillStyle=img===shot?'#203760':'#645b55'
      ctx.font='600 26px -apple-system, Helvetica, sans-serif'
      ctx.fillText(label,mid,ch+30)
      ctx.font='18px -apple-system, Helvetica, sans-serif'
      ctx.fillStyle='#776c65'
      ctx.fillText(names[name]+'  ·  '+angle+'°',mid,ch+58)
    }
    return card.toDataURL('image/png').split(',')[1]
  }
}
