import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createKernel} from './wasm.js'
import {useEngine} from './runtime.js'
import {bedGrid} from './surface.js'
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
