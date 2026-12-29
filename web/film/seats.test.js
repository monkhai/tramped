import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {Color,DoubleSide,PerspectiveCamera,Vector3} from 'three'
import {arenaById,championships} from '../arenas/catalog.js'
import {start} from '../dmt/course.js'
import {seating,upholstery} from './seats.js'
import {eventFloor} from './competition.js'

// A half-back, repeated on both returns, and a guard post. The first
// placement is the actual fourth-row centre seat in bowl's left rear bay.
function fixture(){
  const data=[0,0x53,0x45,0x41,0x31] // deliberately unaligned SEA1
  const word=n=>data.push(n&255,(n>>8)&255)
  const colors=0xabd
  for(const n of [colors,2,16,0,24,0])word(n)
  for(let i=0;i<colors;i++){
    if(i===0xabc)data.push(128,60,25)
    else if(i===0x123)data.push(255,255,255)
    else data.push(0,0,0)
  }
  function shape(points,copies){
    for(const n of [4,6,copies])word(n)
    for(const n of points)word(Math.round(n*4096))
    data.push(0,1,2,0,2,3)
  }
  function place(x,y,z,yaw,lit){
    for(const c of [x,y,z])word(Math.round(c*512))
    word(Math.round(yaw*32768/Math.PI))
    // Palette indices 0xabc and 0x123 share a byte, as in seating._pack.
    if(lit)data.push(0xbc,0x3a,0x12,0,0,0)
    else data.push(0,0,0,0,0,0)
  }
  shape([0,.329,-.032,.183,.329,-.007,.211,.825,-.125,0,.872,-.161],3)
  place(-25.2,1.6450817,-20.5135,-.01048864,true)
  place(-29.9535,.62,-13.3,Math.PI/2,false)
  place(29.9535,.62,-13.3,-Math.PI/2,true)
  shape([-.022,0,0,.022,0,0,.022,.944,0,-.022,.944,0],1)
  place(-21,.62,-17.533,0,true)
  return Uint8Array.from(data).subarray(1)
}

const point=(mesh,i)=>new Vector3().fromBufferAttribute(mesh.geometry.attributes.position,i)

test('DMT start preserves the fourth-row back tilt and the separate rail at its true depth',()=>{
  const {children:[rear]}=seating(fixture(),'bowl')
  const base=point(rear,0),crest=point(rear,3)
  assert.ok(base.distanceTo(new Vector3(-25.199664,1.974082,-20.545498))<.002)
  assert.ok(crest.distanceTo(new Vector3(-25.198311,2.517082,-20.674491))<.002)
  const x=start+1.44
  const camera=new PerspectiveCamera(360/Math.PI*Math.atan(4.32/20.8),1580/854,.1,115)
  camera.position.set(x+10.4*Math.sin(.31),2.91,10.4*Math.cos(.31))
  camera.lookAt(x,1.23,0)
  camera.updateMatrixWorld()
  // A single sloped projection displaced this same crest 29 px left.
  const offset=(crest.project(camera).x-base.project(camera).x)*790
  assert.ok(Math.abs(offset-2.65)<.05)
  assert.ok(point(rear,7).distanceTo(new Vector3(-21.022,1.564,-17.533))<.002)
  assert.deepEqual([...rear.geometry.index.array],[0,1,2,0,2,3,4,5,6,4,6,7])
})

test('Side bays face inwards and preserve independent per-vertex light on linked shapes',()=>{
  const {children:[rear,left,right]}=seating(fixture(),'timber')
  assert.ok(point(left,1).z<point(left,0).z&&point(right,1).z>point(right,0).z)
  assert.ok(point(left,3).x<point(left,0).x&&point(right,3).x>point(right,0).x)
  const colors=rear.geometry.attributes.color
  assert.ok(Math.abs(colors.getX(0)-.21586)<1e-5)
  assert.ok(Math.abs(colors.getY(0)-.04519)<1e-5)
  assert.equal(colors.getZ(1),1)
  assert.equal(left.geometry.attributes.color.getZ(1),0)
  assert.equal(right.geometry.attributes.color.getZ(1),1)
  assert.equal(left.material,rear.material)
  assert.equal(rear.material.toneMapped,false)
  assert.equal(rear.material.side,DoubleSide)
  assert.equal(rear.material.color.r,1.26)
  assert.equal(seating(fixture(),'drape').children[0].material.color.r,1.03)
})

