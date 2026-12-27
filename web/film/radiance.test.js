import test from 'node:test'
import assert from 'node:assert/strict'
import {DataUtils} from 'three'
import {radiance} from '../visuals/radiance.js'

function panorama(height,texel){
  const width=2*height,bytes=new Uint8Array(width*height*4)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    bytes.set(texel(x,y),4*(y*width+x))
  }
  return bytes
}

function sample({size,pixels},room,lobe,x,y){
  const side=size+2
  const offset=4*((room*side+y)*3*side+lobe*side+x)
  return [0,1,2].map(i=>DataUtils.fromHalfFloat(pixels[offset+i]))
}

// The six cardinal directions lie precisely between four atlas texels.
// Include the gutter in the interpolation, as LinearFilter does.
function axis(atlas,room,lobe,x,y){
  const result=[0,0,0]
  for(const u of [x,x+1])for(const v of [y,y+1]){
    const rgb=sample(atlas,room,lobe,u,v)
    for(let i=0;i<3;i++)result[i]+=rgb[i]/4
  }
  return result
}

function near(value,reference,tolerance){
  assert.ok(Math.abs(value-reference)<tolerance,`${value} outside ${reference} ± ${tolerance}`)
}

test('constant RGBE stays linear across all six half-float tiles, including zero exponents',async()=>{
  const gym=panorama(2,()=>[192,12,2,132])
  const arena=panorama(2,()=>[255,128,64,0])
  const {pixels,size}=await radiance(null,[gym,arena])
  assert.ok(pixels instanceof Uint16Array)
  assert.equal(pixels.length,6*(size+2)**2*4)
  const warm=[12,.75,.125,1].map(DataUtils.toHalfFloat)
  const black=[0,0,0,0x3c00]
  for(let i=0;i<pixels.length;i++)assert.equal(pixels[i],(i<pixels.length/2?warm:black)[i%4])
})

test('all four interiors retain independent incident colours, lobes and fold gutters',async()=>{
  const probes=[126,127,128,129].map(e=>panorama(4,(x,y)=>[128,64+9*x,17+33*y,e]))
  const atlas=await radiance(null,probes)
  const n=atlas.pixels.length/2
  for(let i=0;i<2;i++){
    const pair=await radiance(null,probes.slice(2*i,2*i+2))
    assert.deepEqual(atlas.pixels.subarray(i*n,i*n+n),pair.pixels)
  }
})

test('world axes, area-weighted diffuse and the four octahedral folds agree',async()=>{
  const height=16
  const gym=panorama(height,(x,y)=>[
    x<height?64:192,
    128+Math.round(96*Math.cos(Math.PI*(y+.5)/height)),
    x<height/2||x>=height*1.5?192:64,
    128
  ])
  const arena=panorama(height,(x,y)=>[7*x,13*y,19,127])
  const atlas=await radiance(null,[gym,arena])
  const n=atlas.size,m=n/2
  // The red and blue hemispheres are brightest to the right and at
  // the panorama seam. Green is .5+.375*Y, whose cosine-weighted mean
  // at the zenith is .5+.375*2/3. Equal latlong weights give .795.
  for(const [x,y,r,g,b] of [
    [n,m,.75,.5,.5],[0,m,.25,.5,.5],
    [m,n,.5,.75,.5],[m,0,.5,.25,.5],
    [m,m,.5,.5,.75],[n,n,.5,.5,.25]
  ]){
    const rgb=axis(atlas,0,2,x,y)
    for(const [i,value] of [r,g,b].entries())near(rgb[i],value,.003)
  }
  for(let room=0;room<2;room++)for(let lobe=0;lobe<3;lobe++){
    const tap=(x,y)=>sample(atlas,room,lobe,x,y)
    for(let i=1;i<=n;i++){
      const j=n+1-i
      assert.deepEqual(tap(i,0),tap(j,1))
      assert.deepEqual(tap(i,n+1),tap(j,n))
      assert.deepEqual(tap(0,i),tap(1,j))
      assert.deepEqual(tap(n+1,i),tap(n,j))
    }
    for(const x of [0,n])for(const y of [0,n]){
      assert.deepEqual(axis(atlas,room,lobe,x,y),axis(atlas,room,lobe,0,0))
    }
  }
})

test('opposite single-pixel sources retain their energy in a full-size pair without WebGPU',async()=>{
  const gym=new Uint8Array(128*64*4),arena=new Uint8Array(gym.length)
  gym.set([250,125,0,138],(31*128+63)*4)
  // The arena impulse is 128 times brighter. At 128000 the raw blue
  // exceeds half range, but its correctly integrated reflection fits.
  arena.set([0,125,250,145],(32*128+127)*4)
  const atlas=await radiance({requestAdapter:async()=>null},[gym,arena])
  const n=atlas.size,m=n/2
  // Reference from an unfolded, double-precision integral of all 8192
  // texels at -Z. Allow the loss at the half-texel bilinear footprint.
  const expected=[23.6566,4.11862,.76622]
  for(let j=0;j<3;j++){
    const back=axis(atlas,0,j,n,n),front=axis(atlas,1,j,m,m)
    near(back[0],expected[j],expected[j]*[.04,.01,.002][j])
    assert.equal(back[1],back[0]/2)
    assert.equal(back[2],0)
    assert.deepEqual(front,[0,128*back[1],128*back[0]])
    assert.deepEqual(axis(atlas,0,j,m,m),[0,0,0])
    assert.deepEqual(axis(atlas,1,j,n,n),[0,0,0])
  }
})

