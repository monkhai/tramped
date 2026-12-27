import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createKernel} from './wasm.js'
import {useEngine} from './runtime.js'
import {poseSequence,transitions} from './poses.js'
import {displayRig} from '../web/visuals/rig.js'
import {bodyMeter} from '../web/flight.js'
import {measure,sockSupport} from '../web/anatomy.js'
import {stillPose} from '../web/visuals/stills.js'
import {createTrampoline} from '../studies/trampoline/model.js'
import {verifyWasm} from './source.mjs'
import {footPacket} from './packets.js'
import {Sphere} from 'three'

function rig(api,athlete){
  useEngine(api)
  const rig=displayRig(athlete),meshes=[]
  rig.root.traverse(m=>{if(m.isMesh)meshes.push(m)})
  return {api,rig,meshes}
}
function update({api,rig},{pose,wrap,legs,name}){
  useEngine(api)
  rig.applyPose(pose,false,wrap,legs)
  if(name==='seat')rig.plantHands((x,z)=>-.18+.05*Math.sin(x*2+z),.84)
  return [measure(rig),measure(rig,'center'),measure(rig,'inertia'),sockSupport(rig)]
}

const bytes=arr=>Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength)
test('C++ and Wasm sources match the embedded module',()=>verifyWasm())
test('bound surfaces survive scratch growth and respect replacement indices',()=>{
  const kernel=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
  const flat=new Float32Array([0,0,0,1,0,0,0,1,0])
  const extended=flat.map(v=>v*2)
  const input=footPacket({flat,extended,squeeze:new Float32Array(3),rise:new Float32Array(3)})
  for(const Type of [Uint16Array,Uint32Array]){
    const job=kernel.bindMesh(input,6,null,flat,new Type([0,1,2]))
    const {p,n,index}=job.surface
    assert.equal(p.buffer,job.data.buffer)
    assert.equal(n.buffer,p.buffer)
    assert.equal(index.buffer,p.buffer)
    job.data[2]=1
    job.run()
    assert.deepEqual(p,extended)
    const sphere=new Sphere()
    kernel.bounds(new Float32Array(3*100000),sphere)
    assert.ok(kernel.bounds(p,sphere))
    assert.deepEqual(sphere.center.toArray(),[1,1,0])
    assert.equal(sphere.radius,Math.SQRT2)
    assert.ok(kernel.normals(p,n,index))
    assert.equal(n[2],1)
    assert.ok(kernel.normals(p,n,new Type([2,1,0])))
    assert.equal(n[2],-1)
    const other=new Float32Array(n.length)
    assert.ok(kernel.normals(p,other,index))
    assert.equal(other[2],1)
    assert.equal(n[2],-1)
    job.data[2]=0
    job.run()
    assert.deepEqual(p,flat)
    assert.deepEqual(index,new Type([0,1,2]))
  }
})
test('the heel, arch and toe contact patches match at every degree through a twisting stride',t=>{
  t.after(()=>useEngine(null))
  const kernel=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
  const ref=bodyMeter(),fast=bodyMeter()
  const poses=poseSequence().filter(p=>p.legs)
  for(let degree=-360;degree<=360;degree++){
    const {pose,legs}=poses[Math.abs(degree)%poses.length]
    const angle=degree*Math.PI/180
    const args=[pose,angle*1.5,angle,null,legs]
    useEngine(null)
    const expected=ref.sole(...args)
    useEngine(kernel)
    assert.deepEqual(fast.sole(...args),expected,degree+'°')
  }
})
test('repeated holds reuse the torso while seated hands follow the latest bed shape',t=>{
  const a=rig(null),b=rig(createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url))))
  const bed=createTrampoline()
  t.after(()=>{useEngine(null);bed.dispose()})
  const upper=r=>r.meshes.find(m=>m.geometry.attributes.bindPoint).geometry.attributes
  const surface={columns:10,rows:6,heights:new Float64Array(60)}
  let previousVersion
  for(const [i,name] of ['pike','pike','seat','seat','seat','straight','straight'].entries()){
    for(let j=0;j<60;j++)surface.heights[j]=-.23+.07*Math.sin(i*.9+j*.46)
    bed.setSurface(surface)
    for(const {api,rig} of [a,b]){
      useEngine(api)
      rig.root.position.set(0,0,0)
      rig.root.rotation.set(0,0,0)
      rig.applyPose({...stillPose(name)})
      if(name==='seat'){
        rig.root.position.set(.15,-.12,.05)
        rig.root.rotation.y=.67*i
        rig.root.updateMatrixWorld(true)
        rig.plantHands(bed.heightAt,.82)
      }
    }
    const base=upper(a),current=upper(b)
    for(const key of ['position','normal'])
      assert.ok(bytes(base[key].array).equals(bytes(current[key].array)),name+' '+i+' '+key)
    if(i===1||i===6)assert.equal(current.position.version,previousVersion)
    else if(i)assert.ok(current.position.version>previousVersion)
    previousVersion=current.position.version
  }
})
for(const athlete of ['male','female'])test(athlete+' web athlete preserves every position, normal, UV, color, contact and mass sample',t=>{
  t.after(()=>useEngine(null))
  const ref=rig(null,athlete),fast=rig(createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url))),athlete)
  assert.equal(fast.meshes.length,ref.meshes.length)
  // Model WebGL's persistent buffers. Comparing only the CPU arrays would
  // miss stale pixels if the kernel supplies an incomplete update range.
  const buffers=new Map()
  for(const mesh of fast.meshes){
    const {cutHeight,color,uv}=mesh.geometry.attributes
    if(!cutHeight)continue
    for(const attr of [uv,color]){
      buffers.set(attr,{version:attr.version,data:attr.array.slice()})
      attr.clearUpdateRanges()
    }
  }
  let partial=false
  for(const sample of [...poseSequence(),...transitions()]){
    const base=update(ref,sample),current=update(fast,sample)
    assert.deepEqual(current,base,sample.name+' mass or support')
    for(const [id,a] of ref.meshes.entries()){
      const b=fast.meshes[id],label=sample.name+' / '+(a.name||a.material.name)
      for(const key of ['position','normal','color','uv']){
        const x=a.geometry.attributes[key]?.array,y=b.geometry.attributes[key]?.array
        if(!x&&!y)continue
        const attr=b.geometry.attributes[key],gpu=buffers.get(attr)
        if(gpu){
          if(gpu.version!==attr.version){
            if(!attr.updateRanges.length)gpu.data.set(y)
            for(const {start,count} of attr.updateRanges){
              gpu.data.set(y.subarray(start,start+count),start)
              if(count<y.length)partial=true
            }
            attr.clearUpdateRanges()
            gpu.version=attr.version
          }
          assert.ok(bytes(gpu.data).equals(bytes(x)),label+' / uploaded '+key)
        }
        if(bytes(x).equals(bytes(y)))continue
        const i=x.findIndex((v,i)=>!Object.is(v,y[i]))
        assert.fail(label+' / '+key+'['+i+'] '+x[i]+' vs '+y[i])
      }
      for(const key of ['shirtTension','hipMix','kneeMix'])
        assert.deepEqual(a.material.userData[key],b.material.userData[key],label+' / '+key)
      assert.deepEqual(a.geometry.boundingSphere,b.geometry.boundingSphere,label+' bounds')
    }
  }
  assert.ok(partial,'leg motion should upload only the affected rings')
})
