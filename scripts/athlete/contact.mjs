import {soften} from './project.mjs'

// Small separations where one body part rests against another disappear
// in an overhead shadow map. Bake a second, short-range visibility term
// using the actual opposing surfaces. A mesh can never shadow itself here.
export function contact(model){
  const {list,count,xyz,norm}=model
  const light=new Float32Array(count),region=new Uint8Array(count)
  const grid=new Map(),occupied=new Set()
  const cell=(x,y,z)=>x+256*(y+256*z)
  // Each sample is a distinct 6 mm cell on a surface. Skip hair and
  // adjacent body sections such as the waistband and ankle openings.
  for(const {m,start} of list){
    const {position:p,bindPoint:b}=m.geometry.attributes
    const trousers=m.material.name.startsWith('Silver')
    const head=m.name==='Featureless study head'
    if(!trousers&&!head&&!b)continue
    for(let j=0;j<p.count;j++){
      const i=j+start,k=3*i
      const arm=b&&b.getW(j)>.62
      const h=b?b.getY(j):0
      if(b&&!arm&&(h<.155||h>.535))continue
      const tag=trousers?1:head?2:arm?(b.getZ(j)>0?3:4):5
      region[i]=tag
      const x=xyz[k],y=xyz[k+1],z=xyz[k+2]
      const id=Math.round(x*164)+512*(Math.round(y*164)+512*(Math.round(z*164)+512*tag))
      if(occupied.has(id))continue
      occupied.add(id)
      const key=cell(Math.floor(x*20),Math.floor(y*20),Math.floor(z*20))
      if(!grid.has(key))grid.set(key,[])
      grid.get(key).push(i)
    }
  }
  for(let i=0;i<count;i++){
    const tag=region[i]
    if(!tag)continue
    const k=3*i,x=xyz[k],y=xyz[k+1],z=xyz[k+2]
    const idx=cell(Math.floor(x*20),Math.floor(y*20),Math.floor(z*20))
    let best=0
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let c=-1;c<=1;c++){
      const bucket=grid.get(idx+cell(a,b,c))
      if(!bucket)continue
      for(const j of bucket){
        const other=region[j]
        if(tag===other||(tag===1&&other===5)||(tag===5&&other===1))continue
        const q=j*3
        const dx=xyz[q]-x,dy=xyz[q+1]-y,dz=xyz[q+2]-z
        const d2=dx*dx+dy*dy+dz*dz
        if(d2>=.0025)continue
        const facing=dx*norm[k]+dy*norm[k+1]+dz*norm[k+2]
        if(facing<-.0025)continue
        const n=.002+Math.sqrt(d2)
        const amount=Math.max(0,.25+.75*facing/n)
        const weight=(1-d2/.0025)/(1+d2/.00066)
        best=Math.max(best,weight*amount)
      }
    }
    light[i]=best
  }
  return soften(light,model,2)
}
