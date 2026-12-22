import * as T from 'three'
import {batch,geometry,satin,paint,decal} from '../dmt/materials.js'
import {surface,trackEnd,matEnd} from './motion.js'

const accent='#ffbd49'
function fabric(length,width,base,painter){
  const resolution=length>20?4096:2048
  const map=paint(resolution,512,(c,w,h,random)=>{
    c.fillStyle=base
    c.fillRect(0,0,w,h)
    c.save()
    c.scale(w/length,h/width)
    painter(c)
    c.restore()
    const pixels=c.getImageData(0,0,w,h),a=pixels.data
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const n=(random()-.5)*18+(x%2?1.8:-1.8)+(y%2?1.3:-1.3)
      for(let k=0;k<3;k++)a[i+k]+=n
    }
    c.putImageData(pixels,0,0)
  })
  return satin(0xffffff,{map,roughness:.95})
}
const strip=(c,x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)}
const white='#f0f4fa',ink='#10346d'
function runway(c,kit){
  const line=kit?.stripe??white
  for(const z of [.03,.94])strip(c,0,z,10,.03,line)
  for(let i=1;i<=9;i++){
    for(const z of [.06,.82])strip(c,i,z,.025,.12,line)
  }
  for(let i=0;i<3;i++){
    c.beginPath()
    c.moveTo(6.5+i*.28,.31)
    c.lineTo(6.61+i*.28,.5)
    c.lineTo(6.5+i*.28,.69)
    c.strokeStyle=kit?line:'#a7c8ef'
    c.lineWidth=.044
    c.stroke()
  }
  strip(c,9.90,0,.1,1,line)
}
function carpet(c,kit){
  const line=kit?.stripe??white
  for(const z of [0,1.91])strip(c,0,z,trackEnd,.09,kit?.skirt??ink)
  for(const z of [.09,1.86])strip(c,0,z,trackEnd,.05,line)
  strip(c,0,.975,trackEnd,.05,line)
  for(let i=0;i<21;i++){
    for(const z of [.145,1.77])strip(c,i*1.2,z,.022,.085,'#98c2f5')
  }
  for(const dx of [0,.12])strip(c,trackEnd-.18+dx,0,.06,2,line)
  for(const z of [0,1.91])strip(c,trackEnd-3.6,z,3.6,.09,kit?line:accent)
}
function foam(c,kit){
  for(const y of [.16,2.79])strip(c,.17,y,5.66,.05,white)
  for(const x of [.17,5.78])strip(c,x,.16,.05,2.68,white)
  for(const x of [.7,4.46])strip(c,x,.5,.04,2,kit?.line??accent)
  for(const y of [.5,2.46])strip(c,.7,y,3.8,.04,kit?.line??accent)
  strip(c,2.37,1.47,.46,.06,white)
  strip(c,2.57,1.27,.06,.46,white)
  for(const x of [2,4])strip(c,x,0,.016,3,'#123b8388')
}

