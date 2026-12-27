import {DataUtils} from 'three'

// The asset-free path is a constant half-grey field. Game interiors
// supply independent exposed, scene-linear RGBE panoramas.
const neutral=new Uint8Array(8).fill(128)

function decode(data,p,image,i){
  const e=image[i+3],scale=e===0?0:2**(e-136)
  data[p]=image[i]*scale
  data[p+4]=image[i+1]*scale
  data[p+8]=image[i+2]*scale
}

// A 128x64 panorama has 4096 antipodal pairs. Only one member of each
// pair lies in the receiving hemisphere. Its colour in both venues fits
// in one 64-byte record with the direction, solid angle and opposite RGB.
// Smaller 2:1 pairs use the same quadrature for offline lighting studies.
function sources(probes){
  const length=probes?.[0]?.length
  const height=Math.sqrt(length/8),width=2*height
  if(!Array.isArray(probes)||!probes.length||probes.length%2||
    !probes.every(probe=>probe instanceof Uint8Array&&probe.length===length)||
    !Number.isInteger(height)||height<1||height>64)
    throw Error('Expected pairs of matching 2:1 RGBE probes up to 128x64')
  const count=width*height/2,pairs=probes.length/2
  const data=new Float32Array(count*16*pairs)
  for(let i=0;i<count;i++){
    const row=Math.floor(i/width),col=i%width
    const opposite=(height-1-row)*width+(col+height)%width
    // Top is +Y. The middle looks down -Z, with +X to its right.
    const theta=Math.PI*(row+.5)/height,phi=2*Math.PI*((col+.5)/width-.5)
    const radius=Math.sin(theta)
    const x=radius*Math.sin(phi),y=Math.cos(theta),z=-radius*Math.cos(phi)
    // Pixel solid angle is proportional to sin(theta) exactly. The
    // common factor cancels when normalizing each lobe.
    for(let pair=0;pair<pairs;pair++){
      const p=16*(pair*count+i)
      data[p]=x
      data[p+1]=y
      data[p+2]=z
      data[p+3]=radius
      const first=probes[2*pair],second=probes[2*pair+1]
      decode(data,p+4,first,i*4)
      decode(data,p+5,second,i*4)
      decode(data,p+6,first,opposite*4)
      decode(data,p+7,second,opposite*4)
    }
  }
  return data
}

// Stack rooms vertically with three octahedral lobes across (steel,
// vinyl, diffuse). Copy opposite edge taps into the one-texel gutter so
// bilinear sampling agrees on both sides of a fold, even for hot lights.
// All four corners meet at -Z.
function atlas(pixels,size){
  const side=size+2,stride=3*side
  const rooms=pixels.length/(side*stride*4)
  for(let room=0;room<rooms;room++)for(let lobe=0;lobe<3;lobe++){
    const base=(room*stride+lobe)*side
    function copy(x,y,u,v){
      const src=(base+v*stride+u)*4
      pixels.copyWithin((base+y*stride+x)*4,src,src+4)
    }
    for(let i=1;i<=size;i++){
      const j=side-1-i
      copy(i,0,j,1)
      copy(i,size+1,j,size)
      copy(0,i,1,j)
      copy(size+1,i,size,j)
    }
    copy(0,0,size,size)
    copy(size+1,0,1,size)
    copy(0,size+1,size,1)
    copy(size+1,size+1,1,1)
  }
  return {pixels,size}
}

