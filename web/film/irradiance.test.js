import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DataUtils} from 'three'
import {extendAtlas,splitLighting} from './irradiance.js'
import {interiors} from './format.js'
import {radiance} from '../visuals/radiance.js'

const {fromHalfFloat,toHalfFloat}=DataUtils
const read=name=>readFileSync(new URL('./assets/'+name+'.bin',import.meta.url))

for(const size of [64,128]){
  test('The spatial grid keeps the '+size+' px reflection tiles and separates all rooms',()=>{
    const pixels=new Uint16Array(interiors.length*12*(size+2)**2).fill(toHalfFloat(.5))
    const bytes=11*5*9*8*interiors.length
    // A file loader may return a subarray, even on a non-word boundary.
    const stream=new Uint8Array(bytes+9).subarray(9)
    const writer=new DataView(stream.buffer,stream.byteOffset)
    for(let k=0;k<bytes;k+=8){
      writer.setUint16(k,toHalfFloat((k/8)%1024-512),true)
      writer.setUint16(k+6,0x3c00,true)
    }
    const {data,width,height}=extendAtlas({pixels,size},stream)
    assert.deepEqual(data.subarray(0,pixels.length),pixels)
    assert.equal(width,(size+2)*3)
    assert.equal(height,interiors.length*(size+2+5))
    for(let y=0;y<20;y++)for(let x=0;x<99;x++){
      const offset=pixels.length+4*(y*width+x)
      assert.equal(fromHalfFloat(data[offset]),(y*99+x)%1024-512)
    }
    assert.throws(()=>extendAtlas({pixels,size},stream.subarray(2)),/Invalid hall/)
    writer.setUint16(bytes-8,0x7c00,true)
    assert.throws(()=>extendAtlas({pixels,size},stream),/Incomplete hall/)
  })
}

test('Diffuse light at the takeoff station agrees with the independently rendered environment',async()=>{
  const file=read('lighting')
  const {probes,field}=splitLighting(file)
  assert.throws(()=>splitLighting(file.subarray(1)),/Invalid room lighting/)
  assert.equal(probes.length,interiors.length)
  const reflection=await radiance(null,probes)
  const {size}=reflection,side=size+2
  const {data,width}=extendAtlas(reflection,field)
  for(let room=0;room<interiors.length;room++){
    function coefficient(i,c,y=1,x=7){
      return fromHalfFloat(data[4*((interiors.length*side+5*room+y)*width+i*11+x)+c])
    }
    // Heights .65 m through 8.65 m must have their own measurements.
    const levels=Array.from({length:5},(_,i)=>coefficient(0,1,i))
    assert.ok(levels.every(n=>n>0))
    assert.ok(new Set(levels).size>1)
    // Compare the projection through band two with the full hemisphere
    // integral, allowing for the truncated lobes and sampling noise.
    for(const y of [-1,1])for(let c=0;c<3;c++){
      const irradiance=coefficient(0,c)+y*coefficient(2,c)-coefficient(6,c)-coefficient(8,c)
      const offset=4*((room*side+(y>0?size:1))*width+2*side+size/2)+c
      const reference=fromHalfFloat(data[offset])
      assert.ok(Math.abs(irradiance-reference)<.015+.15*reference,
        JSON.stringify({room,y,c,irradiance,reference}))
    }
  }
})
test('The direct lamps follow the gymnast without changing the reference white',()=>{
  const {field}=splitLighting(read('lighting'))
  const size=64,side=size+2,pixels=new Uint16Array(interiors.length*12*side**2)
  const {data,width}=extendAtlas({pixels,size},field)
  for(let r=0;r<interiors.length;r++)for(const column of [0,11,22,33]){
    function gain(x,y){
      const i=4*(width*(r*5+y)+column+x)
      return fromHalfFloat(data[pixels.length+i+3])
    }
    assert.equal(gain(7,1),1)
    for(let y=0;y<5;y++)for(let x=0;x<11;x++){
      const g=gain(x,y)
      assert.ok(g>.759&&g<1.241)
      if(y>0)assert.ok(Math.abs(gain(x,y-1)-g)<.12)
      if(x>0)assert.ok(Math.abs(gain(x-1,y)-g)<.1)
    }
    // Reference from a 100 x 60 area integral per source. Each pair is
    // forward and upward. The gym loses overhead light near window level.
    const samples=r>0?[.91788,.96012,1.23369,1.11220,1.08157,1.01507]:
      column%22?[.92304,1.00232,1.17579,.81183,.98278,.89281]:
                [.93595,1.01359,1.14862,.81989,.89327,.84620]
    const axis=column>=22?1:0
    const actual=[gain(7,0),gain(7,4),gain(0,2)]
    for(let k=0;k<3;k++)assert.ok(Math.abs(actual[k]-samples[2*k+axis])<.002,
      JSON.stringify({r,column,k,actual,samples}))
  }
})
