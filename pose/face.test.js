import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Raycaster,Vector3} from 'three'
import {attachFace} from './face.js'

const neck=new Group()
attachFace(neck)
const head=neck.children.find(mesh=>mesh.name==='Featureless study head')

test('the study head has valid geometry and no portrait or separate eyes',()=>{
  assert.ok(head?.isMesh)
  assert.ok(neck.children.every(mesh=>mesh===head||mesh.name==='Curls'))
  assert.equal(head.material.map,null)
  const {attributes,index}=head.geometry
  assert.equal(attributes.uv,undefined)
  assert.equal(attributes.landmark,undefined)
  for(const attr of [attributes.position,attributes.normal,attributes.color]){
    assert.equal(attr.count,attributes.position.count)
    assert.ok(attr.array.every(Number.isFinite))
  }
  assert.ok(index.count>0 && index.count%3===0)
  assert.ok(index.array.every(i=>i<attributes.position.count))
})

test('the central face is continuous and nearly flat from mouth to brow',()=>{
  // Cast toward the face from the front in neck-local metres.
  const ray=new Raycaster(new Vector3(),new Vector3(-1,0,0))
  const depths=[]
  for(let y=80;y<=180;y+=10){
    for(const z of [-20,0,20]){
      ray.ray.origin.set(.2,y/1000,z/1000)
      const [hit]=ray.intersectObject(head)
      assert.ok(hit && hit.normal.x>.97,`Missing or steep face surface at ${y}, ${z} mm`)
      depths.push(hit.point.x)
    }
  }
  assert.ok(Math.max(...depths)-Math.min(...depths)<.005)
})