// For V=N the GGX distribution uses (N·H)²=(1+N·L)/2. Its constant
// factor cancels on normalization. The diffuse lobe returns E / pi.
// Pack two half floats per word without requiring shader-f16 arithmetic.
const size=128
const compute=`
  struct Ray { direction: vec4f, red: vec4f, green: vec4f, blue: vec4f }
  @group(0) @binding(0) var<storage,read> rays: array<Ray>;
  @group(0) @binding(1) var<storage,read_write> atlas: array<vec2u>;
  const side=${size+2}u;
  fn encode(light: vec3f) -> vec2u {
    let rgb=min(light,vec3f(65504.));
    return vec2u(pack2x16float(rgb.xy),pack2x16float(vec2f(rgb.z,1.)));
  }
  @compute @workgroup_size(8,8)
  fn bake(@builtin(global_invocation_id) pixel: vec3u, @builtin(num_workgroups) groups: vec3u){
    if(any(pixel.xy>=vec2u(side-2u))){return;}
    let p=(vec2f(pixel.xy)+.5)*2./f32(side-2u)-1.;
    let h=1.-abs(p.x)-abs(p.y);
    let n=normalize(vec3f(p-sign(p)*max(-h,0.),h));
    // One workgroup layer per pair. Independent ranges share the
    // compiled pipeline, command buffer and readback.
    let count=arrayLength(&rays)/groups.z;
    let start=pixel.z*count;
    var first=mat3x3f();
    var second=mat3x3f();
    var weight=vec3f();
    for(var i=start;i<start+count;i++){
      let ray=rays[i];
      let facing=dot(n,ray.direction.xyz);
      let cosine=abs(facing);
      let d=1.-vec3f(.992,.94,0.)*(.5+.5*cosine);
      let w=ray.direction.w*cosine/(d*d);
      let r=select(ray.red.xy,ray.red.zw,facing<0.);
      let g=select(ray.green.xy,ray.green.zw,facing<0.);
      let b=select(ray.blue.xy,ray.blue.zw,facing<0.);
      weight+=w;
      for(var j=0u;j<3u;j++){
        first[j]+=vec3f(r.x,g.x,b.x)*w[j];
        second[j]+=vec3f(r.y,g.y,b.y)*w[j];
      }
    }
    for(var j=0u;j<3u;j++){
      let row=pixel.y+1u+2u*side*pixel.z;
      let idx=(3u*row+j)*side+pixel.x+1u;
      atlas[idx]=encode(first[j]/weight[j]);
      atlas[idx+3u*side*side]=encode(second[j]/weight[j]);
    }
  }
`

async function filter(device,data,pairs,{wait,check}){
  const bytes=pairs*6*(size+2)**2*8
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
    const output=allocate(bytes,STORAGE|COPY_SRC)
    const read=allocate(bytes,MAP_READ|COPY_DST)
    device.queue.writeBuffer(source,0,data)
    const pipeline=await wait(device.createComputePipelineAsync({
      label:'Prefilter interior radiance',layout:'auto',
      compute:{module:device.createShaderModule({code:compute}),entryPoint:'bake'}
    }))
    check()
    const binding=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:{buffer:source}},{binding:1,resource:{buffer:output}}
    ]})
    const encoder=device.createCommandEncoder()
    const pass=encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0,binding)
    pass.dispatchWorkgroups(Math.ceil(size/8),Math.ceil(size/8),pairs)
    pass.end()
    encoder.copyBufferToBuffer(output,0,read,0,bytes)
    device.queue.submit([encoder.finish()])
    const errors=await wait(Promise.all(scopes.map(()=>device.popErrorScope())))
    check()
    const error=errors.find(Boolean)
    if(error)throw error
    await wait(read.mapAsync(GPUMapMode.READ))
    check()
    const pixels=new Uint16Array(read.getMappedRange()).slice()
    read.unmap()
    return atlas(pixels,size)
  }finally{
    for(const buffer of buffers)buffer.destroy()
  }
}

function accumulate(sum,k,data,i,w){
  sum[k]+=w
  sum[k+1]+=data[i]*w
  sum[k+2]+=data[i+4]*w
  sum[k+3]+=data[i+8]*w
  sum[k+4]+=data[i+1]*w
  sum[k+5]+=data[i+5]*w
  sum[k+6]+=data[i+9]*w
}

