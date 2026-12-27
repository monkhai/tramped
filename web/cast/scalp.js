import {BufferAttribute,Vector3} from 'three'

// Only a sampling chart for the groom. The fitted body remains the
// sole visible skull. Work in neutral pelvis coordinates until output.
const columns=96,count=97*columns,step=3.47/96,turn=2*Math.PI
const rx=.116,rz=.079,neck=.59

// In the groom's spherical chart, lift the rings just below each
// helix so the thin outer hairs clear it as well as the solid roots.
// The bottom 24 rings are unused. Round off that end of the chart.
const rays=new Float32Array(3*count)
const arch=Float32Array.from({length:columns},(_,j)=>{
  const x=(Math.cos(turn*j/columns)+.025)/.25
  return Math.exp(-(x**4))
})
for(let i=0;i<=96;i++){
  const theta=(96-i)*step-.36*Math.max(0,1-i/26)**2
  const offset=(i-53)/5.4,ear=.132*Math.exp(-offset*offset)
  for(let j=0;j<columns;j++){
    const k=3*(i*columns+j),a=turn*j/columns
    const phi=theta-ear*arch[j]
    rays[k]=Math.sin(phi)*Math.cos(a)
    rays[k+1]=Math.cos(phi)
    rays[k+2]=Math.sin(phi)*Math.sin(a)
  }
}

export function capSurface(geometry,female){
  const {position:p,normal:n}=geometry.attributes
  // Find the crown and exposed ear rims by location, independent of
  // topology or the order in which the body was packed.
  let top=0,crown=0,rim=0,back=Infinity,front=-Infinity
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)
    if(y<.69)continue
    const x=p.getX(i),z=Math.abs(p.getZ(i))
    if(Math.abs(x)>.035||z>.101)continue
    if(y>top){top=y;crown=x}
    if(y>.77||z<.080)continue
    rim=Math.max(rim,y)
    back=Math.min(back,x)
    front=Math.max(front,x)
  }
  // A narrow head may lack samples beyond the outer rim threshold.
  if(!rim){rim=top-.1;back=crown-.034;front=crown-.006}
  const cx=(back+front)*.5+.003,shift=crown-cx
  // Place the ear-level ring (cosine ~0.27) 11 mm above the ear.
  // Below this, the longer axis carries the shorter cut to the nape.
  const upper=(top-rim-.011)/.73,lower=female?.151:.155,cy=top-upper
  const sum=new Float32Array(count),weight=new Float32Array(count)
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)
    if(y<top-.214)continue
    const x=p.getX(i),z=p.getZ(i)
    if(Math.abs(z)>.101)continue
    // Upper forehead, temples, crown and nape only. Keep the entire
    // central face and the projecting ears out of the fitted surface.
    if(y<top-.061&&x>crown-.009&&(x>crown+.033||Math.abs(z)<.057))continue
    if(y<rim+.004&&y>rim-.069&&x>back-.006&&x<front+.006)continue
    const high=y>=cy,ry=high?upper:lower,lean=high?shift:0
    const b=(y-cy)/ry,a=(x-cx-b*lean)/rx,c=z/rz
    const r=Math.sqrt(a*a+b*b+c*c)
    if(r<.49||r>1.24)continue
    const u=a/r,v=b/r,w=c/r
    const normalX=n.getX(i)
    const nx=normalX*rx,ny=n.getY(i)*ry+normalX*lean,nz=n.getZ(i)*rz
    const dot=nx*u+ny*v+nz*w
    if(dot<.037)continue
    // Interpolate radius using the slope of the actual tangent plane
    // in this chart. Each vertex only contributes to its local cap.
    const dx=.5*r*(u-nx/dot),dy=.5*r*(v-ny/dot),dz=.5*r*(w-nz/dot)
    const row=96-Math.round(Math.acos(v)/step)
    const column=Math.round(Math.atan2(w,u)*columns/turn)
    const span=Math.min(47,Math.ceil(3.5/Math.sqrt(1-v*v)))
    const last=Math.min(95,row+6)
    for(let h=Math.max(24,row-9);h<=last;h++){
      for(let j=column-span;j<=column+span;j++){
        const id=h*columns+(j+columns)%columns,k=3*id
        const X=rays[k],Y=rays[k+1],Z=rays[k+2]
        const d=u*X+v*Y+w*Z-.98
        if(d<=0)continue
        const influence=d*d*d
        sum[id]+=influence*(r+dx*X+dy*Y+dz*Z)
        weight[id]+=influence
      }
    }
  }

  // The ungroomed portion below the forehead needs no landmarks.
  // Continue the last valid radius through those unused rings.
  for(let i=count-1;i>=0;i--){
    sum[i]=i>=96*columns?1:weight[i]>1e-7?sum[i]/weight[i]:sum[i+columns]
  }
  const position=new BufferAttribute(new Float32Array(3*count),3)
  const normal=new BufferAttribute(new Float32Array(3*count),3)
  for(let i=0;i<count;i++){
    const j=i%columns,k=i*3
    const r=.6*sum[i]+.2*(sum[j?i-1:i+95]+sum[j<95?i+1:i-95])
    const y=r*rays[k+1]
    position.setXYZ(i,cx+shift*Math.max(0,y)+r*rx*rays[k],
      cy-neck+y*(y>0?upper:lower),r*rz*rays[k+2])
  }
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  for(let i=0;i<count-columns;i++){
    const j=i%columns
    a.fromBufferAttribute(position,i+columns)
      .sub(c.fromBufferAttribute(position,i<columns?i:i-columns))
    b.fromBufferAttribute(position,j<95?i+1:i-95)
      .sub(c.fromBufferAttribute(position,j?i-1:i+95))
    a.cross(b).normalize()
    normal.setXYZ(i,a.x,a.y,a.z)
  }
  for(let i=count-columns;i<count;i++)normal.setXYZ(i,0,1,0)
  return {attributes:{position,normal}}
}
