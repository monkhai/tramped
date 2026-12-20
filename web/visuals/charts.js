// The left and right legs use their own annular garment sections. The arms
// are charted around the line between the humerus and the wrist in the
// bind pose. These coordinates belong to the surface and never the camera.
export const resolution=768
export const patches=[
  [4,4,210,760],[222,4,210,760],
  [444,4,156,408],[608,4,156,408],[444,420,320,344]
]
const tau=Math.PI*2
const clamp=x=>Math.max(0,Math.min(1,x))
export function chart(m){
  const {position,bindPoint:b}=m.geometry.attributes
  const count=position.count
  if(!b&&!m.material.name.startsWith('Silver'))return null
  const u=new Float32Array(count),v=u.slice(),patch=new Uint8Array(count)
  if(!b){
    const rows=count/73
    const side=m.parent.children.filter(c=>c.isMesh&&c.material.name.startsWith('Silver')).indexOf(m)
    for(let i=0;i<count;i++){
      patch[i]=side
      u[i]=(i%73)/72
      v[i]=Math.floor(i/73)/(rows-1)
    }
  }else for(let i=0;i<count;i++){
    const arm=b.getW(i)>.315
    const h=b.getY(i),x=b.getX(i),z=b.getZ(i)
    if(arm){
      const triceps=clamp(1-Math.abs(h-.37)/.107)
      patch[i]=z>0?2:3
      u[i]=.5+Math.atan2(x+.006+.010*triceps,Math.abs(z)-.186+.015*triceps)/tau
      v[i]=clamp((.575-h)/.636)
    }else{
      patch[i]=4
      u[i]=.5+Math.atan2(z,x)/tau
      v[i]=clamp((.702-h)/.65)
    }
  }
  return {u,v,patch}
}
