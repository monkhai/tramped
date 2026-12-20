import {PNG} from 'pngjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {MathUtils,Group} from 'three'
import {shape,camera} from './project.mjs'
import {viewTile} from './art.mjs'
import {relief} from './relief.mjs'
import {displayRig} from '../../studies/physics/visuals/rig.js'
import {angles,names,setStill} from '../../studies/physics/visuals/stills.js'
import {chart,patches,resolution as size} from '../../studies/physics/visuals/charts.js'
const {lerp,clamp,smoothstep}=MathUtils
const root=new URL('../../studies/physics/visuals/',import.meta.url)
const n=size*size

// Rasterize a permanent UV parameterization once. Each covered texel maps
// to a triangle and two barycentric coordinates on the skinned surface.
function raster(model){
  const first=new Int32Array(n).fill(-1),second=first.slice(),third=first.slice()
  const B=new Float32Array(n),C=B.slice()
  for(const {m,start} of model.list){
    const uv=chart(m)
    if(!uv)continue
    const {patch,u,v}=uv
    const indices=m.geometry.index.array
    for(let j=0;j<indices.length;j+=3){
      const a=indices[j],b=indices[j+1],c=indices[j+2]
      const id=patch[a]
      if(patch[b]!==id||patch[c]!==id)continue
      const [ox,oy,w,h]=patches[id]
      const seam=(a,b)=>a-b-Math.round(a-b)
      const dx=seam(u[b],u[a])*w,ex=seam(u[c],u[a])*w
      const x=u[a]*w,y=v[a]*h,dy=(v[b]-v[a])*h,ey=(v[c]-v[a])*h
      const det=dx*ey-dy*ex
      if(Math.abs(det)<1e-5||Math.abs(dx-ex)>.5*w)continue
      const left=Math.ceil(Math.min(0,dx,ex)+x),right=Math.floor(Math.max(0,dx,ex)+x)
      const top=Math.ceil(Math.min(0,dy,ey)+y),bottom=Math.floor(Math.max(0,dy,ey)+y)
      for(let r=top;r<=bottom;r++)for(let s=left;s<=right;s++){
        const beta=(ey*(s-x)-ex*(r-y))/det,gamma=(dx*(r-y)-dy*(s-x))/det
        if(beta<0||gamma<0||beta+gamma>1)continue
        const i=(r+oy)*size+ox+(s+w)%w
        first[i]=start+a;second[i]=start+b;third[i]=start+c
        B[i]=beta;C[i]=gamma
      }
    }
  }
  return {first,second,third,B,C}
}

