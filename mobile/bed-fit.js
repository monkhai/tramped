import {Vector3} from 'three'
import {upperWeight} from '../web/cast/palette.js'
import {sculptPoint} from '../web/cast/shoulder.js'

// Draw-only operations run on the simulation worker. One typed array per
// operation keeps JSCore pointers local to a single synchronous call. The
// physics sheet and the foot fit always read the unmodified source bed.
export function bindMesh(input,extra,skin,positions,indices){
  const data=new Float64Array(input.length+extra)
  data.set(input)
  let surface
  if(positions){
    if(skin||input[0]!==3)throw Error('Expected a contact sole')
    const p=new Float32Array(data.buffer,input.byteLength,positions.length)
    p.set(positions)
    surface={p,n:new Float32Array(p.length),index:indices}
  }
  return {data,surface,run:()=>globalThis.arenaMesh(data)}
}

export function bedFit(bed){
  if(!__PACKED__||!globalThis.arenaFit)return {}
  const {width,height,widthSegments:nx,heightSegments:nz}=bed.geometry.parameters
  const position=bed.geometry.attributes.position
  const run=globalThis.arenaFit
  const n=position.array.length
  const packet=(type,length)=>{
    const d=new Float64Array(24+Math.ceil((n+length)/2))
    d.set([type,nx,nz,width,height])
    return {d,points:new Float32Array(d.buffer,24*8,n),tail:new Float32Array(d.buffer,24*8+n*4,length)}
  }
  const soles=new WeakMap()
  function gap(sock,local,x,z){
    const p=sock.geometry.attributes.position
    if(!soles.has(p))soles.set(p,packet(1,p.array.length))
    const {d,points,tail}=soles.get(p)
    points.set(position.array)
    tail.set(p.array)
    d[5]=p.count
    d[6]=x;d[7]=z
    d.set(local.elements,8)
    return run(d)
  }
  const work=packet(2,n)
  function pull(source,dest,rows){
    const {d,points,tail}=work
    d[0]=2;d[5]=rows
    points.set(source)
    const peak=run(d)
    dest.set(tail)
    return peak
  }
  // Reuse the normals scratch space while rounding the cavity. Keep
  // the profile in doubles and write only to the drawn cloth.
  const profile=24+Math.ceil(n/2)
  function lift(source,slope,radius,first,last,rows,reach,side,depth,weight){
    const {d,points}=work
    d[0]=5;d[5]=rows;d[6]=first;d[7]=last
    d[8]=reach;d[9]=side;d[10]=depth;d[11]=weight
    d.set(slope,profile)
    d.set(radius,profile+slope.length)
    points.set(source)
    if(run(d)!==1)throw Error('Invalid bed profile')
    source.set(points)
  }
  function light(source,dest,rows){
    const {d,points,tail}=work
    d[0]=3;d[5]=rows
    points.set(source)
    if(rows<nz)tail.set(dest)
    run(d)
    dest.set(tail)
  }
  // Batch either a shadow cross-section or the entire seat imprint. Copy
  // the bind positions again on a kit refit. The sparse corrective rows
  // still use the web sculpt before applying the shared joint transforms.
  function section(geometry,samples,palette){
    const {position,castRow,castIndex,castWeight}=geometry.attributes
    const corrected=[],point=new Vector3()
    const bones=palette.uniform.value
    const start=3+bones.length
    const d=new Float64Array(start+15*samples.length)
    const result=d.subarray(start+12*samples.length)
    d.set([4,samples.length,bones.length/8])
    for(let i=0;i<samples.length;i++){
      const v=samples[i]
      if(castRow.array[v])corrected.push(i)
      for(let j=0;j<4;j++){
        d[start+12*i+3+j]=castIndex.getComponent(v,j)
        d[start+12*i+7+j]=castWeight.getComponent(v,j)
      }
    }
    let version=-1
    return ()=>{
      if(position.version!==version){
        for(let i=0;i<samples.length;i++){
          // Use the bind height, before the cap sculpt moves the sleeve.
          d[start+12*i+11]=upperWeight(position.getY(samples[i]))
          for(let j=0;j<3;j++)d[start+12*i+j]=position.array[3*samples[i]+j]
        }
        version=position.version
      }
      for(const i of corrected){
        const v=samples[i]
        point.fromBufferAttribute(position,v)
        sculptPoint(geometry,v,palette.capWeights.value,point,palette.toePoint.value)
        point.toArray(d,start+12*i)
      }
      d.set(bones,3)
      if(run(d)!==1)throw Error('Invalid bed contact section')
      return result
    }
  }
  // Return a compact list of (column, row, depth) for the JS stamp.
  function contact(geometry,samples,palette,radius){
    const pose=section(geometry,samples,palette)
    const offset=24+3*samples.length
    const d=new Float64Array(offset+Math.ceil(n/2))
    const cloth=new Float32Array(d.buffer,offset*8,n)
    d.set([6,nx,nz,width,height,samples.length,radius])
    return (matrix,source)=>{
      d.set(matrix.elements,8)
      d.set(pose(),24)
      cloth.set(source)
      const count=run(d)
      if(!(count>=0&&count<=samples.length))throw Error('Invalid seat contact')
      return d.subarray(24,24+3*count)
    }
  }
  return {gap,pull,lift,light,section,contact}
}
