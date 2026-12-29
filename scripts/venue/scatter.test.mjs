import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scatter} from './scatter.mjs'
import {training,championship} from '../../web/film/format.js'

// Feed a single short beam from each of the four directions seen by the
// actual Cycles camera. A mirrored or swapped chart lights another pixel.
function beam(view,[x,y,z],channel){
  const dx=x-1.8,dy=y-3.85,dz=z-11
  const u=Math.floor((Math.atan2(dx,-dz)/Math.PI+1)*1024)
  const v=Math.floor(Math.acos(dy/Math.hypot(dx,dy,dz))*1024/Math.PI)
  for(let j=v-1;j<=v+1;j++)for(let i=u-1;i<=u+1;i++){
    const sample=(j*2048+(2048+i)%2048)*3+channel
    view.setUint16(2*sample,32768,true)
  }
}
function picture(width,height){
  const data=new Uint8ClampedArray(width*height*4)
  for(let k=3;k<data.length;k+=4)data[k]=255
  return {
    getImageData:()=>({data}),
    putImageData:image=>assert.equal(image.data,data),
    at:(i,j)=>Array.from(data.slice(4*(j*width+i),4*(j*width+i+1)))
  }
}

for(const room of [training,championship])test('lamp positions match Blender wall, return and roof projections at '+room.top+' m',()=>{
  const {half,top,near,rear}=room
  const input=new Uint8Array(2048*1024*6+1).subarray(1)
  const view=new DataView(input.buffer,input.byteOffset)
  // The optic is at the centre of the upper-left pixel of a 6x4 chart.
  const x=-5*half/6,y=7*top/8
  beam(view,[x,y,-rear],0)
  beam(view,[-half,y,near-(near+rear)/12],1)
  beam(view,[half,y,(near+rear)/12-rear],2)
  beam(view,[x,top,near-(near+rear)/8],1)
  const apply=scatter(input,room,1)
  for(const [face,channel] of [['front',0],['left',1],['right',2],['vault',1]]){
    const ctx=picture(6,4)
    apply(ctx,[0,0,6,4],face)
    const lit=[0,0,0,255]
    lit[channel]=188 // sRGB of half the sensor range
    assert.deepEqual(ctx.at(0,0),lit,face)
    for(const [i,j] of [[5,0],[0,3],[5,3]])assert.deepEqual(ctx.at(i,j),[0,0,0,255],face)
  }
})
