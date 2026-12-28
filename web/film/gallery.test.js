import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {Group} from 'three'
import {championships} from '../arenas/catalog.js'
import {spectators} from './audience.js'
import {roomType} from './format.js'
import {ribbon} from './ribbon.js'

test('all 64 crowd cells have clear edges and share an opaque swatch with the rails',async()=>{
  const sheet=await readFile(new URL('./assets/gallery.webp',import.meta.url))
  assert.ok(sheet.length<128*1024,'shared crowd transfer')
  const image=await loadImage(sheet)
  assert.deepEqual([image.width,image.height],[384,800])
  const ctx=createCanvas(384,800).getContext('2d')
  ctx.drawImage(image,0,0)
  for(let i=0;i<64;i++){
    const {data}=ctx.getImageData(i%8*48,(i>>3)*96,48,96)
    let visible=0
    for(let y=0,k=3;y<96;y++)for(let x=0;x<48;x++,k+=4){
      if(data[k]<112)continue
      assert.ok(x>0&&x<47&&y>0&&y<95,'clipped portrait '+i)
      visible++
    }
    assert.ok(visible>600&&visible<3000,'empty or opaque portrait '+i)
  }
  assert.deepEqual([...ctx.getImageData(0,799,1,1).data],[255,255,255,255])
})

test('neighbouring groups never sit beside a copy of themselves',()=>{
  for(const entry of championships){
    const kind=roomType(entry),portable=kind==='drape'
    const choose=spectators(kind,entry.year*64+entry.edition),visitors=new Map()
    for(let row=0;row<(portable?6:10);row++){
      const y=portable?.48+row*.305:.62+row*.345
      const z=-17.5-(row+.675)*.82
      for(let seat=-6;seat<=6;seat++){
        const x=seat*.54,fan=choose(x,y,z)
        if(!fan)continue
        const key=fan.uv.slice(0,2).join(',')
        const positions=visitors.get(key)??[]
        for(const [u,v] of positions)assert.ok(Math.hypot(x-u,z-v)>=2.16,entry.id)
        positions.push([x,z])
        visitors.set(key,positions)
      }
    }
    assert.ok(visitors.size>20,entry.id)
  }
})

test('only the curtain halls fly banners, inside the two existing perimeter draws',t=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  t.after(()=>{delete globalThis.document})
  const prints=new Set()
  for(const entry of championships){
    const group=new Group()
    ribbon(group,entry,'trampoline')
    assert.equal(group.children.length,2)
    const [fabric]=group.children
    const {position,uv}=fabric.geometry.attributes
    const sides=new Set()
    for(let i=0;i<position.count;i++){
      if(position.getY(i)<1.1)continue
      const x=position.getX(i)
      assert.ok(Math.abs(x)>4.5&&Math.abs(x)<7.7,'clear flight path')
      assert.ok(position.getZ(i)<-17.45&&position.getZ(i)>-18)
      if(position.getY(i)>11.12)continue
      sides.add(Math.sign(x))
      assert.ok(uv.getX(i)*2048>1920&&uv.getX(i)*2048<2040,'clear of frame swatch')
    }
    const flags=roomType(entry)==='drape'
    assert.equal(sides.size,flags?2:0,entry.id)
    const ctx=fabric.material.map.image.getContext('2d')
    assert.deepEqual([...ctx.getImageData(2044,192,1,1).data],[255,255,255,255])
    if(flags){
      const ink=ctx.getImageData(1926,12,108,160).data
      const signature=Buffer.from(ink).toString('base64')
      assert.ok(!prints.has(signature),entry.city)
      prints.add(signature)
    }
    for(const {geometry,material} of group.children){
      geometry.dispose()
      material.map?.dispose()
      material.dispose()
    }
  }
})
