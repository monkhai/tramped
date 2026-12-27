// One light field per hall. Each equally weighted Fibonacci direction
// carries radiance for both rooms. The gym has a warm floor and four
// clerestories. In competition the upper bowl is dark and the lamp banks
// run along the long axis. All colours are linear, including the overbrights.
const count=4096
const bell=x=>Math.exp(-x*x)
function sources(){
  const samples=new Float32Array(count*12)
  for(let i=0;i<count;i++){
    const y=(i+.5)*2/count-1,r=Math.sqrt(1-y*y),a=i*2.399963229728653
    const x=r*Math.cos(a),z=r*Math.sin(a),p=i*12
    const u=1/Math.max(.04,y),sx=x*u,sz=z*u
    const lights=(bell((Math.abs(sz)-.49)*12)+bell((Math.abs(sz)-1.17)*9))*
      Math.max(0,1-sx*sx*.24)*(.82+.18*Math.cos(25*sx))*(y>0?1:0)
    const wall=15.8/Math.max(.01,-z),wx=Math.abs(x)*wall
    const pane=bell((wall*y-2.32)*.45)*(bell((wx-6.5)*.76)+bell((wx-10.48)*.76))
    // Low-angle reflections in the landing cover see the bridge above
    // the rear seats, then the two illuminated panels beside the desk.
    // Project onto their planes from the centre of the competition deck.
    const rear=Math.max(0,-z),slope=Math.abs(x)/Math.max(.04,rear)
    const bridge=rear*bell((y-.37*rear)*22)*(.32+.68*Math.cos(34.5*slope)**4)
    const board=rear*bell((y-.02*rear)*18)*bell((slope-.76)*4)
    const floor=Math.min(1,Math.max(0,(-y-.04)*3)),up=Math.max(0,y)
    samples.set([x,y,z,0,
      .195+.39*floor+.10*up+3.28*pane+.80*lights,
      .169+.22*floor+.14*up+3.52*pane+.86*lights,
      .142+.10*floor+.19*up+3.77*pane+.91*lights,0,
      .031+.10*floor+.069*up+3.85*lights+1.37*bridge+.17*board,
      .045+.21*floor+.077*up+4.02*lights+1.58*bridge+.28*board,
      .078+.36*floor+.092*up+4.18*lights+2.06*bridge+.50*board,0],p)
  }
  return samples
}

// Two octahedral maps stacked vertically, three lobes across (steel,
// vinyl, diffuse). The one-texel gutter extends across each octahedron
// fold. No hardware mip chain is needed. For V=N the GGX distribution
// uses (N·H)²=(1+N·L)/2. Its constant factor cancels on normalization.
const size=128
const compute=`
  struct Ray { direction: vec4f, gym: vec4f, arena: vec4f }
  @group(0) @binding(0) var<storage,read> rays: array<Ray>;
  @group(0) @binding(1) var<storage,read_write> atlas: array<u32>;
  const side=${size+2}u;
  @compute @workgroup_size(8,8)
  fn bake(@builtin(global_invocation_id) pixel: vec3u){
    if(any(pixel.xy>=vec2u(side))){return;}
    let p=(vec2f(pixel.xy)-.5)*2./f32(side-2u)-1.;
    let h=1.-abs(p.x)-abs(p.y);
    let n=normalize(vec3f(p-sign(p)*max(-h,0.),h));
    var gym=mat3x3f();
    var arena=mat3x3f();
    var weight=vec3f();
    for(var i=0u;i<arrayLength(&rays);i++){
      let ray=rays[i];
      let cosine=max(0.,dot(n,ray.direction.xyz));
      let d=1.-vec3f(.992,.94,0.)*(.5+.5*cosine);
      let w=cosine/(d*d);
      weight+=w;
      for(var j=0u;j<3u;j++){
        gym[j]+=ray.gym.xyz*w[j];
        arena[j]+=ray.arena.xyz*w[j];
      }
    }
    for(var j=0u;j<3u;j++){
      let idx=(3u*pixel.y+j)*side+pixel.x;
      atlas[idx]=pack4x8unorm(vec4f(gym[j]/(weight[j]*2.),1.));
      atlas[idx+3u*side*side]=pack4x8unorm(vec4f(arena[j]/(weight[j]*2.),1.));
    }
  }
`

