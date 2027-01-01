import {MathUtils} from 'three'
import {camera} from '../../../scripts/athlete/project.mjs'
import {sheet} from './sheets.mjs'

const size=768
const at=(x,y)=>y*size+x

// Common registration of the painted and rendered outlines. Centre the
// whole subject and preserve aspect, including the thickness of limbs.
// Thin fingers and gaps inside the silhouette count in the score.
function guide({mask,w,h}){
  const scale=Math.max(w,h)/(size-5)
  const target=new Uint8Array(size*size)
  const near=new Int32Array(size*size).fill(-1)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=Math.round((x-(size-1)/2)*scale+(w-1)/2)
    const v=Math.round((y-(size-1)/2)*scale+(h-1)/2)
    if(u>=0&&v>=0&&u<w&&v<h)target[at(x,y)]=mask[v*w+u]
  }
  // Propagate the nearest point ON the contour, avoiding attraction to
  // centres of large solid areas. Two raster sweeps give a sub-pixel
  // approximation at the scale of the deformation lattice.
  for(let i=size;i<target.length-size;i++){
    if(target[i]&&!(target[i-1]&&target[i+1]&&target[i-size]&&target[i+size]))near[i]=i
  }
  for(const step of [1,-1]){
    const end=step>0?target.length-size:size-1
    const neighbours=[step,step*size,step*(size-1),step*(size+1)]
    for(let i=step>0?size:target.length-size-1;i!==end;i+=step){
      if(near[i]===i)continue
      const x=i%size,y=i/size|0
      const distance=p=>p<0?Infinity:(p%size-x)**2+((p/size|0)-y)**2
      let d=distance(near[i])
      for(const delta of neighbours){
        const p=near[i-delta],e=distance(p)
        if(e<d){d=e;near[i]=p}
      }
    }
  }
  return {target,near}
}

// One continuous three-dimensional displacement lattice for all surfaces.
// In particular the knuckle, pad and fabric beneath it receive the same
// displacement at a contact, and the two halves of a seam cannot split.
function lattice(pitch){
  const stride=80,plane=stride*stride
  const points=new Map()
  // Quadratic B-splines keep the surface normal continuous between cells.
  const weight=d=>d<.5?.75-d*d:.5*(1.5-d)**2
  function visit(x,y,z,fn){
    const a=x/pitch,b=y/pitch,c=z/pitch
    const u=Math.round(a),v=Math.round(b),w=Math.round(c)
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
      const amount=weight(Math.abs(a-u-i))*weight(Math.abs(b-v-j))*weight(Math.abs(c-w-k))
      fn((w+k)*plane+(v+j)*stride+u+i,amount)
    }
  }
  // A pixel residual only constrains the component along screen right
  // (cx, 0, cz). Accumulate normal equations instead of pulling a vertex
  // toward the camera whenever a diagonal painting disagrees.
  function add(x,y,z,across,up,weight,cx,cz){
    visit(x,y,z,(id,f)=>{
      let q=points.get(id)
      if(!q)points.set(id,q=[0,0,0,1.5,1.5,1.5,0])
      const a=f*weight
      q[0]+=a*across*cx
      q[1]+=a*up
      q[2]+=a*across*cz
      q[3]+=a*cx*cx
      q[4]+=a
      q[5]+=a*cz*cz
      q[6]+=a*cx*cz
    })
  }
  function apply(xyz,vertical){
    // Tikhonov prior on the displacement and a neighbour average. The
    // step limit keeps a narrower painted wrist from collapsing a joint.
    for(const q of points.values()){
      const [x,y,z,xx,yy,zz,xz]=q
      const det=xx*zz-xz*xz
      q[0]=(zz*x-xz*z)/det
      q[1]=y/yy
      q[2]=(xx*z-xz*x)/det
    }
    const adjacent=[1,-1,stride,-stride,plane,-plane]
    const smooth=new Map()
    for(const [id,q] of points){
      const p=q.slice(0,3).map(d=>d*.55)
      for(const d of adjacent){
        const n=points.get(id+d)
        if(n)for(let k=0;k<3;k++)p[k]+=.075*n[k]
      }
      smooth.set(id,p)
    }
    for(let j=0;j<xyz.length;j+=3){
      const [x,y,z]=[xyz[j],xyz[j+1],xyz[j+2]]
      visit(x,y,z,(id,f)=>{
        const p=smooth.get(id)
        if(!p)return
        const step=.76*f
        xyz[j]+=step*p[0]
        xyz[j+1]+=step*p[1]*(vertical?.[j/3]??1)
        xyz[j+2]+=step*p[2]
      })
    }
  }
  return {add,apply}
}

