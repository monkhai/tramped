import {BoxGeometry,BufferAttribute} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'

// RoundedBoxGeometry starts with a (2n + 1) grid on each face and expands
// it into triangles. Within a face the repeated corners have identical
// positions, normals and UVs. Reuse that grid, keeping all face seams and
// the original triangle order. The boxes are merged into static batches.
const layouts=new Map()
function layout(segments){
  if(!layouts.has(segments)){
    const n=2*segments+1
    const grid=new BoxGeometry(1,1,1,n,n,n)
    const source=new Uint32Array(grid.attributes.position.count)
    for(let i=0;i<grid.index.count;i++)source[grid.index.getX(i)]=i
    layouts.set(segments,{index:grid.index,source})
  }
  return layouts.get(segments)
}

export function rigidBox(w,h,d,segments,radius){
  if(!radius)return new BoxGeometry(w,h,d)
  const box=new RoundedBoxGeometry(w,h,d,segments,radius)
  if(box.index)return box
  const {index,source}=layout(segments)
  for(const [name,{array,itemSize}] of Object.entries(box.attributes)){
    const packed=new Float32Array(source.length*itemSize)
    for(let i=0;i<source.length;i++){
      const offset=source[i]*itemSize
      for(let j=0;j<itemSize;j++)packed[i*itemSize+j]=array[offset+j]
    }
    box.setAttribute(name,new BufferAttribute(packed,itemSize))
  }
  return box.setIndex(index)
}
