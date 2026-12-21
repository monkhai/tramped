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
test('webbing, lighting and all 120 spring transforms match across rebounds and falls',t=>{
  useEngine(null)
  const a=createTrampoline()
  const kernel=createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url)))
  useEngine(kernel)
  const b=createTrampoline(),other=createTrampoline()
  t.after(()=>{useEngine(null);a.dispose();b.dispose();other.dispose()})
  const xy=h=>h.bed.geometry.attributes
  const coils=h=>h.suspension.children.find(x=>x.isInstancedMesh).instanceMatrix.array
  function verify(){
    compare(xy(a).position.array,xy(b).position.array,'webbing')
    compare(xy(a).normal.array,xy(b).normal.array,'normals')
    compare(coils(a),coils(b),'coils')
  }
  const surface={columns:10,rows:6,heights:new Float64Array(60)}
  for(let i=0;i<21;i++){
    for(let j=0;j<60;j++)surface.heights[j]=Math.sin(j*.3+i*.21)*(.6-i/50)
    a.setSurface(surface);b.setSurface(surface)
    other.setDeflection(.22,i*.1,0)
    assert.ok(bedGrid(b.heightAt))
    assert.equal(bedGrid(other.heightAt),null)
    verify()
    const args=[.98-i*.05,Math.cos(i*.35)*2.4,Math.sin(i*.4)*1.1]
    a.setDeflection(...args);b.setDeflection(...args)
    assert.equal(bedGrid(b.heightAt),null)
    verify()
  }
  a.setDeflection(0);b.setDeflection(0)
  verify()
})