function project(view,index){
  const angle=index*Math.PI/4
  const projection=view(angle)
  const {width,height,depth}=projection
  const ox=Math.round((size-5-width)/2),oy=Math.round((size-5-height)/2)
  const ink=new Uint8Array(size*size)
  const shift=at(ox,oy)
  for(let i=0;i<depth.length-shift;i++)ink[i+shift]=Number.isFinite(depth[i])
  return {...projection,ox,oy,ink}
}

function match(grid,model,view,cell,index,pitch,symmetric){
  const {xyz,count}=model
  const {u,v,ox,oy,gap,ink,scale}=project(view,index)
  const cx=Math.cos(index*Math.PI/4),cz=-Math.sin(index*Math.PI/4)
  // Only exposed contour vertices can pull. Discard mismatches farther
  // than a local anatomical feature, e.g. the opposite side of an arm.
  for(let i=0;i<count;i++){
    if(gap(i)>.014)continue
    const x=Math.round(u[i])+ox,y=Math.round(v[i])+oy
    const index2=at(x,y)
    if(ink[index2-2]&&ink[index2+2]&&ink[index2-2*size]&&ink[index2+2*size])continue
    const q=cell.near[index2]
    if(q<0)continue
    const h=(q%size-x)/scale,dy=(y-(q/size|0))/scale
    const distance=Math.hypot(h,dy)
    const weight=1-MathUtils.smoothstep(distance,.021,.060)
    if(!weight)continue
    const gain=Math.min(1,.24*pitch/Math.max(1e-8,distance))
    const ax=xyz[i*3],ay=xyz[i*3+1],az=xyz[i*3+2]
    grid.add(ax,ay,az,h*gain,dy*gain,weight,cx,cz)
    if(symmetric)grid.add(ax,ay,-az,h*gain,dy*gain,weight,cx,-cz)
  }
}

export function comparison(name,model){
  const cells=sheet(name).map(guide)
  const view=camera(model,size)
  // Respect the bed in every iteration. Leave the loaded soles, palms
  // and seated contact at the rig's height while the rest of the body
  // fits around them. Both of these poses are already upright.
  const floor=name==='seat'?[-.092,-.025]:name==='standing'?[-.925,-.86]:null
  const vertical=floor&&Float32Array.from({length:model.count},
    (_,i)=>MathUtils.smoothstep(model.xyz[i*3+1],...floor))
  function score(){
    return cells.map(({target},index)=>{
      const {ink}=project(view,index)
      let common=0,union=0
      for(let j=0;j<ink.length;j++){
        common+=ink[j]&target[j]
        union+=ink[j]|target[j]
      }
      return common/union
    })
  }
  function fit(pass){
    // First keep the diagonals out and measure how well the axial fit
    // carries into new views. Then use all eight paintings for the asset.
    const all=pass==='all'
    const views=all?[0,1,2,3,4,5,6,7]:[0,2,4,6]
    const refinement=floor?[.062,.045,.062,.045]:[.062,.045]
    for(const pitch of all?refinement:[.082,.065,.050,.042]){
      const grid=lattice(pitch)
      for(const index of views)match(grid,model,view,cells[index],index,pitch,name!=='twist')
      grid.apply(model.xyz,vertical)
    }
  }
  return {fit,score}
}