// One mesh per moving surface. Only change rows near the old and new
// support point. Normals follow the gradient of the local deflection.
function cover(scene,start,length,width,mat){
  const n=Math.ceil(length*22),k=24
  const g=new T.PlaneGeometry(length,width,n,k).rotateX(-Math.PI/2)
  g.translate(start+length/2,surface,0)
  geometry(scene,g,mat,false)
  const pos=g.attributes.position,norm=g.attributes.normal
  const end=start+length
  let last=Infinity,depth=0
  return (at,dent,amount)=>{
    const x=at??0
    const height=at===undefined||x<start||x>end?0:dent
    if(!height&&!depth)return
    if(height===depth&&last===x)return
    for(let j=0;j<=k;j++){
      const z=j*width/k-width/2
      const taper=Math.max(0,1-(2*z/width)**4)**2
      for(let i=0;i<=n;i++){
        const v=j*(n+1)+i,dx=pos.getX(v)-x
        if(Math.abs(dx)>1.5&&Math.abs(pos.getX(v)-last)>1.5)continue
        const fall=height*Math.exp(-dx*dx*amount-3*z*z)
        const h=fall*taper
        pos.setY(v,surface-h)
        const a=-2*amount*dx*h,b=-6*z*h-fall*8*(2/width)**4*z**3*Math.sqrt(taper)
        const r=1/Math.hypot(a,1,b)
        norm.setXYZ(v,a*r,r,b*r)
      }
    }
    pos.needsUpdate=norm.needsUpdate=true
    last=x
    depth=height
  }
}
function panel(scene,material,x,y,z,w,h){
  const g=new T.PlaneGeometry(w,h).translate(x,y,z)
  geometry(scene,g,material,false)
}
export function track(scene,m,entry){
  const kit=entry?.track
  const {box,add,flush}=batch(scene)
  const dark=satin(0x081b38),trim=satin(kit?kit.stripe??white:0xffb636)
  const skirt=kit?satin(kit.skirt):m.blue
  const run=fabric(10,1,kit?.track??'#295591',c=>runway(c,kit))
  const deck=fabric(trackEnd,2,kit?.track??'#3679be',c=>carpet(c,kit))
  const pad=fabric(6,3,kit?.landing??'#194883',c=>foam(c,kit))
  // Segmented approach blocks meet the carpet at the same height.
  for(let i=0;i<5;i++)box(-9+2*i,.14,0,1.997,.276,.994,kit?skirt:m.navy,.014)
  box(-5,.285,0,10,.029,1,kit?skirt:m.tape)
  geometry(scene,new T.PlaneGeometry(10,1).rotateX(-Math.PI/2).translate(-5,surface,0),run,false)
  box(-5,.037,.499,9.97,.035,.014,m.rubber)
  box(-5,.245,.5,9.96,.009,.01,m.seam)
  // 21 modules, with the exposed rail, retaining clips, inserts and
  // a padded edge around the carpet. Batch the hardware by finish.
  const brand=satin(0xffffff,{map:m.label})
  box(trackEnd/2,.115,0,trackEnd,.10,1.88,dark)
  for(let i=0;i<21;i++){
    const x=.6+1.2*i
    for(const sign of [-1,1])box(x,.238,sign*.967,1.198,.116,.061,skirt,.011)
    if(kit?.arches){
      for(const s of [-1,1]){
        const arch=new T.RingGeometry(.84,1,20,1,0,Math.PI)
        add(arch.scale(.60,.217,1).translate(x,0,s*.99),skirt)
      }
    }
    box(x,.155,.964,1.194,.046,.051,kit?skirt:m.navy)
    box(x,.061,.964,1.195,.053,.047,m.aluminium)
    for(const s of [-1,1]){
      const pos=x+.52*s
      box(pos,.019,.939,.109,.038,.109,m.rubber)
      box(pos,.116,.959,.054,.12,.052,m.steel)
      box(pos,.106,.989,.034,.043,.013,m.aluminium)
    }
    if(i%4===1)panel(scene,brand,x,.23,1.0005,.431,.094)
    if(i>=18)box(x,.282,1.0,1.194,.021,.007,trim)
    else box(x,.279,1,1.194,.008,.006,m.seam)
    for(let j=0;j<5;j++)box(x-.45+j*.225,.13,.965,.015,.026,.041,m.steel)
  }
  for(let i=0;i<3;i++){
    const x=trackEnd+1+i*2
    box(x,.11,0,1.994,.217,2.998,kit?skirt:m.navy,.024)
    for(const sign of [-1,1])box(x,.238,sign*1.453,1.994,.119,.092,kit?skirt:m.foam,.017)
    if(i!==1)box(x+i-1,.232,0,.03,.125,2.92,m.foam)
    for(const side of [-1,1]){
      box(x,.19,side*1.495,1.98,.017,.018,m.tape)
      box(x,.255,side*1.499,1.968,.005,.006,m.seam)
      for(const dir of [-1,1]){
        const mid=x+dir*.67
        box(mid,.126,side*1.512,.24,.032,.02,m.rubber,.008)
        for(const d of [-1,1])box(mid+d*.108,.125,side*1.50,.02,.054,.032,m.rubber)
      }
    }
    panel(scene,brand,x,.102,1.501,.576,.126)
  }
  flush()
  decal(scene,m.shadow,12,1.85,-5,.004,0,-Math.PI/2,.32)
  for(let i=0;i<7;i++)decal(scene,m.shadow,6.2,3.1,1.8+3.6*i,.003,0,-Math.PI/2,.46)
  decal(scene,m.shadow,8,4.9,trackEnd+3,.004,0,-Math.PI/2,.48)
  const floor=cover(scene,0,trackEnd,2,deck)
  const mat=cover(scene,trackEnd,matEnd-trackEnd,3,pad)
  return g=>{
    const recovery=g.phase==='landed',x=recovery?g.matX:g.contactX
    const depth=recovery?g.matDent:g.dent
    floor(x,depth,g.support==='hands'?9:6)
    mat(x,depth,15)
  }
}
