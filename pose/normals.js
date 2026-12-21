import {math} from '../engine/runtime.js'

// The animated body uses indexed triangles and three tightly packed floats
// per position/normal. Accumulate the same area-weighted face cross products
// directly in the existing buffers. Keep the original summation order so
// the per-vertex bake and the images from the studio remain reproducible.
export function refreshNormals(geometry){
  const {position,normal}=geometry.attributes
  if(!normal||!geometry.index||position.isInterleavedBufferAttribute||
     normal.isInterleavedBufferAttribute||position.itemSize!==3||normal.itemSize!==3||
     position.normalized||normal.normalized){
    geometry.computeVertexNormals()
    return
  }
  const indices=geometry.index.array,p=position.array,n=normal.array
  if(math?.normals?.(p,n,indices)){
    normal.needsUpdate=true
    return
  }
  n.fill(0)
  for(let i=0;i<indices.length;i+=3){
    const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2]
    const x=p[c]-p[b],y=p[c+1]-p[b+1],z=p[c+2]-p[b+2]
    const u=p[a]-p[b],v=p[a+1]-p[b+1],w=p[a+2]-p[b+2]
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
    n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz
    n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz
    n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz
  }
  for(let i=0;i<n.length;i+=3){
    const x=n[i],y=n[i+1],z=n[i+2]
    const s=1/(Math.sqrt(x*x+y*y+z*z)||1)
    n[i]=x*s;n[i+1]=y*s;n[i+2]=z*s
  }
  normal.needsUpdate=true
}

// The posed body and garments have no morph targets. Computing their
// bounds straight from the packed positions avoids two temporary vector
// updates per vertex. Match BufferGeometry.computeBoundingSphere exactly.
export function refreshBounds(geometry){
  const {position:p}=geometry.attributes
  const sphere=geometry.boundingSphere
  if(!sphere||p.isInterleavedBufferAttribute||p.itemSize!==3||p.normalized||
      !p.count||geometry.morphAttributes.position){
    geometry.computeBoundingSphere()
    return
  }
  const xyz=p.array
  if(math?.bounds?.(xyz,sphere))return
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
  for(let i=0;i<xyz.length;i+=3){
    x0=Math.min(x0,xyz[i]);x1=Math.max(x1,xyz[i])
    y0=Math.min(y0,xyz[i+1]);y1=Math.max(y1,xyz[i+1])
    z0=Math.min(z0,xyz[i+2]);z1=Math.max(z1,xyz[i+2])
  }
  const c=sphere.center.set((x0+x1)*.5,(y0+y1)*.5,(z0+z1)*.5)
  let max=0
  for(let i=0;i<xyz.length;i+=3){
    const x=c.x-xyz[i],y=c.y-xyz[i+1],z=c.z-xyz[i+2]
    max=Math.max(max,x*x+y*y+z*z)
  }
  sphere.radius=Math.sqrt(max)
}