// Align silhouette runs of each material independently. Otherwise a narrow
// wrist can sample a blue singlet or the far trouser leg at a grazing view.
function register(projection,art){
  const {l,t,r,b,W,H,type}=art
  const {width,height,stride,surface}=projection
  const mx=new Float32Array(W*H),my=mx.slice()
  const copy=k=>k===5?4:k
  for(const swap of [false,true]){
    const rows=swap?W:H,cols=swap?H:W
    const buffer=swap?my:mx
    const index=(x,y)=>swap?x*W+y:y*W+x
    const sample=(x,y)=>{
      const u=swap?y:x,v=swap?x:y
      const a=Math.round(2+width*(u-l)/(r-l)),d=Math.round(2+height*(v-t)/(b-t))
      return a<0||a>=stride||d<0||d>=stride?0:surface[d*stride+a]
    }
    const runs=(y,fn)=>{
      const spans=[]
      let start=0,old=0
      for(let x=0;x<=cols;x++){
        const k=x===cols?0:fn(x,y)
        if(old!==k){
          if(old&&x-start>=3)spans.push([old,start,x-1])
          old=k;start=x
        }
      }
      return spans
    }
    for(let y=0;y<rows;y++){
      const candidates=runs(y,(x,y)=>copy(type[index(x,y)]))
      for(const [kind,a,z] of runs(y,sample)){
        let best=-Infinity,other
        for(const span of candidates){
          const [k,p,q]=span
          if(k!==kind)continue
          const overlap=Math.min(z,q)-Math.max(a,p)
          const score=overlap/(Math.max(z,q)-Math.min(a,p))
          if(score>best){best=score;other=span}
        }
        if(best<.28)continue
        const [,p,q]=other,f=.95*smoothstep(best,.28,.72)
        const lim=Math.max(3,(swap?H:W)*.032)
        for(let x=a;x<=z;x++)buffer[index(x,y)]=clamp(lerp(p-a,q-z,(x-a)/(z-a)),-lim,lim)*f
      }
    }
  }
  // Anisotropic smoothing suppresses individual rows where a bicep briefly
  // touches the torso. Do not smooth the actual paint across those edges.
  const tmp=new Float32Array(W*H)
  for(const a of [mx,my])for(const radius of [1,2,3,4,5])for(const step of [radius,W*radius]){
    tmp.set(a)
    for(let i=step;i<a.length-step;i++)
      a[i]=.50*tmp[i]+.25*(tmp[i-step]+tmp[i+step])
  }
  return {mx,my}
}
function grain(art,scale){
  const {type,lum,W,H,layers,average}=art
  const values=new Float32Array(lum.length)
  const mid=Math.max(4,Math.round(.023*scale)),big=Math.max(9,Math.round(.069*scale))
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=y*W+x,tag=type[i]
    if(!tag)continue
    const layer=layers[tag-1],q=lum[i]
    const s=average(layer,x,y,1,5),m=average(layer,x,y,mid,10),b=average(layer,x,y,big,22)
    if(!s||!m||!b)continue
    const local=(.82*(q-s)+1.06*(s-m)+.48*(m-b))/Math.max(72,b)
    values[i]=clamp(local,-.33,.32)
  }
  return values
}
function detail(name,model,raster){
  const {first,second,third,B,C}=raster
  const total=new Float32Array(n),tone=total.slice()
  const image=PNG.sync.read(readFileSync(new URL('../../design/reference-turns/'+name+'.png',import.meta.url)))
  const project=camera(model,1048)
  for(const [j,angle] of angles.entries()){
    const view=project(angle*Math.PI/180)
    const {u,v,z,face,width,height,depth,stride}=view
    const tileData=viewTile(image,name,j)
    const {l,r,t,b,W,type}=tileData
    const {mx,my}=register(view,tileData)
    const values=grain(tileData,view.scale*(b-t)/height)
    const interp=(a,i,f,g,h)=>a[f]+B[i]*(a[g]-a[f])+C[i]*(a[h]-a[f])
    for(let i=0;i<n;i++){
      const a=first[i]
      if(a<0)continue
      const d=second[i],e=third[i]
      const f=interp(face,i,a,d,e)
      if(f<.16)continue
      const x=interp(u,i,a,d,e),y=interp(v,i,a,d,e)
      const gap=depth[Math.round(y)*stride+Math.round(x)]-interp(z,i,a,d,e)
      if(gap>.0019+.00086/f)continue
      const ax=l+(r-l)*(x-2)/width,ay=t+(b-t)*(y-2)/height
      const pixel=Math.round(ay)*W+Math.round(ax)
      const fraction=model.kind[a]===2?.18:.78
      const sx=ax+fraction*mx[pixel],sy=ay+fraction*my[pixel]
      const tag=type[Math.round(sy)*W+Math.round(sx)]
      const kind=model.kind[a]
      if(kind!==tag&&!(kind===4&&tag===5))continue
      const u0=Math.floor(sx),v0=Math.floor(sy),tx=sx-u0,ty=sy-v0
      const k=v0*W+u0
      const color=lerp(lerp(values[k],values[k+1],tx),lerp(values[k+W],values[k+W+1],tx),ty)
      const w=f**4
      if(!Number.isFinite(color))continue
      tone[i]+=w*color
      total[i]+=w
    }
  }
  let count=0
  for(let i=0;i<n;i++){
    if(total[i]>0)count++
    tone[i]/=Math.max(.022,total[i])
  }
  // Fill narrow holes and add wrap gutters for trilinear texture filtering.
  const tmp=tone.slice()
  for(const [x,y,w,h] of patches){
    for(let step=0;step<6;step++){
      tmp.set(tone)
      for(let r=1;r<h;r++)for(let c=0;c<w;c++){
        const i=(y+r)*size+x+c
        if(total[i]>.01)continue
        tone[i]=.25*(tmp[i+1]+tmp[i-1]+tmp[i+size]+tmp[i-size])
      }
    }
    for(let r=0;r<=h;r++)for(let d=0;d<4;d++){
      const start=(y+r)*size+x
      tone[start+w+d]=tone[start+d]
      tone[start-1-d]=tone[start+w-1-d]
    }
  }
  return {tone,count}
}

const rig=displayRig(),pivot=new Group(),order=Object.keys(names)
pivot.add(rig.root)
const out=Buffer.alloc(4*size*3*size,128)
const grid=raster(shape(pivot))
for(const [index,name] of order.entries()){
  setStill(pivot,rig,name)
  const {tone,count}=detail(name,shape(pivot),grid)
  const x=index%4*size,y=Math.floor(index/4)*size
  for(let r=0;r<size;r++)for(let col=0;col<size;col++){
    const value=tone[r*size+col]
    out[(y+r)*4*size+x+col]=clamp(Math.round(128+365*value),1,255)
  }
  console.log(name,count,'registered texels')
}
if(order.length!==10)throw Error('The last two swatches are reserved for arm relief')
for(const [k,cell] of relief(size).entries())for(let r=0;r<size;r++)
  cell.copy(out,((2*size+r)*4+2+k)*size,r*size,(r+1)*size)
const png=PNG.sync.write({width:4*size,height:3*size,data:out},{colorType:0,inputColorType:0})
writeFileSync(new URL('weave.png',root),png)
