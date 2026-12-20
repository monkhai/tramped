import {Float32BufferAttribute,MathUtils} from 'three'
const {lerp,smoothstep:s,clamp}=MathUtils
const softMin=(a,b,r)=>Math.min(a,b)-.25*Math.max(r-Math.abs(a-b),0)**2/r

// The fitted edge passes from the chest onto the same continuous mesh
// as the arm. A cut specified solely by skinning weights pinches at the
// armpit and widens over the deltoid. Smooth the cut on the triangles
// and measure the width of the binding along the fabric itself.
function distanceOnMesh(points,indices,level){
  const a=new Float32Array(points.count),sum=a.slice(),total=a.slice()
  const edges=[]
  for(let i=0;i<a.length;i++)a[i]=clamp(level(i),-.077,.077)
  for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++){
    const l=indices[i+j],r=indices[i+(j+1)%3]
    if(Math.min(Math.abs(a[l]),Math.abs(a[r]))>.073&&a[l]*a[r]>0)continue
    const x=points.getX(l)-points.getX(r),y=points.getY(l)-points.getY(r),z=points.getZ(l)-points.getZ(r)
    const length=Math.hypot(x,y,z)
    if(length>.00001)edges.push(l,r,length)
  }
  // The first passes round off sharp turns where the strap bends.
  // The last passes remove the bias of following triangle directions.
  function relax(field,passes){
    for(let k=0;k<passes;k++){
      sum.fill(0);total.fill(0)
      for(let j=0;j<edges.length;j+=3){
        const l=edges[j],r=edges[j+1],w=1/Math.max(.004,edges[j+2])
        sum[l]+=field[r]*w
        total[l]+=w
      }
      for(let i=0;i<field.length;i++)if(total[i])
        field[i]=lerp(field[i],sum[i]/total[i],.57)
    }
  }
  relax(a,5)
  const distance=new Float32Array(a.length).fill(.065)
  for(let j=0;j<edges.length;j+=3){
    const l=edges[j],r=edges[j+1]
    if(a[l]*a[r]>0)continue
    const span=Math.abs(a[l]-a[r])
    const d=span?Math.abs(a[l])/span:0
    distance[l]=Math.min(distance[l],edges[j+2]*d)
    distance[r]=Math.min(distance[r],edges[j+2]*(1-d))
  }
  for(let k=0;k<10;k++){
    let changed=false
    for(let j=0;j<edges.length;j+=3){
      const l=edges[j],r=edges[j+1],d=distance[r]+edges[j+2]
      if(distance[l]>d){distance[l]=d;changed=true}
    }
    if(!changed)break
  }
  for(let i=0;i<a.length;i++)if(a[i]<0)distance[i]*=-1
  relax(distance,3)
  return distance
}

// Fit both openings once. Each distance then follows the same vertex
// through free poses and transitions, independent of the camera.
export function fitBinding(g){
  const {bindPoint:b,position:p}=g.attributes,indices=g.index.array
  const rest=distanceOnMesh(b,indices,i=>{
    const x=b.getX(i),h=b.getY(i),z=Math.abs(b.getZ(i)),arm=b.getW(i)
    const edge=.158-.044*s(h,.332,.467)+.020*s(h,.478,.551)
    const curve=.351-h+.74*Math.hypot(x,.0167)+.33*s(h,.371,.467)
    const line=softMin(softMin(edge-z,curve,.034),(.42-arm)*.2,.022)
    return lerp((.39-arm)*.22,line,s(h,.298,.349))
  })
  const high=distanceOnMesh(p,indices,i=>{
    const x=p.getX(i),y=p.getY(i),z=Math.abs(p.getZ(i))
    const curve=.334+(x>0?7.33:8.6)*x*x-y
    const strap=.146-.053*s(y,.337,.55)-z
    return Math.min(.5*(curve+strap+Math.hypot(curve-strap,.052)),(.56-b.getW(i))*.16)
  })
  const raised=new Float32BufferAttribute(new Float32Array(p.count*4),4)
  for(let i=0;i<p.count;i++)raised.setXYZW(i,p.getX(i),p.getY(i),Math.abs(p.getZ(i)),high[i])
  g.setAttribute('raisedPoint',raised)
  g.setAttribute('bindingDistance',new Float32BufferAttribute(rest,1))
}
