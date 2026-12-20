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
