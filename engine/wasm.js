// All engines can run offline. Each game gets a private instance. A call is
// synchronous and does not retain pointers into its caller's typed arrays.
export function createKernel(bytes){
  const module=new WebAssembly.Module(bytes)
  const instantiate=()=>new WebAssembly.Instance(module,{Math}).exports
  const core=instantiate()
  const {memory}=core,base=core.__heap_base.value
  function reserve(bytes){
    const extra=bytes+base-memory.buffer.byteLength
    if(extra>0)memory.grow(Math.ceil(extra/65536))
  }

  // Reuse a single staging area even when alternating between two beds.
  // Refresh cached views after growth. The caller keeps ownership of the
  // original array and all snapshots remain valid after later calls.
  function exchange(fn,Type,first=0,end=Infinity){
    let work,result
    return packet=>{
      if(!work||work.length!==packet.length||work.buffer!==memory.buffer){
        reserve(packet.byteLength)
        work=new Type(memory.buffer,base,packet.length)
        result=work.subarray(first,end)
      }
      work.set(packet)
      fn(base,packet.length)
      packet.set(result,first)
    }
  }
  function storage(worker,offset,length){
    const pages=Math.ceil((offset+length*8-worker.memory.buffer.byteLength)/65536)
    if(pages>0)worker.memory.grow(pages)
    return new Float64Array(worker.memory.buffer,offset,length)
  }
  // The feet move with the ankle matrices. Keep their profile in place
  // between queries, even when a different rig or bed grows its buffers.
  function bindSupport(length){
    const worker=instantiate()
    const data=storage(worker,base,length)
    return {data,run:()=>worker.arenaSupport(base,length)}
  }
  // Bind immutable cuts and weights once. These larger buffers have a
  // fixed lifetime tied to the mesh. They never alias the physics scratch
  // space and are collected when the game releases its mesh.
  function bindMesh(input,extra,skin){
    const worker=instantiate()
    const offset=base+(skin?.byteLength??0)
    const length=input.length+extra
    const data=storage(worker,offset,length)
    const {buffer}=data
    data.set(input)
    const weights=skin&&new Float64Array(buffer,base,skin.length)
    if(skin)weights.set(skin)
    const runMesh=()=>worker.arenaMesh(offset,length)
    return {
      data,weights,
      floats:(start,count)=>new Float32Array(buffer,offset+input.byteLength+4*start,count),
      run:skin?()=>worker.arenaTorso(base,skin.length,offset,length):runMesh,
      runMesh
    }
  }
  return {
    bindMesh,bindSupport,
    normals(p,n,indices){
      if(!(p instanceof Float32Array&&n instanceof Float32Array&&p.length===n.length&&
          (indices instanceof Uint16Array||indices instanceof Uint32Array)))return false
      const width=indices.BYTES_PER_ELEMENT,output=base+p.byteLength,index=output+n.byteLength
      reserve(2*p.byteLength+indices.byteLength)
      new Float32Array(memory.buffer,base,p.length).set(p)
      new indices.constructor(memory.buffer,index,indices.length).set(indices)
      core.arenaNormals(base,output,index,p.length/3,indices.length,width)
      n.set(new Float32Array(memory.buffer,output,n.length))
      return true
    },
    bounds(p,sphere){
      if(!(p instanceof Float32Array))return false
      reserve(p.byteLength+32)
      new Float32Array(memory.buffer,base+32,p.length).set(p)
      core.arenaBounds(base+32,p.length/3,base)
      const output=new Float64Array(memory.buffer,base,4)
      sphere.center.fromArray(output)
      sphere.radius=output[3]
      return true
    },
    step:exchange(core.arenaStep,Float64Array,0,840),
    mass:exchange(core.arenaMass,Float64Array,3,7),
    mesh:exchange(core.arenaMesh,Float64Array)
  }
}
