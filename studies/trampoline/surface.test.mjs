import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Matrix4,Vector3} from 'three'
import {createTrampoline} from './model.js'

const near=(actual,expected,tol=1e-6)=>assert.ok(Math.abs(actual-expected)<tol,actual+' vs '+expected)

test('Spring heights drive the webbing, normals and visible coils through compression and recoil',()=>{
  const {bed,suspension,setSurface,setDeflection,heightAt,dispose}=createTrampoline()
  const {position,normal}=bed.geometry.attributes
  const flat=position.array.slice()
  const coils=suspension.children.find(m=>m.isInstancedMesh)
  const old=coils.instanceMatrix.array.slice(),m=new Matrix4(),q=new Matrix4()
  const a=new Vector3(),b=new Vector3()
  const heights=new Float64Array(60),surface={columns:10,rows:6,heights}
  for(const strength of [-.87,.17]){
    for(let j=0;j<6;j++)for(let i=0;i<10;i++){
      heights[i+10*j]=strength/(1+((i-6.1)**2+(j-2.4)**2)*.5)
    }
    setSurface(surface)
    for(let j=0;j<6;j++)for(let i=0;i<10;i++){
      near(heightAt((i-4.5)*.42,(j-2.5)/3),heights[i+10*j])
    }
    const hi=Math.max(0,...heights),lo=Math.min(0,...heights)
    for(let k=0;k<position.count;k++){
      const x=position.getX(k),z=position.getZ(k)
      near(position.getY(k),heightAt(x,z))
      assert.ok(position.getY(k)<=hi+1e-6&&position.getY(k)>=lo-1e-6)
      near(a.fromBufferAttribute(normal,k).length(),1)
      assert.ok(a.y>0)
      if(Math.abs(x)<2.09&&Math.abs(z)<1.02){
        const h=4.26/128
        b.set(heightAt(x-h,z)-heightAt(x+h,z),2*h,heightAt(x,z-h)-heightAt(x,z+h)).normalize()
        near(b.dot(a),1)
      }
    }
    const version=position.version
    setSurface(surface)
    assert.equal(position.version,version)
    for(let i=0;i<coils.count;i++){
      coils.getMatrixAt(i,m)
      a.set(0,0,0).applyMatrix4(m)
      near(a.y,heightAt(a.x,a.z))
      q.fromArray(old,16*i)
      a.set(.2,0,0).applyMatrix4(m)
      b.set(.2,0,0).applyMatrix4(q)
      near(a.distanceTo(b),0)
    }
  }
  heights[21]=NaN
  assert.throws(()=>setSurface(surface),TypeError)
  setDeflection(0)
  assert.deepEqual(position.array,flat)
  assert.deepEqual(coils.instanceMatrix.array,old)
  dispose()
})
