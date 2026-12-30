import {math} from './runtime.js'

// The bed, its anchors and the planted hands all receive the same
// heightAt function. Keep its field local to that apparatus, including
// when a replay and the live game render on the same page.
const surfaces=new WeakMap()
const streams=new WeakMap()
export function bedStream(position){
  return streams.get(position)
}
export function bedGrid(heightAt){
  const entry=surfaces.get(heightAt)
  return entry?.data[0]===1?entry.grid:null
}

// The web kernel keeps the packet in a private Wasm instance. JavaScriptCore
// hands a typed array directly to the native function. In both cases the
// renderer reads the output in place, including on an interrupted rebound.
function meshPacket(length){
  const {mesh,bindMesh}=math
  if(bindMesh)return bindMesh(new Float64Array(0),length)
  const data=new Float64Array(length)
  return {data,run:()=>mesh(data)}
}

export function bindBed(heightAt,position,normal,hx,hz,nx,nz){
  if(!math?.mesh||hx!==2.13||hz!==1.065)return null
  const n=position.count,lighting=!!(math.bedNormals||math.normals)
  const {data,run}=meshPacket(144+(lighting?Math.ceil(7*n/2)+1:Math.ceil(3*n/2)))
  const points=new Float32Array(data.buffer,data.byteOffset+144*8,n*3)
  data[1]=n
  data[142]=nx;data[143]=nz
  points.set(position.array)
  position.array=points
  if(lighting){
    const normals=new Float32Array(data.buffer,points.byteOffset+points.byteLength,n*3)
    normals.set(normal.array)
    normal.array=normals
    // arenaMesh publishes Y and its two extrema in the same allocation.
    const heights=new Float32Array(data.buffer,normals.byteOffset+normals.byteLength,n+2)
    streams.set(position,{values:heights.subarray(0,n),bounds:heights.subarray(n)})
  }
  surfaces.set(heightAt,{data,grid:data.subarray(2,142)})
  return (grid,depth,x,z)=>{
    if(grid){
      data[0]=1
      data.set(grid.data,2)
    }else{
      data[0]=8
      data[2]=depth;data[3]=x;data[4]=z;data[5]=hx;data[6]=hz;data[7]=nx;data[8]=nz
    }
    run()
    position.needsUpdate=true
    if(lighting)normal.needsUpdate=true
  }
}

// Match soleSupport against the final rendered triangles. WebGL already
// keeps a dense Y plane. The Metal bed has interleaved positions instead.
// Neither layout needs a per-vertex conversion in JavaScript.
export function bindSoleSheet(socks,bed){
  if(!math?.mesh)return null
  const {width,height,widthSegments:nx,heightSegments:nz}=bed.geometry.parameters
  const position=bed.geometry.attributes.position
  const stream=bedStream(position)
  const grid=stream?.values??position.array
  const stride=stream?1:3
  const n=socks[0].geometry.attributes.position.count
  if(!(width>0&&height>0)||!Number.isInteger(n)||n<1||n>100000||!Number.isInteger(nx)||nx<1||nx>2048||
    !Number.isInteger(nz)||nz<1||nz>2048||grid.length!==(nx+1)*(nz+1)*stride||
    !(grid instanceof Float32Array)||socks.some(sock=>{
      const p=sock.geometry.attributes.position
      return p.count!==n||!(p.array instanceof Float32Array)||p.array.length!==3*n
    }))return null
  const boxes=1+Math.ceil(n/32)
  const {data,run}=meshPacket(44+3*n+Math.ceil(grid.length/2)+12*boxes)
  data.set([9,0,0,nx,nz,nx/width,nz/height,n,stride])
  const buffer=new Float32Array(data.buffer,data.byteOffset+44*8,6*n+grid.length)
  const versions=[-1,-1],arrays=[]
  return (x,lift)=>{
    data[1]=x
    data[2]=lift
    data[9]=0
    for(let i=0;i<2;i++){
      const sock=socks[i],p=sock.geometry.attributes.position
      data.set(sock.matrixWorld.elements,12+16*i)
      if(arrays[i]!==p.array||versions[i]!==p.version){
        data[9]|=1<<i
        buffer.set(p.array,3*n*i)
        arrays[i]=p.array
        versions[i]=p.version
      }
    }
    buffer.set(grid,6*n)
    run()
    return data[2]
  }
}

export function bindSuspension(anchors,coils){
  if(!math?.mesh)return null
  const n=anchors.length,{data:d,run}=meshPacket(144+12*n)
  d[0]=7;d[1]=n
  for(let i=0;i<n;i++)d.set(anchors[i],144+4*i)
  coils.instanceMatrix.array=new Float32Array(d.buffer,d.byteOffset+(144+4*n)*8,16*n)
  return heightAt=>{
    const field=surfaces.get(heightAt)
    if(!field?.data[0])return false
    const fall=field.data[0]===8
    d[142]=fall?1:0
    if(fall)for(let i=2;i<=6;i++)d[i]=field.data[i]
    else d.set(field.grid,2)
    run()
    coils.instanceMatrix.needsUpdate=true
    coils.boundingSphere=null
    return true
  }
}
