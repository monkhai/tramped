import assert from 'node:assert/strict'
import test from 'node:test'
import {CanvasTexture,Group,Mesh,MeshBasicMaterial,PlaneGeometry,Texture,Vector3} from 'three'
import {runway,trackHeight} from '../dmt/course.js'
import {frameWidth,front,padThickness,railLevel} from '../dmt/dimensions.js'
import {coverContact,groundDouble} from './double-shadow.js'
import {gymLights,eventLights} from './banks.js'
import {court} from './floor.js'
import {championship,training} from './format.js'

// Collect the projected paths in metres, before the browser would blur
// and rasterize them. The static bake must not depend on the moving rig.
function fixture(entry){
  const room=entry?championship:training
  const root=new Group(),course=new Group()
  root.add(court(room,new Texture(),new Texture(),entry,'dmt'),course)
  const layers=[]
  let path
  const context={
    beginPath(){path=[]},
    moveTo(x,z){path.push([x,z])},
    lineTo(x,z){path.push([x,z])},
    fill(){layers.push({path,weight:this.globalAlpha})},
    scale(){},translate(){},closePath(){},rect(){},stroke(){},setTransform(){},fillRect(){}
  }
  const map=new CanvasTexture({getContext:()=>context})
  const shadow=new Mesh(new PlaneGeometry(),new MeshBasicMaterial({map}))
  shadow.renderOrder=-1
  course.add(shadow)
  const before=shadow.geometry
  groundDouble(course)
  assert.notEqual(shadow.geometry,before)
  assert.deepEqual(course.children,[shadow])
  return {layers,geometry:shadow.geometry}
}

for(const event of [false,true])test((event?'Competition':'Gym')+' throws the inclined wings and runway lip along the venue lights',()=>{
  const {layers,geometry}=fixture(event?{floor:0x174781}:null)
  const {key,rim}=event?eventLights:gymLights
  const lights=[new Vector3(...key.offset),new Vector3(...rim.offset)]
  const wings=layers.filter(layer=>layer.path.length===16)
  assert.equal(wings.length,2)
  const y=railLevel(front)+.021+padThickness
  for(const [i,light] of lights.entries()){
    const [x,z]=wings[i].path[0]
    assert.ok(Math.abs(x-(front-y*light.x/light.y))<1e-10)
    assert.ok(Math.abs(z-(-frameWidth/2-y*light.z/light.y))<1e-10)
  }
  const {position,color}=geometry.attributes
  let sampled=0
  for(let i=0;i<position.count;i++){
    const z=position.getZ(i)
    if(Math.abs(position.getX(i)+runway-.085)>.00001||Math.abs(Math.abs(z)-.53)>.00001)continue
    const d=Math.abs(z)-.5
    let alpha=.38*Math.exp(-94*d)+.15*Math.exp(-34*d)
    for(const [j,light] of lights.entries()){
      const gap=Math.max(0,Math.abs(z+trackHeight*light.z/light.y)-.5)
      alpha+=wings[j].weight*.78*Math.exp(-gap*gap/.00021)
    }
    assert.ok(Math.abs(color.getW(i)-alpha)<1e-6)
    sampled++
  }
  assert.equal(sampled,2)
})

test('safety mat cover samples both live banks against the flat and inclined rail planes',()=>{
  for(const i of [0,1])assert.ok(coverContact.includes('directionalLights['+i+'].direction*mat3(viewMatrix)'))
  assert.match(coverContact,/float height=min\([^;]*-y,onRamp\);/)
  assert.match(coverContact,/dmtPanel\.xz\+height\*slope/)
})