test('Malformed seating assets fail before invalid indices reach WebGL',()=>{
  const bytes=fixture()
  assert.throws(()=>seating(bytes.subarray(0,12),'bowl'),/header/)
  assert.throws(()=>seating(bytes.subarray(0,-1),'bowl'),/prototype/)
  const bad=bytes.slice()
  bad[8]++
  assert.throws(()=>seating(bad,'bowl'),/size/)
  bytes[bytes.length-1]=255
  assert.throws(()=>seating(bytes,'bowl'),/colour/)
  bytes[bytes.length-15]=4
  assert.throws(()=>seating(bytes,'bowl'),/index/)
})

// Interleave both chair poses with the four hardware sizes in SEA1. Give
// every prototype identical palette references to catch a global tint.
function samples(x=0,z=-18.05){
  const sizes=[8,54,12,54,10,180]
  const light=[[12,33,64],[24,46,82],[1,5,14],[166,198,228],[16,58,185],[15,21,31]]
  const data=[0x53,0x45,0x41,0x31]
  const word=n=>data.push(n&255,(n>>8)&255)
  for(const n of [light.length,sizes.length,sizes.reduce((a,b)=>a+b),0,3*sizes.length,0])word(n)
  data.push(...light.flat())
  for(const count of sizes){
    for(const n of [count,3,1])word(n)
    for(let i=0;i<count;i++){
      word(i%2*200)
      word(Math.floor(i/2)*20)
      word(0)
    }
    data.push(0,1,2)
    for(const c of [x,.62,z,0])word(Math.round(c*512))
    for(let i=0;i<count;i+=2)data.push(i%6,(i%6+1)<<4,0)
  }
  return Uint8Array.from(data)
}

function rgb(mesh,i){
  const color=mesh.geometry.attributes.color
  return [color.getX(i),color.getY(i),color.getZ(i)]
}
const level=([r,g,b])=>.2126*r+.7152*g+.0722*b
const lower=(entry,bytes=samples(),kind='bowl')=>seating(bytes,kind,entry).children[0]

test('Sofia reds keep directional brightness, deep shadow and both kinds of glint',()=>{
  const source=lower()
  for(const id of ['sofia-2022','sofia-2017','sofia-2013','birmingham-2011']){
    const red=lower(arenaById(id))
    for(const start of [8,74]){
      for(const i of [start,start+30]){
        const [r,g,b]=rgb(red,i)
        assert.ok(r>b&&b>g)
        assert.ok(level(rgb(red,i+1))>level(rgb(red,i)))
        for(const j of [2,3,4])assert.deepEqual(rgb(red,i+j),rgb(source,i+j))
      }
      for(let i=start;i<start+54;i++){
        assert.ok(Math.abs(level(rgb(red,i))-level(rgb(source,i)))<1/65535)
      }
    }
  }
})

test('Neutral upholstery retains blue ambient light in both rooms',()=>{
  for(const [kind,i] of [['bowl',8],['drape',13]]){
    const original=rgb(lower(undefined,samples(),kind),i)
    const tinted=rgb(lower({seats:['#777777']},samples(),kind),i)
    assert.ok(tinted[2]>tinted[1]&&tinted[1]>tinted[0])
    assert.ok(tinted[2]-tinted[0]<(original[2]-original[0])*.25)
    assert.ok(Math.abs(level(tinted)-level(original))<1/65535)
  }
})

test('Rails, supports and geometry stay byte-identical when chairs change',()=>{
  const bytes=samples(),before=lower(undefined,bytes),after=lower(arenaById('sofia-2022'),bytes)
  for(const [start,end] of [[0,8],[62,74],[128,318]]){
    const range=mesh=>mesh.geometry.attributes.color.array.subarray(3*start,3*end)
    assert.deepEqual(range(after),range(before))
  }
  assert.deepEqual(after.geometry.attributes.position.array,before.geometry.attributes.position.array)
  assert.deepEqual(after.geometry.index.array,before.geometry.index.array)
  assert.deepEqual(bytes,samples())
})

test('Two-argument calls, original venues and missing palettes use the bake untouched',()=>{
  const bytes=samples()
  for(const kind of ['bowl','timber','drape']){
    const original=seating(bytes,kind).children[0].geometry.attributes.color.array
    for(const entry of [undefined,null,{},{seats:[]},arenaById('tokyo-2019'),arenaById('birmingham-2023')]){
      assert.equal(upholstery(entry,0,-30),undefined)
      assert.deepEqual(lower(entry,bytes,kind).geometry.attributes.color.array,original)
    }
  }
})