async function filter(device,data){
  const bytes=6*(size+2)**2*4
  const buffers=[]
  function allocate(size,usage){
    const buffer=device.createBuffer({size,usage})
    buffers.push(buffer)
    return buffer
  }
  const {STORAGE,COPY_DST,COPY_SRC,MAP_READ}=GPUBufferUsage
  const scopes=['validation','out-of-memory','internal']
  try{
    for(const type of scopes)device.pushErrorScope(type)
    const source=allocate(data.byteLength,STORAGE|COPY_DST)
    const atlas=allocate(bytes,STORAGE|COPY_SRC)
    const read=allocate(bytes,MAP_READ|COPY_DST)
    device.queue.writeBuffer(source,0,data)
    const pipeline=await device.createComputePipelineAsync({
      label:'Prefilter arena and gym radiance',layout:'auto',
      compute:{module:device.createShaderModule({code:compute}),entryPoint:'bake'}
    })
    const binding=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:{buffer:source}},{binding:1,resource:{buffer:atlas}}
    ]})
    const encoder=device.createCommandEncoder()
    const pass=encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0,binding)
    pass.dispatchWorkgroups(Math.ceil((size+2)/8),Math.ceil((size+2)/8))
    pass.end()
    encoder.copyBufferToBuffer(atlas,0,read,0,bytes)
    device.queue.submit([encoder.finish()])
    const errors=await Promise.all(scopes.map(()=>device.popErrorScope()))
    const error=errors.find(Boolean)
    if(error)throw error
    await read.mapAsync(GPUMapMode.READ)
    const pixels=new Uint8Array(read.getMappedRange()).slice()
    read.unmap()
    return {pixels,size}
  }finally{
    for(const buffer of buffers)buffer.destroy()
  }
}

// Same integrand on a smaller grid for offline files, disabled WebGPU and
// adapter loss. Computing both rooms up front keeps venue switches synchronous.
function portable(data){
  const size=32,side=size+2
  const pixels=new Uint8ClampedArray(6*side*side*4)
  const sum=new Float64Array(7)
  for(let row=0;row<side;row++)for(let col=0;col<side;col++){
    let x=(col-.5)*2/size-1,y=(row-.5)*2/size-1
    const z=1-Math.abs(x)-Math.abs(y)
    x+=Math.sign(x)*Math.min(0,z)
    y+=Math.sign(y)*Math.min(0,z)
    const length=Math.hypot(x,y,z)
    for(let j=0;j<3;j++){
      sum.fill(0)
      const spread=[.992,.94,0][j]
      for(let i=0;i<data.length;i+=12){
        const c=(x*data[i]+y*data[i+1]+z*data[i+2])/length
        if(c<=0)continue
        const d=1-spread*(.5+.5*c),w=c/(d*d)
        sum[0]+=w
        sum[1]+=data[i+4]*w;sum[2]+=data[i+5]*w;sum[3]+=data[i+6]*w
        sum[4]+=data[i+8]*w;sum[5]+=data[i+9]*w;sum[6]+=data[i+10]*w
      }
      for(let room=0;room<2;room++){
        const k=((3*(row+room*side)+j)*side+col)*4
        for(let i=0;i<3;i++)pixels[k+i]=127.5*sum[1+room*3+i]/sum[0]
        pixels[k+3]=255
      }
    }
  }
  return {pixels:new Uint8Array(pixels.buffer),size}
}

export async function radiance(gpu=globalThis.navigator?.gpu){
  const data=sources()
  if(gpu){
    let device
    try{
      const adapter=await gpu.requestAdapter({powerPreference:'high-performance'})
      if(adapter){
        device=await adapter.requestDevice()
        // A device can already be lost when requestDevice resolves.
        // Leave the cancelled readback to release its own buffers.
        const result=await Promise.race([
          filter(device,data),
          device.lost.then(info=>{throw Error(info.message||'Lighting device lost')})
        ])
        if(result.pixels[3]===255)return result
      }
    }catch(error){
      console.warn('Using CPU lighting for this session.',error)
    }finally{
      device?.destroy()
    }
  }
  return portable(data)
}

export const probeShader=`
  uniform sampler2D lightAtlas;
  uniform float probeSize,competition;
  vec3 hallLight(vec3 dir,float lobe){
    vec3 n=dir/(abs(dir.x)+abs(dir.y)+abs(dir.z));
    vec2 uv=n.z<0.?(1.-abs(n.yx))*mix(vec2(-1.),vec2(1.),step(0.,n.xy)):n.xy;
    uv=((uv*.5+.5)*probeSize+1.)/(probeSize+2.);
    return 2.*texture2D(lightAtlas,(uv+vec2(lobe,competition))/vec2(3.,2.)).rgb;
  }
`
