import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three'
import {createTrampoline,TRAMPOLINE} from './model.js'

const near=(actual,target,tol=1e-6)=>assert.ok(Math.abs(actual-target)<tol,actual+' expected '+target)
const vector=new T.Vector3()
test('Competition dimensions and eight mesh batches, with no browser needed',()=>{
  for(const detail of ['game','studio']){
    const {root,bed,dispose}=createTrampoline({detail})
    const box=new T.Box3().setFromObject(root,true)
    near(box.min.y,-TRAMPOLINE.height)
    near(box.max.y,TRAMPOLINE.padTop,.001)
    near(box.max.x-box.min.x,TRAMPOLINE.length,.001)
    near(box.max.z-box.min.z,TRAMPOLINE.width,.001)
    const bounds=new T.Box3().setFromObject(bed,true).getSize(vector)
    near(bounds.x,4.26)
    near(bounds.z,2.13)
    near(bounds.y,0)
    let count=0
    root.traverse(m=>{
      if(!m.isMesh)return
      count++
      for(const field of Object.values(m.geometry.attributes))assert.ok(field.array.every(Number.isFinite))
    })
    assert.equal(count,8)
    dispose()
  }
})

test('Bed and markings dip together, analytic normals match, and every spring stays fixed at its rail',()=>{
  const {root,bed,suspension,heightAt,setDeflection,dispose}=createTrampoline()
  const springs=suspension.children.find(m=>m.isInstancedMesh)
  const initial=springs.instanceMatrix.array.slice()
  assert.equal(springs.count,120)
  const fixed=[]
  root.traverse(m=>{if(m.isMesh&&m!==bed)fixed.push([m.geometry,m.geometry.attributes.position.array.slice()])})
  const {position,uv,normal}=bed.geometry.attributes
  const flat=position.array.slice(),tape=uv.array.slice()
  const m=new T.Matrix4(),q=new T.Matrix4()
  const a=new T.Vector3(),b=new T.Vector3()
  for(const [d,x,z] of [[.52,0,0],[.76,.49,-.23],[-.10,-.02,-.43],[.81,-1.63,.55]]){
    setDeflection(d,x,z)
    near(heightAt(x,z),-d)
    const eps=.000003
    for(let i=0;i<position.count;i+=13){
      const px=position.getX(i),pz=position.getZ(i)
      near(px,flat[i*3]);near(pz,flat[i*3+2])
      near(position.getY(i),heightAt(px,pz),.000003)
      if(Math.abs(px)<2.12&&Math.abs(pz)<1.06){
        const dx=(heightAt(px+eps,pz)-heightAt(px-eps,pz))/(2*eps)
        const dz=(heightAt(px,pz+eps)-heightAt(px,pz-eps))/(2*eps)
        near(vector.set(-dx,1,-dz).normalize().dot(a.fromBufferAttribute(normal,i)),1,.0001)
      }
    }
    for(let i=0;i<springs.count;i++){
      springs.getMatrixAt(i,m)
      a.set(0,0,0).applyMatrix4(m)
      near(a.y,heightAt(a.x,a.z))
      q.fromArray(initial,16*i)
      a.set(.2,0,0).applyMatrix4(m)
      b.set(.2,0,0).applyMatrix4(q)
      near(a.distanceTo(b),0)
    }
    assert.deepEqual(uv.array,tape)
    for(const [g,original] of fixed)assert.deepEqual(g.attributes.position.array,original)
  }
  setDeflection(0)
  assert.deepEqual(position.array,flat)
  assert.deepEqual(springs.instanceMatrix.array,initial)
  setDeflection(5,8,-7)
  for(let i=0;i<position.count;i++)assert.ok(position.getY(i)>-TRAMPOLINE.height)
  assert.throws(()=>setDeflection(NaN),TypeError)
  dispose()
})
