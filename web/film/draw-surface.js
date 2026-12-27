import {BufferAttribute,BufferGeometry,DynamicDrawUsage} from 'three'
import {refreshNormals} from '../../pose/normals.js'

// Each layer borrows the same UVs, topology and baked lighting. Keep
// position and normal buffers separate so draws can be unwound without
// changing any input to the measuring rig, even after an interrupted pass.
export function upperLayer(rig){
  const mesh=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const source=mesh.geometry,{position,normal,bindPoint}=source.attributes
  const draw=new BufferGeometry().setIndex(source.index)
  const points=position.clone().setUsage(DynamicDrawUsage)
  const normals=normal.clone().setUsage(DynamicDrawUsage)
  Object.assign(draw.attributes,source.attributes,{position:points,normal:normals})
  source.addEventListener('dispose',()=>draw.dispose())
  return {mesh,source,position,normal,bindPoint,draw,points,normals}
}

// Include the neighbours of each moved vertex, then all the triangles
// incident on those neighbours. This gives the same normals at the edge
// as a full recomputation while skipping the unaffected area.
export function surfaceNormals(source,moved){
  const indices=source.index.array,count=source.attributes.position.count
  const affected=moved.slice()
  for(let k=0;k<indices.length;k+=3){
    const a=indices[k],b=indices[k+1],c=indices[k+2]
    if(moved[a]||moved[b]||moved[c])affected[a]=affected[b]=affected[c]=1
  }
  const map=new Int32Array(count).fill(-1),offsets=[],faces=[]
  function local(i){
    if(map[i]===-1){map[i]=offsets.length;offsets.push(3*i)}
    return map[i]
  }
  for(let i=0;i<count;i++)if(affected[i])local(i)
  const limit=offsets.length
  for(let k=0;k<indices.length;k+=3){
    const a=indices[k],b=indices[k+1],c=indices[k+2]
    if(affected[a]||affected[b]||affected[c])faces.push(local(a),local(b),local(c))
  }
  const patch=new BufferGeometry().setIndex(faces)
  const p=new Float32Array(3*offsets.length),n=new Float32Array(p.length)
  patch.setAttribute('position',new BufferAttribute(p,3))
  patch.setAttribute('normal',new BufferAttribute(n,3))
  return (points,normals)=>{
    for(let j=0,k=0;j<offsets.length;j++,k+=3){
      const i=offsets[j]
      p[k]=points[i];p[k+1]=points[i+1];p[k+2]=points[i+2]
    }
    refreshNormals(patch)
    for(let j=0,k=0;j<limit;j++,k+=3){
      const i=offsets[j]
      normals[i]=n[k];normals[i+1]=n[k+1];normals[i+2]=n[k+2]
    }
  }
}
