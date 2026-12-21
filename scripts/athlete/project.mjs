import {Vector3,Matrix3} from 'three'

// Build an orthographic, sub-pixel depth test for the real triangular
// surfaces. Hidden vertices must never receive another limb's fabric.
export function shape(root){
  let count=0,triangles=0
  const list=[]
  root.traverse(m=>{
    if(m.isMesh){
      list.push({m,start:count})
      count+=m.geometry.attributes.position.count
      triangles+=m.geometry.index.count
    }
  })
  const xyz=new Float32Array(3*count),norm=new Float32Array(3*count)
  const indices=new Uint32Array(triangles),kind=new Uint8Array(count)
  const v=new Vector3()
  let index=0
  for(const {m,start} of list){
    const {position:p,normal:n,bindPoint:b}=m.geometry.attributes
    const normalMatrix=new Matrix3().getNormalMatrix(m.matrixWorld)
    const cloth=m.material.name.startsWith('Silver')
    const sock=m.material.name.startsWith('Rib')
    for(let j=0;j<p.count;j++){
      const i=start+j
      v.fromBufferAttribute(p,j).applyMatrix4(m.matrixWorld).toArray(xyz,i*3)
      v.fromBufferAttribute(n,j).applyMatrix3(normalMatrix).normalize().toArray(norm,i*3)
      kind[i]=cloth?2:sock?3:b?(b.getW(j)>.42||b.getY(j)>.585?1:4):0
    }
    for(const i of m.geometry.index.array)indices[index++]=start+i
  }
  return {list,xyz,norm,indices,count,kind}
}

export function camera({xyz,norm,indices,count,kind},resolution){
  const width=resolution
  const u=new Float32Array(count),v=u.slice(),z=u.slice(),face=u.slice()
  const depth=new Float32Array(width*width)
  const surface=new Uint8Array(width*width)
  function raster(){
    depth.fill(-Infinity)
    surface.fill(0)
    for(let j=0;j<indices.length;j+=3){
      const a=indices[j],b=indices[j+1],c=indices[j+2]
      const x=u[a],y=v[a],dx=u[b]-x,dy=v[b]-y,ex=u[c]-x,ey=v[c]-y
      const det=dx*ey-dy*ex
      if(Math.abs(det)<1e-5)continue
      const left=Math.ceil(Math.min(x,u[b],u[c])),right=Math.floor(Math.max(x,u[b],u[c]))
      const top=Math.ceil(Math.min(y,v[b],v[c])),bottom=Math.floor(Math.max(y,v[b],v[c]))
      const da=z[a],db=z[b]-da,dc=z[c]-da
      const bx=ey/det,by=-ex/det,cx=-dy/det,cy=dx/det
      for(let r=top;r<=bottom;r++){
        let B=(left-x)*bx+(r-y)*by,C=(left-x)*cx+(r-y)*cy
        for(let s=left;s<=right;s++,B+=bx,C+=cx){
          if(B<0||C<0||B+C>1)continue
          const h=r*width+s,d=da+db*B+dc*C
          if(d>depth[h]){
            depth[h]=d
            surface[h]=kind[B>.5?b:C>.5?c:a]
          }
        }
      }
    }
  }
  // Project from a point on the unit sphere. Positive yaw moves the
  // camera from the right flank toward the chest, as in the viewer.
  return function view(angle,y=0){
    const c=Math.cos(angle),s=Math.sin(angle),h=Math.sqrt(1-y*y)
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
    for(let i=0;i<count;i++){
      const j=i*3
      const f=s*xyz[j]+c*xyz[j+2]
      u[i]=c*xyz[j]-s*xyz[j+2]
      v[i]=y*f-h*xyz[j+1]
      z[i]=h*f+y*xyz[j+1]
      face[i]=h*(s*norm[j]+c*norm[j+2])+y*norm[j+1]
      left=Math.min(left,u[i]);right=Math.max(right,u[i])
      top=Math.min(top,v[i]);bottom=Math.max(bottom,v[i])
    }
    const scale=(width-5)/Math.max(right-left,bottom-top)
    for(let i=0;i<count;i++){
      u[i]=2+(u[i]-left)*scale
      v[i]=2+(v[i]-top)*scale
    }
    raster()
    const gap=i=>depth[Math.round(v[i])*width+Math.round(u[i])]-z[i]
    return {scale,width:(right-left)*scale,height:(bottom-top)*scale,u,v,z,face,gap,depth,surface,stride:width}
  }
}

// Diffuse scattered illumination by visibility, in the athlete's own
// coordinates. This remains stable through flips and under any camera.
export function ambient(model,samples=80){
  const {count}=model
  const view=camera(model,608)
  const amount=new Float32Array(count),total=amount.slice()
  for(let j=0;j<samples;j++){
    const elevation=1-2*(j+.5)/samples
    const {face,gap,scale}=view(j*2.399963229728653,elevation)
    // Even when a fold is open toward the ground, it can be screened
    // from the high windows. Keep a broad floor bounce in the integral.
    const sky=1+.61*elevation
    for(let i=0;i<count;i++){
      const cosine=face[i]
      if(cosine<=0)continue
      const cost=cosine*sky
      total[i]+=cost
      const d=gap(i)-.0013-.69/(cosine*scale)
      if(d>0)amount[i]+=cost*Math.min(1,d/.007)/(1+.94*d*d)
    }
  }
  for(let i=0;i<count;i++)amount[i]/=total[i]||1
  return soften(amount,model,4)
}

export function soften(values,{indices,list,count},passes=1){
  const tmp=new Float32Array(count),n=new Uint8Array(count)
  for(const i of indices)n[i]++
  for(let r=0;r<passes;r++){
    tmp.fill(0)
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i],b=indices[i+1],c=indices[i+2]
      tmp[a]+=values[b]+values[c]
      tmp[b]+=values[c]+values[a]
      tmp[c]+=values[a]+values[b]
    }
    for(let i=0;i<count;i++)if(n[i])values[i]+=.58*(.5*tmp[i]/n[i]-values[i])
    for(const {m,start} of list){
      if(!/^(Silver|Rib)/.test(m.material.name))continue
      const stride=m.material.name.startsWith('Silver')?73:61
      for(let i=start;i<start+m.geometry.attributes.position.count;i+=stride)
        values[i]=values[i+stride-1]=(values[i]+values[i+stride-1])*.5
    }
  }
  return values
}
