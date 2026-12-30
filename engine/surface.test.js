import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createKernel} from './wasm.js'
import {useEngine} from './runtime.js'
import {BufferAttribute,Matrix4} from 'three'
import {soleSupport} from '../web/visuals/contact.js'
import {bedGrid,bedStream} from './surface.js'
import {createTrampoline} from '../studies/trampoline/model.js'

const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
function compare(a,b,label){
  if(bytes(a).equals(bytes(b)))return
  const at=a.findIndex((v,i)=>!Object.is(v,b[i]))
  assert.fail(label+' element '+at+': '+a[at]+' vs '+b[at])
}
test('webbing, lighting and all spring transforms match across rebounds and falls',t=>{
  useEngine(null)
  const a=createTrampoline()
  const kernel=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
  useEngine(kernel)
  const b=createTrampoline(),other=createTrampoline()
  // Native passes the typed packet directly and computes normals in Metal.
  useEngine({mesh:kernel.mesh})
  const direct=createTrampoline()
  t.after(()=>{useEngine(null);a.dispose();b.dispose();other.dispose();direct.dispose()})
  const xy=h=>h.bed.geometry.attributes
  const coils=h=>h.suspension.children.find(x=>x.isInstancedMesh).instanceMatrix.array
  const points=xy(b).position.array,lighting=xy(b).normal.array
  assert.equal(points.buffer,lighting.buffer)
  assert.notEqual(points.buffer,xy(other).position.array.buffer)
  function verify(){
    compare(xy(a).position.array,xy(b).position.array,'webbing')
    compare(xy(a).normal.array,xy(b).normal.array,'normals')
    compare(coils(a),coils(b),'coils')
    compare(xy(a).position.array,xy(direct).position.array,'native webbing')
    compare(coils(a),coils(direct),'native coils')
    const {values,bounds}=bedStream(xy(b).position)
    const y=xy(a).position.array.filter((_,i)=>i%3===1)
    compare(values,y,'height upload')
    assert.equal(bounds[0],Math.min(...y))
    assert.equal(bounds[1],Math.max(...y))
    assert.equal(bedStream(xy(direct).position),undefined)
    assert.equal(xy(b).position.array,points)
    assert.equal(xy(b).normal.array,lighting)
  }
  const surface={columns:10,rows:6,heights:new Float64Array(60)}
  for(let i=0;i<21;i++){
    for(let j=0;j<60;j++)surface.heights[j]=Math.sin(j*.3+i*.21)*(.6-i/50)
    a.setSurface(surface);b.setSurface(surface);direct.setSurface(surface)
    other.setDeflection(.22,i*.1,0)
    assert.ok(bedGrid(b.heightAt))
    assert.equal(bedGrid(other.heightAt),null)
    verify()
    const args=[.98-i*.05,Math.cos(i*.35)*2.4,Math.sin(i*.4)*1.1]
    a.setDeflection(...args);b.setDeflection(...args);direct.setDeflection(...args)
    assert.equal(bedGrid(b.heightAt),null)
    verify()
  }
  a.setDeflection(0);b.setDeflection(0);direct.setDeflection(0)
  verify()
})

test('both rolling soles match the rendered bed triangles in either buffer layout',t=>{
  const kernel=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
  const socks=[-1,1].map(sign=>{
    const position=new BufferAttribute(new Float32Array(3*413),3)
    for(let i=0;i<position.count;i++){
      position.setXYZ(i,Math.sin(i*.71)*.18,Math.cos(i*.27)*.078,sign*.087+Math.sin(i)*.057)
    }
    return {isMesh:true,material:{name:'Rib knit socks'},geometry:{attributes:{position}},matrixWorld:new Matrix4()}
  })
  const rig={sides:socks.map(sock=>({ankle:{traverse:fn=>fn(sock)}}))}
  t.after(()=>useEngine(null))
  for(const backend of [kernel,{mesh:kernel.mesh}]){
    useEngine(backend)
    const bed=createTrampoline()
    t.after(()=>bed.dispose())
    let visits=0
    if(backend.bindMesh){
      useEngine({...backend,bindMesh(...args){
        const packet=backend.bindMesh(...args)
        return {...packet,run(){visits++;packet.run()}}
      }})
    }else{
      useEngine({mesh(data){visits++;backend.mesh(data)}})
    }
    const fast=soleSupport(rig,bed.bed)
    useEngine(null)
    const reference=soleSupport(rig,bed.bed)
    for(let i=0;i<120;i++){
      const phase=i*.079
      const x=2.7*Math.sin(phase)
      const surface={columns:10,rows:6,heights:Float64Array.from({length:60},(_,j)=>.37*Math.cos(j*.42-phase)-.12)}
      if(i%3)bed.setSurface(surface)
      else bed.setDeflection(.6*Math.abs(Math.sin(phase)),x,0)
      for(const [j,sock] of socks.entries()){
        sock.matrixWorld.makeRotationZ(phase*(j?1:-1)).setPosition(.1*j,.45*j,1.2*Math.sin(phase*3)+.11*j)
        const p=sock.geometry.attributes.position
        if(i===27)p.array=p.array.slice()
        if(i%7===j||i===27){
          p.setY((i*7)%p.count,-1.1-.01*i)
          if(i!==27)p.needsUpdate=true
        }
      }
      for(const floor of [-Infinity,-.25,5])assert.equal(fast(x,floor),reference(x,floor))
    }
    assert.equal(visits,360,'each contact must exercise the accelerated mesh operation')
  }
})