test('the shared catalogue palette follows the bay boundaries around both corners',()=>{
  const source=rgb(lower(),8)
  for(const id of ['baku-2018','baku-2021']){
    const entry=arenaById(id)
    for(let bay=-3;bay<=3;bay++){
      const x=bay*8.4,swatch=upholstery(entry,x,-30)
      const want=new Color(entry.seats[(bay+8)%5])
      assert.deepEqual(swatch,want.multiplyScalar(1/level(want.toArray())))
      for(const dx of [-3.24,3.24]){
        const actual=rgb(lower(entry,samples(x+dx)),8)
        swatch.toArray().forEach((c,i)=>{
          assert.ok(Math.abs(actual[i]-(.18*source[i]+.82*level(source)*c))<1/65535)
        })
      }
    }
    for(const side of [-1,1]){
      assert.deepEqual(upholstery(entry,side*31,-22),upholstery(entry,side*25.2,-28))
      assert.deepEqual(upholstery(entry,side*34,-19),upholstery(entry,side*40,-13.3))
    }
  }
})

test('a Baku row mixes the five seat colours without moving a single chair',()=>{
  for(const id of ['baku-2018','baku-2021']){
    const event=eventFloor(arenaById(id))
    const colours=new Set()
    for(let i=-6;i<=6;i++){
      const block=samples(.54*i)
      const pan=lower(event,block)
      colours.add(rgb(pan,8).join(','))
      assert.deepEqual(pan.geometry.attributes.position.array,lower(undefined,block).geometry.attributes.position.array)
    }
    assert.ok(colours.size>=4&&colours.size<=event.seats.length,id)
  }
})

test('the Baku covers skip chairs and people, preserving the steps and adjacent banks',()=>{
  for(const id of ['baku-2018','baku-2021']){
    const entry=eventFloor(arenaById(id))
    for(const x of entry.covers)for(const gallery of [null,{width:384,height:800}]){
      const triangles=(u,z)=>seating(samples(u,z),'bowl',entry,gallery).children[0].geometry.index.count/3
      assert.equal(triangles(x,-18.05),4)
      assert.equal(triangles(x,-23.4),4)
      assert.ok(triangles(x,-25)>4)
      assert.ok(triangles(0,-18.05)>4)
      assert.ok(triangles(x,-13.3)>4)
    }
  }
})

test('All recoloured catalogue swatches supply linear unit luminance to the upper shader',()=>{
  for(const entry of championships){
    if(['birmingham-2023','tokyo-2019'].includes(entry.id))continue
    for(const x of [-44,-25.2,-8.4,0,8.4,25.2,44]){
      const c=upholstery(entry,x,-30)
      assert.ok(Math.abs(level(c.toArray())-1)<1e-10,entry.id)
    }
  }
})

test('a seated crowd reuses each venue’s batches and costs fewer triangles than the empty chairs',()=>{
  for(const kind of ['bowl','drape','timber']){
    const bytes=readFileSync(new URL('./assets/'+kind+'-seats.bin',import.meta.url))
    const empty=seating(bytes,kind)
    const gallery={width:384,height:800}
    const first=arenaById('sofia-2022')
    const full=seating(bytes,kind,first,gallery)
    const repeat=seating(bytes,kind,first,gallery)
    const other=seating(bytes,kind,arenaById('birmingham-2023'),gallery)
    const totals=bank=>bank.children.reduce(([n,t],{geometry:g})=>
      [n+g.attributes.position.count,t+g.index.count/3],[0,0])
    const [before,triangles]=totals(empty),[after,occupied]=totals(full)
    assert.equal(full.children.length,empty.children.length)
    assert.ok(after<before*.8&&occupied<triangles*.7,kind+' seating budget')
    let varied=false
    for(const [i,mesh] of full.children.entries()){
      assert.equal(mesh.material,full.children[0].material)
      assert.equal(mesh.material.map.image,gallery)
      assert.equal(mesh.material.transparent,false)
      assert.ok(mesh.material.alphaTest>0)
      const {position,uv}=mesh.geometry.attributes
      assert.equal(uv.count,position.count)
      assert.ok(uv.normalized)
      assert.deepEqual(uv.array,repeat.children[i].geometry.attributes.uv.array)
      assert.equal(mesh.castShadow,false)
      const next=other.children[i].geometry.attributes
      assert.deepEqual(position.array,next.position.array)
      if(uv.array.some((v,j)=>v!==next.uv.array[j]))varied=true
      assert.deepEqual(position.array,repeat.children[i].geometry.attributes.position.array)
    }
    assert.ok(varied,kind+' varied spectators')
    for(const bank of [empty,full,repeat,other]){
      for(const mesh of bank.children)mesh.geometry.dispose()
      bank.children[0].material.map?.dispose()
      bank.children[0].material.dispose()
    }
  }
})