// Same rays and integrand on a smaller grid for offline files, disabled
// WebGPU and adapter loss. Share the dot product between all six tiles.
function portablePair(data,pixels,size){
  const side=size+2
  const sum=new Float64Array(21)
  for(let row=1;row<=size;row++)for(let col=1;col<=size;col++){
    let x=(col-.5)*2/size-1,y=(row-.5)*2/size-1
    let z=1-Math.abs(x)-Math.abs(y)
    x+=Math.sign(x)*Math.min(0,z)
    y+=Math.sign(y)*Math.min(0,z)
    const inv=1/Math.hypot(x,y,z)
    x*=inv;y*=inv;z*=inv
    sum.fill(0)
    for(let i=0;i<data.length;i+=16){
      const facing=x*data[i]+y*data[i+1]+z*data[i+2]
      const c=Math.abs(facing),w=c*data[i+3],p=i+(facing<0?6:4)
      const narrow=1-.992*(.5+.5*c),broad=1-.94*(.5+.5*c)
      accumulate(sum,0,data,p,w/(narrow*narrow))
      accumulate(sum,7,data,p,w/(broad*broad))
      accumulate(sum,14,data,p,w)
    }
    for(let j=0;j<3;j++)for(let room=0;room<2;room++){
      const k=((3*(row+room*side)+j)*side+col)*4
      const src=j*7+room*3+1
      for(let i=0;i<3;i++)pixels[k+i]=DataUtils.toHalfFloat(Math.min(65504,sum[src+i]/sum[j*7]))
      pixels[k+3]=0x3c00
    }
  }
}

export async function radiance(gpu=globalThis.navigator?.gpu,probes=[neutral,neutral]){
  const data=sources(probes),pairs=probes.length/2
  if(gpu){
    // A single deadline covers adapter discovery through readback. Race
    // each await so a stalled native operation cannot hold the buffers or
    // resume the filter after the caller has switched to CPU lighting.
    let device,timer,stop,reason
    const stopped=new Promise((_,reject)=>{
      stop=error=>{reason=error;reject(error)}
      timer=setTimeout(()=>stop(Error('WebGPU lighting timed out')),2500)
    })
    // A request can win its race just before cancellation. Check again
    // in the continuation that will use the result, before touching the GPU.
    const deadline={
      wait:request=>Promise.race([stopped,request]),
      check(){if(reason)throw reason}
    }
    try{
      const adapter=await deadline.wait(gpu.requestAdapter({powerPreference:'high-performance'}))
      deadline.check()
      if(adapter){
        // requestDevice cannot be cancelled. A late device is never adopted.
        await deadline.wait(adapter.requestDevice().then(acquired=>{
          if(reason)acquired.destroy()
          else device=acquired
        }))
        deadline.check()
        device.lost.then(info=>stop(Error(info?.message||'Lighting device lost')),stop)
        const result=await filter(device,data,pairs,deadline)
        deadline.check()
        // Every texel must be written and RGB must be finite, nonnegative
        // half floats. Do not bind a partially cleared or invalid readback.
        const {pixels}=result
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i+3]!==0x3c00||pixels[i]>=0x7c00||pixels[i+1]>=0x7c00||pixels[i+2]>=0x7c00)
            throw Error('Incomplete or invalid lighting atlas')
        }
        return result
      }
    }catch(error){
      console.warn('Using CPU lighting for this session.',error)
    }finally{
      clearTimeout(timer)
      device?.destroy()
    }
  }
  const grid=64,words=6*(grid+2)**2*4,rays=data.length/pairs
  const pixels=new Uint16Array(words*pairs)
  for(let p=0;p<pairs;p++){
    portablePair(data.subarray(p*rays,(p+1)*rays),pixels.subarray(p*words,(p+1)*words),grid)
  }
  return atlas(pixels,grid)
}

export const probeShader=`
  uniform sampler2D lightAtlas;
  uniform float probeSize,competition;
  uniform vec2 roomOrigin;
  vec3 hallLight(vec3 dir,float lobe){
    vec3 n=dir/(abs(dir.x)+abs(dir.y)+abs(dir.z));
    vec2 uv=n.z<0.?(1.-abs(n.yx))*mix(vec2(-1.),vec2(1.),step(0.,n.xy)):n.xy;
    uv=((uv*.5+.5)*probeSize+1.)/(probeSize+2.);
    vec2 pixel=(uv+vec2(lobe,roomOrigin.x))*(probeSize+2.);
    return texture2D(lightAtlas,pixel/vec2(textureSize(lightAtlas,0))).rgb;
  }
`
