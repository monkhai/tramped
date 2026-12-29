import assert from 'node:assert/strict'
import test from 'node:test'
import {BufferGeometry,Float32BufferAttribute,Group,Vector3} from 'three'
import {dressHair} from '../film/groom.js'
import {capSurface} from './scalp.js'

// Synthetic, open cranial dome with two exposed ear rims. No vertex
// indices, head mesh or model assets are needed by the adapter.
function dome(){
  const positions=[],normals=[]
  for(let i=0;i<32;i++)for(let j=0;j<43;j++){
    const phi=i*.075,a=2*Math.PI*j/43
    const x=Math.sin(phi)*Math.cos(a),y=Math.cos(phi),z=Math.sin(phi)*Math.sin(a)
    if(y<.5&&x>.25&&Math.abs(z)<.8)continue
    positions.push(.019+.093*x,.745+.111*y,.079*z)
    const n=new Vector3(x/.093,y/.111,z/.079).normalize()
    normals.push(n.x,n.y,n.z)
  }
  for(const side of [-1,1]){
    positions.push(-.012,.739,.087*side,.007,.756,.081*side,.016,.742,.082*side)
    normals.push(0,0,side,0,0,side,0,0,side)
  }
  positions.push(.105,.746,0)
  normals.push(1,0,0)
  return new BufferGeometry()
    .setAttribute('position',new Float32BufferAttribute(positions,3))
    .setAttribute('normal',new Float32BufferAttribute(normals,3))
}

for(const female of [false,true]){
  test((female?'swept':'curly')+' groom seats on the neutral cast without a study head',()=>{
    const body=dome(),p=body.attributes.position,original=p.array.slice()
    const skull=capSurface(body,female)
    assert.deepEqual(p.array,original)
    // Moving an arbitrary sample in the excluded central area must
    // have no influence on the cap or on the strand attachments.
    p.setXYZ(p.count-1,.077,.776,.025)
    const other=capSurface(body,female)
    for(const key of ['position','normal']){
      const a=skull.attributes[key]
      assert.equal(a.count,96*97)
      assert.ok(a.array.every(Number.isFinite))
      assert.deepEqual(a.array,other.attributes[key].array)
    }
    const {position,normal}=skull.attributes
    const n=new Vector3()
    for(let i=0;i<normal.count;i++)assert.ok(Math.abs(n.fromBufferAttribute(normal,i).length()-1)<1e-5)
    // Upper cap follows the known ellipsoid in neck coordinates.
    for(let i=76*96;i<position.count;i+=7){
      const {x,y,z}=n.fromBufferAttribute(position,i)
      const radius=Math.hypot((x-.019)/.093,(y-.155)/.111,z/.079)
      assert.ok(Math.abs(radius-1)<.014)
    }
    const neck=new Group(),rig={female,joints:{neck}}
    const hair=dressHair(rig,skull)
    assert.equal(hair.parent,neck)
    assert.equal(dressHair(rig,skull),hair)
    assert.equal(hair.children.length,1)
    for(const m of [hair,...hair.children]){
      m.geometry.computeBoundingBox()
      assert.ok(m.geometry.boundingBox.min.y>.05)
      assert.ok(m.geometry.boundingBox.max.y>.266)
    }
  })
}
