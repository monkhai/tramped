import {math} from './runtime.js'

// The bed, its 120 anchors and the planted hands all receive the same
// heightAt function. Keep its field local to that apparatus, including
// when a replay and the live game render on the same page.
const surfaces=new WeakMap()
export function bedGrid(heightAt){
  const entry=surfaces.get(heightAt)
  return entry?.data[0]===1?entry.grid:null
}

export function bindBed(heightAt,position,normal,hx,hz,nx,nz){
  if(!math?.mesh||hx!==2.13||hz!==1.065)return null
  const {mesh}=math
  const n=position.count,lighting=!!math.normals
  const data=new Float64Array(144+(lighting?3*n:Math.ceil(3*n/2)))
  const points=new Float32Array(data.buffer,144*8,n*3)
  const normals=lighting&&new Float32Array(data.buffer,144*8+n*12,n*3)
  data[1]=n
  data[142]=nx;data[143]=nz
  points.set(position.array)
  surfaces.set(heightAt,{data,grid:data.subarray(2,142)})
  return (grid,depth,x,z)=>{
    if(grid){
      data[0]=1
      data.set(grid.data,2)
    }else{
      data[0]=8
      data[2]=depth;data[3]=x;data[4]=z;data[5]=hx;data[6]=hz;data[7]=nx;data[8]=nz
    }
    mesh(data)
    position.array.set(points)
    position.needsUpdate=true
    if(normals){
      normal.array.set(normals)
      normal.needsUpdate=true
    }
  }
}

export function bindSuspension(anchors,coils){
  if(!math?.mesh)return null
  const {mesh}=math
  const n=anchors.length,d=new Float64Array(144+12*n)
  d[0]=7;d[1]=n
  for(let i=0;i<n;i++)d.set(anchors[i],144+4*i)
  const result=new Float32Array(d.buffer,(144+4*n)*8,16*n)
  return heightAt=>{
    const field=surfaces.get(heightAt)
    if(!field?.data[0])return false
    const fall=field.data[0]===8
    d[142]=fall?1:0
    if(fall)for(let i=2;i<=6;i++)d[i]=field.data[i]
    else d.set(field.grid,2)
    mesh(d)
    coils.instanceMatrix.array.set(result)
    coils.instanceMatrix.needsUpdate=true
    coils.boundingSphere=null
    return true
  }
}