test('only the final filtered channels are limited to finite half-float range',async()=>{
  const hot=panorama(2,()=>[255,64,1,145])
  const dark=panorama(2,()=>[1,2,4,112])
  const atlas=await radiance(null,[hot,dark])
  for(let lobe=0;lobe<3;lobe++){
    assert.deepEqual(sample(atlas,0,lobe,7,3),[65504,32768,512])
    assert.deepEqual(sample(atlas,1,lobe,7,3),[2**-24,2**-23,2**-22])
  }
})

test('the asset-free default is neutral and malformed room pairs fail before requesting a device',async()=>{
  const atlas=await radiance(null)
  assert.deepEqual(sample(atlas,0,0,1,1),[.5,.5,.5])
  assert.deepEqual(sample(atlas,1,2,1,1),[.5,.5,.5])
  const probe=new Uint8Array(32)
  const gpu={requestAdapter(){assert.fail('Unexpected adapter request')}}
  for(const pair of [null,[probe],[probe,probe.subarray(0,8)],[probe.slice(1),probe.slice(1)],[[],[]]]){
    await assert.rejects(radiance(gpu,pair),/RGBE probes/)
  }
})

// Each successful stage consumes part of the same 2.5 second budget.
// Settle a native request after the fallback to catch stale continuations.
const stages=['adapter','device','pipeline','scopes','map']
const cases=stages.flatMap(name=>[[name,'timeout'],[name,'late rejection']])
cases.push(['pipeline','device loss'],['pipeline','same-turn timeout'])
for(const [stall,fault] of cases)test('lighting '+fault+' during '+stall,async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const warn=t.mock.method(console,'warn',()=>{})
  const constants={GPUBufferUsage:{STORAGE:128,COPY_DST:8,COPY_SRC:4,MAP_READ:1},GPUMapMode:{READ:1}}
  for(const [key,value] of Object.entries(constants))if(!(key in globalThis)){
    globalThis[key]=value
    t.after(()=>delete globalThis[key])
  }

  const pending=Promise.withResolvers(),lost=Promise.withResolvers()
  const calls=[],released=[]
  let buffers=0,scopes=0,submitted=0
  function stage(name,value){
    calls.push(name)
    if(name===stall)return pending.promise.then(()=>value)
    t.mock.timers.tick(250)
    return Promise.resolve(value)
  }
  const device={
    lost:lost.promise,
    destroy(){released.push('device');lost.resolve({message:'Destroyed'})},
    pushErrorScope(){},
    popErrorScope(){return scopes++===0?stage('scopes'):Promise.resolve()},
    createBuffer(){
      const id=++buffers
      return {
        destroy(){released.push(id)},
        mapAsync(){return stage('map')},
        getMappedRange(){calls.push('read')}
      }
    },
    queue:{writeBuffer(){},submit(){submitted++}},
    createShaderModule(){},
    createComputePipelineAsync(){return stage('pipeline',{getBindGroupLayout(){}})},
    createBindGroup(){},
    createCommandEncoder(){
      return {
        beginComputePass:()=>({setPipeline(){},setBindGroup(){},dispatchWorkgroups(){},end(){}}),
        copyBufferToBuffer(){},finish(){}
      }
    }
  }
  const gpu={requestAdapter:()=>stage('adapter',{requestDevice:()=>stage('device',device)})}
  const probes=[panorama(2,()=>[28,12,4,129]),panorama(2,()=>[94,32,210,128])]
  const expected=await radiance(null,probes)
  const result=radiance(gpu,probes)
  const index=stages.indexOf(stall)
  await new Promise(setImmediate)
  assert.deepEqual(calls,stages.slice(0,index+1))
  t.mock.timers.tick(2499-250*index)
  await new Promise(setImmediate)
  assert.equal(warn.mock.callCount(),0)
  assert.deepEqual(released,[])
  if(fault==='same-turn timeout'){
    // Queue the pipeline result first, then cancel before the filter resumes.
    pending.resolve()
    await Promise.resolve()
  }
  if(fault==='device loss')lost.resolve({message:'Device lost'})
  else t.mock.timers.tick(1)
  assert.deepEqual(await result,expected)
  assert.match(warn.mock.calls[0].arguments[1].message,fault==='device loss'?/Device lost/:/timed out/i)
  const cleanup=index>=2?[1,2,3,'device']:[]
  assert.deepEqual(released,cleanup)

  if(fault==='late rejection')pending.reject(Error('Request cancelled'))
  else if(fault!=='same-turn timeout')pending.resolve()
  await new Promise(setImmediate)
  assert.deepEqual(released,stall==='device'&&fault==='timeout'?['device']:cleanup)
  assert.deepEqual(calls,stages.slice(0,index+1))
  assert.equal(submitted,index>=3?1:0)
  assert.equal(warn.mock.callCount(),1)
})
