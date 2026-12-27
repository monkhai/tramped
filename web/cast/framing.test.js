import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Box3,BufferAttribute,BufferGeometry,Group,Mesh,Vector3} from 'three'
import {castRig} from '../visuals/rig.js'
import {stillPose} from '../visuals/stills.js'
import {createPalette} from './palette.js'
import {unpackAthlete} from './unpack.js'
import {visibleBounds} from './framing.js'

for(const name of ['male','female'])test(name+' poster frames the tuck and hair, excluding hidden contact surfaces',()=>{
  const pivot=new Group(),rig=castRig(name)
  const palette=createPalette(rig)
  const body=new Mesh(unpackAthlete(readFileSync(new URL(name+'.bin',import.meta.url)),rig.female))
  body.userData.cast=palette
  rig.root.traverse(o=>{if(o.isMesh)o.visible=false})
  const offstage=new Group(),probe=new Mesh(new BufferGeometry())
  probe.geometry.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0]),3))
  offstage.visible=false
  offstage.position.x=25
  offstage.add(probe)
  rig.root.add(body,offstage)
  pivot.add(rig.root)
  pivot.rotation.set(0, rig.female?-.48:.38, rig.female?2.30:2.20, 'ZXY')
  const fitted=rig.applyPose(stillPose('tuck'))
  palette.update(null,null,fitted)
  const rim=[],bounds=visibleBounds(pivot,new Box3(),rim)
  const size=bounds.getSize(new Vector3())
  assert.ok(size.x>.60&&size.x<1.2&&size.y>.55&&size.y<1.15, size.toArray().join())
  assert.equal(rim.length,2*body.geometry.attributes.position.count)
  const expected=new Vector3()
  for(let i=0;i<rim.length/2;i+=79){
    palette.point(body.geometry,i,expected).applyMatrix4(pivot.matrixWorld)
    assert.ok(bounds.containsPoint(expected))
    assert.equal(rim[2*i],expected.x)
    assert.equal(rim[2*i+1],expected.z)
  }
  // A visible accessory outside the body envelope must reach the crop.
  const tip=bounds.max.y+.012
  const lock=new Mesh(probe.geometry,probe.material)
  pivot.add(lock)
  lock.position.copy(pivot.worldToLocal(new Vector3(0,tip,0)))
  visibleBounds(pivot,bounds)
  assert.ok(Math.abs(bounds.max.y-tip)<1e-7)
  body.geometry.dispose()
  body.material.dispose()
  probe.geometry.dispose()
  probe.material.dispose()
})
