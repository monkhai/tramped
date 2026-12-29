import assert from 'node:assert/strict'
import test from 'node:test'
import {DataUtils,Group,MeshBasicMaterial,PerspectiveCamera,Vector2} from 'three'
import {focusPlane,roomDepth,roomThreshold} from './focus.js'

test('A focused athlete stays sharp as the tripod pans and zooms',()=>{
  const eye=new PerspectiveCamera(27,16/9,.1,125),hip=new Group(),lens=new Vector2()
  const alpha=z=>DataUtils.fromHalfFloat(DataUtils.toHalfFloat(Math.min(1.12,.9+1/z)))
  for(const h of [720,1080]){
    for(const [x,y,z] of [[0,2.3,11.65],[-3.2,5,9.5],[8,7,14.9]]){
      eye.position.set(x,y,z)
      hip.position.set(.7,3,-.6)
      hip.updateMatrixWorld()
      eye.lookAt(hip.position)
      eye.updateMatrixWorld()
      const d=eye.position.distanceTo(hip.position)
      const diameters=[]
      for(const angle of [32,20]){
        eye.fov=angle
        eye.updateProjectionMatrix()
        focusPlane(lens,eye,hip,h)
        const diameter=z=>Math.max(0,(lens.y-alpha(z))*lens.x)
        assert.ok(diameter(d)<.08)
        assert.equal(diameter(d*.6),0)
        assert.ok(diameter(d+9)>0)
        // Independent geometric construction. A ray from the rim of
        // the entrance pupil crosses the optical axis at the conjugate.
        const f=eye.getFocalLength()*.036/35
        const image=a=>1/(1/f-1/a)
        const blur=f/3.2*(image(d)-image(d+9))/image(d+9)
        assert.ok(Math.abs(diameter(d+9)-blur*h/.02025)<.07)
        diameters.push(diameter(d+9))
      }
      assert.ok(diameters[1]>2*diameters[0])
    }
  }
})

test('A cached hall carries usable focus distance through eight bit alpha',()=>{
  const eye=new PerspectiveCamera(22,16/9,.1,125),hip=new Group(),lens=new Vector2()
  eye.position.z=11.5
  eye.updateMatrixWorld()
  focusPlane(lens,eye,hip,1080)
  for(let depth=13;depth<=48;depth+=.125){
    const cached=Math.round(255*(.9+1/depth))/255
    const pixels=(lens.y-cached)*lens.x
    const expected=(1/eye.position.z-1/depth)*lens.x
    assert.ok(pixels>0)
    assert.ok(Math.abs(pixels-expected)<.1)
  }
})

test('Depth tags keep other shader hooks and partial MSAA coverage separate',()=>{
  const m=new MeshBasicMaterial()
  m.onBeforeCompile=function(s){s.uniforms.tint={value:this.color}}
  m.customProgramCacheKey=()=>'finish'
  roomDepth(m)
  assert.equal(m.customProgramCacheKey(),'finish-room-depth')
  const s={uniforms:{},fragmentShader:'#include <opaque_fragment>'}
  m.onBeforeCompile(s)
  assert.equal(s.uniforms.tint.value,m.color)
  assert.match(s.fragmentShader,/opaque_fragment>/)
  assert.match(s.fragmentShader,/min\(1\.12,0\.9\+gl_FragCoord\.w\)/)
  for(const samples of [2,4]){
    for(const depth of [1.5,5,7,11,20,75,125]){
      const alpha=Math.min(1.12,.9+1/depth)
      const cached=Math.round(255*Math.min(1,alpha))/255
      for(const value of [cached,alpha]){
        assert.ok(value>roomThreshold)
        assert.ok(value*(samples-1)/samples<roomThreshold)
      }
    }
  }
})
