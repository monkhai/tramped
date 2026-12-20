// Derive one material from five orthographic arm studies. All projection
// happens during the bake. The view direction never selects an image in
// Free Play. Two spare tiles hold a height in mm and a log reflectance.
import {PNG} from 'pngjs'
import {readFileSync} from 'node:fs'
import {MathUtils} from 'three'
import {displayRig} from '../../studies/physics/visuals/rig.js'
import {shape,camera} from './project.mjs'
import {tile} from './art.mjs'
const {lerp,clamp,smoothstep:s}=MathUtils

// Separate pore detail from the softer contour. Exclude garment edges,
// background and broad exposure variation across the whole photograph.
function sampleSkin(photo,col){
  const {W,H,lum,type,layers,average}=tile(photo,col,0,5,1)
  const cells=new Float32Array(W*H*2)
  for(let y=3;y<H-3;y++)for(let x=4;x<W-4;x++){
    const i=y*W+x
    if(type[i]!==1)continue
    const a=average(layers[0],x,y,1,8)
    const b=average(layers[0],x,y,6,75)
    const c=average(layers[0],x,y,23,502)
    const d=average(layers[0],x,y,55,1750)
    if(!a||!b||!c||!d)continue
    const inv=1/Math.max(91,b)
    const fine=(1.22*(lum[i]-a)+.98*(a-b))*inv
    // Retain the line of the tendons. Wider bands below the deltoid
    // are the lighting of the study and would cast the shadow twice.
    const shoulder=1-s(y/H,.23,.39)
    const structure=(b-c)*inv+(.61-.54*shoulder)*(c-d)/Math.max(116,d)
    const support=type[i-3]===1&&type[i+3]===1&&type[i-3*W]===1&&type[i+3*W]===1?1:.22
    cells[2*i]=support*clamp(.63*fine+1.38*structure,-.43,.43)
    cells[2*i+1]=support*clamp(1.15*fine+(.72-.51*shoulder)*structure,-.20,.19)
  }
  const angle=(2-col)*Math.PI/4
  return {W,H,cells,dx:Math.sin(angle),dz:Math.cos(angle)}
}

// Identical radial coordinates to those of the shader in skin.js.
// The radial origin follows the humerus and ulna rather than the image.
function texel(b,i,n){
  const h=b.getY(i),x=b.getX(i),z=b.getZ(i)
  const triceps=s(h,.229,.362)*(1-s(h,.398,.494))
  const ax=x+.002+.014*triceps+.007*Math.exp(-(((h-.127)/.084)**2))-.004*(1-s(h,-.086,-.042))
  const lat=z-.186+.016*triceps+.010*(1-s(h,-.083,.009))
  return [n*(.5+Math.atan2(ax,lat)/(2*Math.PI)),n*(.572-h)/.792]
}

function register(size){
  const rig=displayRig()
  rig.applyPose({spread:9})
  const model=shape(rig.root)
  const {m,start}=model.list.find(o=>o.m.geometry.attributes.bindPoint)
  const {bindPoint:b}=m.geometry.attributes,indices=m.geometry.index.array
  const length=size-12,total=size*size
  const uv=Array.from({length:b.count},(_,i)=>texel(b,i,length))
  const A=new Int32Array(total).fill(-1),B=A.slice(),C=A.slice()
  const beta=new Float32Array(total),gamma=beta.slice()
  for(let j=0;j<indices.length;j+=3){
    const v=indices[j],w=indices[j+1],p=indices[j+2]
    if(b.getZ(v)<.060||b.getW(v)<.17||b.getY(v)<-.172)continue
    const [x,y]=uv[v],[a,d]=uv[w],[e,g]=uv[p]
    const dx=a-x,dy=d-y,ex=e-x,ey=g-y
    if(Math.max(Math.abs(dx),Math.abs(ex))>.5*length)continue
    const det=dx*ey-ex*dy
    if(Math.abs(det)<1e-6)continue
    const l=Math.ceil(Math.min(x,a,e)),r=Math.floor(Math.max(x,a,e))
    const t=Math.max(0,Math.ceil(Math.min(y,d,g))),end=Math.min(length,Math.floor(Math.max(y,d,g)))
    for(let row=t;row<=end;row++)for(let col=l;col<=r;col++){
      const u=((col-x)*ey-(row-y)*ex)/det
      const z=((row-y)*dx-(col-x)*dy)/det
      if(u<0||z<0||u+z>1)continue
      const i=(row+6)*size+col+6
      A[i]=v+start;B[i]=w+start;C[i]=p+start
      beta[i]=u;gamma[i]=z
    }
  }
  return {model,A,B,C,beta,gamma}
}

export function armStudy(size){
  const photo=PNG.sync.read(readFileSync(new URL('../../design/materials/arms.png',import.meta.url)))
  const {model,A,B,C,beta,gamma}=register(size)
  const project=camera(model,1280)
  const total=size*size,weight=new Float32Array(total),light=weight.slice(),height=weight.slice()
  const bilinear=(a,i,step,x,y)=>lerp(lerp(a[i],a[i+2],x),lerp(a[i+step],a[i+step+2],x),y)
  for(let j=0;j<5;j++){
    const {W,H,cells,dx,dz}=sampleSkin(photo,j)
    const {face,u,v,z,depth,stride}=project((2-j)*Math.PI/4)
    const horizontal=new Float32Array(model.count),vertical=horizontal.slice()
    for(let i=0;i<model.count;i++){
      horizontal[i]=W*(.5+(model.xyz[3*i]*dz-(model.xyz[3*i+2]-.23)*dx)/.275)-.5
      vertical[i]=H*(.613-model.xyz[3*i+1])/.825-.5
    }
    let a,b,c,f,g
    const at=t=>t[a]+(t[b]-t[a])*f+(t[c]-t[a])*g
    for(let i=0;i<total;i++){
      if(A[i]<0)continue
      a=A[i];b=B[i];c=C[i];f=beta[i];g=gamma[i]
      const cosine=at(face)
      if(cosine<.2)continue
      if(depth[Math.round(at(v))*stride+Math.round(at(u))]-at(z)>.0025+.0009/cosine)continue
      const x=at(horizontal),y=at(vertical)
      if(x<1||x>=W-2||y<1||y>=H-2)continue
      const p=Math.floor(x),q=Math.floor(y),k=2*(p+q*W)
      const w=cosine**7
      height[i]+=bilinear(cells,k,2*W,x-p,y-q)*w
      light[i]+=bilinear(cells,k+1,2*W,x-p,y-q)*w
      weight[i]+=w
    }
  }
  let coverage=0
  for(let i=0;i<total;i++){
    if(weight[i]>.10)coverage++
    const x=i%size,h=.572-(Math.floor(i/size)-6)*.792/(size-12)
    const reach=s(Math.min(x,size-1-x),8,49)*s(h,-.156,-.095)*(1-s(h,.485,.554))
    const q=reach/Math.max(.061,weight[i])
    height[i]*=q;light[i]*=q
  }
  console.log(coverage,'arm texels from five orientations')
  return {height,light}
}
