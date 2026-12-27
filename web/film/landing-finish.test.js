import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {landingNormals,lightLanding} from './landing-finish.js'
import {footContact} from './runner-shadow.js'

const cover=new T.PlaneGeometry(5.988,2.988).rotateX(-Math.PI/2)
const map=landingNormals(cover.parameters)
const {width,height,data}=map.image
const step=.32/127
const offset=(i,j)=>4*(j*width+i)

test('The full cut is reused across rooms with independent texture lifetimes',()=>{
  const next=landingNormals(cover.parameters)
  assert.notEqual(map,next)
  assert.equal(next.image.data,data)
  assert.equal(map.colorSpace,T.NoColorSpace)
  assert.equal(map.generateMipmaps,true)
  assert.equal(map.minFilter,T.LinearMipmapLinearFilter)
  assert.ok(map.anisotropy>=4)
  assert.equal(map.wrapS,T.ClampToEdgeWrapping)
  assert.equal(map.wrapT,T.ClampToEdgeWrapping)
  assert.notDeepEqual(data.subarray(0,data.length/2),data.subarray(data.length/2))
})

test('Hems turn outward and both channels slope into the foam joints',()=>{
  const {position,uv}=cover.attributes
  assert.equal(map.flipY,false)
  for(let i=0;i<position.count;i++){
    assert.equal(uv.getX(i)===1,position.getX(i)>0)
    assert.equal(uv.getY(i)===1,position.getZ(i)<0)
  }
  function along(i){
    let u=0
    for(let j=0;j<height;j++)u+=data[offset(i,j)]-128
    return step*u/height
  }
  function across(j){
    let v=0
    for(let i=0;i<width;i++)v+=data[offset(i,j)+1]-128
    return step*v/width
  }
  assert.ok(along(0)<-.01&&along(width-1)>.01)
  assert.ok(across(0)<-.01&&across(height-1)>.01)
  for(const joint of [2,4]){
    const column=x=>Math.floor(width*((x-3)/cover.parameters.width+.5))
    assert.ok(along(column(joint-.035))>.05)
    assert.ok(along(column(joint+.035))<-.05)
  }
})

test('The red and gold retain broad folds while the mip chain captures unresolved slope variance',()=>{
  // 4 × 4 is a coarser footprint than the low side camera at 720p.
  for(const red of [true,false]){
    let full=0,filtered=0,moment=0,count=0
    for(let j=0;j<height;j+=4)for(let i=0;i<width;i+=4){
      const x=3+((i+2)/width-.5)*cover.parameters.width
      const y=Math.abs((j+2)/height-.5)*cover.parameters.height
      if(x>=4||y>=1||(x>=.7&&x<=3.2&&y<.5)!==red)continue
      let u=0,v=0
      for(let y=j;y<j+4;y++)for(let x=i;x<i+4;x++){
        const k=offset(x,y),a=step*(data[k]-128),b=step*(data[k+1]-128)
        u+=a
        v+=b
        full+=a*a+b*b
        moment+=data[k+2]*.32*.32/255
        count++
      }
      filtered+=(u*u+v*v)/16
    }
    assert.ok(filtered/count>.025**2)
    assert.ok(filtered>.65*full&&filtered<.97*full)
    assert.ok(Math.abs(moment/full-1)<.02)
  }
})

test('Lamp reflections pass through the existing foot occlusion and hall output hooks',()=>{
  const shader={...T.ShaderLib.standard,uniforms:{}}
  lightLanding(shader)
  footContact(shader,Array.from({length:13},()=>new T.Vector3()),{value:1})
  const f=shader.fragmentShader
  const glint=f.indexOf('reflectedLight.indirectSpecular+=')
  const shadow=f.indexOf('reflectedLight.indirectSpecular*=1.-runnerLoss.z')
  assert.ok(glint>=0&&glint<shadow&&shadow<f.indexOf('#include <opaque_fragment>'))
  assert.match(f,/#include <lights_physical_pars_fragment>/)
})
