import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three'
import {createTrampoline,TRAMPOLINE} from './model.js'
import {frameWidth} from './studio.js'

const near=(actual,target,tol=1e-6)=>assert.ok(Math.abs(actual-target)<tol,actual+' expected '+target)
const vector=new T.Vector3()
test('Competition dimensions and eight mesh batches, with no browser needed',()=>{
  for(const detail of ['game','studio']){
    const {root,bed,dispose}=createTrampoline({detail})
    const box=new T.Box3().setFromObject(root,true)
    near(box.min.y,-1.15)
    near(box.max.y,TRAMPOLINE.padTop,.001)
    near(box.max.x-box.min.x,5.20,.001)
    near(box.max.z-box.min.z,3.05,.001)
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

test('Safety Plus pads taper towards the bed and both folding legs sit inboard',()=>{
  const {pads,supports,dispose}=createTrampoline()
  const down=new T.Vector3(0,-1,0)
  const top=(x,z)=>new T.Raycaster(new T.Vector3(x,1,z),down).intersectObject(pads)[0]?.point.y
  for(const sign of [-1,1]){
    near(top(2.35*sign,0),.017+.050)
    near(top(1,1.45*sign),.017+.080)
    near(top(1,1.065*sign),.017+.030,.002)
  }
  // Measure the four actual contact patches, independently of the floor shader.
  const feet=Array.from({length:4},()=>new T.Box3())
  for(const part of supports.children){
    const p=part.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      vector.fromBufferAttribute(p,i)
      if(vector.y< -1.1499)feet[Number(vector.x>0)+2*Number(vector.z>0)].expandByPoint(vector)
    }
  }
  for(const foot of feet){
    foot.getCenter(vector)
    near(Math.abs(vector.x),1.78)
    near(Math.abs(vector.z),1.22)
  }
  dispose()
})

test('An end-on orbit on a narrow screen keeps the near rail and feet in view',()=>{
  const {pads,supports,dispose}=createTrampoline({detail:'studio'})
  const camera=new T.PerspectiveCamera(),distance=12,angle=Math.PI/10
  camera.aspect=.81
  const target=new T.Vector3(0,-.61,0)
  camera.position.set(Math.cos(angle),Math.sin(angle),0).multiplyScalar(distance).add(target)
  camera.lookAt(target)
  const width=frameWidth(camera,distance,camera.aspect)
  camera.fov=T.MathUtils.radToDeg(2*Math.atan(width/(2*distance*camera.aspect)))
  camera.updateProjectionMatrix()
  for(const mesh of [pads,...supports.children]){
    const p=mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      vector.fromBufferAttribute(p,i).project(camera)
      assert.ok(Math.abs(vector.x)<1&&Math.abs(vector.y)<1,mesh.name)
    }
  }
  dispose()
})

test('Bed and markings dip together, analytic normals match, and every spring stays fixed at its rail',()=>{
  const {root,bed,suspension,heightAt,setDeflection,dispose}=createTrampoline()
  const springs=suspension.children.find(m=>m.isInstancedMesh)
  const initial=springs.instanceMatrix.array.slice()
  assert.equal(springs.count,118)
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
    let reinforced=0
    for(let i=0;i<springs.count;i++){
      springs.getMatrixAt(i,m)
      a.set(0,0,0).applyMatrix4(m)
      near(a.y,heightAt(a.x,a.z))
      const corner=Math.abs(a.x)>2&&Math.abs(a.z)>.98
      if(corner)reinforced++
      for(const column of [1,2])
        near(vector.setFromMatrixColumn(m,column).length(),corner?39/29:1)
      q.fromArray(initial,16*i)
      a.set(.2,0,0).applyMatrix4(m)
      b.set(.2,0,0).applyMatrix4(q)
      near(a.distanceTo(b),0)
    }
    assert.equal(reinforced,8)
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
