import assert from 'node:assert/strict'
import test from 'node:test'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {fitLeotard} from './arenas/fabric.js'
import {leotardArt} from './arenas/leotards.js'
import {leotardKey,leotardUrl,readLeotard,saveLeotard} from './arenas/wardrobe.js'
import {displayRig} from './visuals/rig.js'
import {homeKit} from '../pose/leotard.js'
import * as T from 'three'
import {arenas,championships,worlds,europeans,arenaById,arenaUrl,gym} from './arenas/catalog.js'
import {badgeBook} from './arenas/badges.js'
import {disposeRoom} from './arenas/field.js'
import {setPadColor} from '../studies/trampoline/pads.js'
import {createTrampoline} from '../studies/trampoline/model.js'

test('each championship has a distinct link and a complete competition floor',()=>{
  assert.equal(new Set(arenas.map(a=>a.id)).size,arenas.length)
  for(const series of [worlds,europeans]){
    const events=championships.filter(a=>a.series===series)
    const years=series===worlds?[2026,2025,2023,2022,2021,2019,2018,2017,2015,2014,2013,2011]:
      [2026,2024,2022,2021,2018,2016,2014,2012]
    assert.deepEqual(events.map(a=>a.year),years)
    assert.deepEqual(events.map(a=>a.edition),events.map((_,i)=>events[0].edition-i))
    for(const entry of events){
      assert.ok(entry.id.endsWith('-'+entry.year))
      assert.equal(arenaById(entry.id),entry)
      assert.ok(entry.city&&entry.venue&&entry.country&&entry.art)
      assert.ok(entry.winner&&entry.team)
      for(const color of [...entry.colors,...entry.seats,entry.floor,entry.pad,entry.mat,entry.runway]){
        assert.match(color,/^#[a-f0-9]{6}$/i)
      }
    }
  }
  const baku=championships.filter(entry=>entry.city==='Baku')
  assert.equal(baku.length,2)
  assert.equal(baku[0].venue,baku[1].venue)
  assert.notEqual(baku[0].art,baku[1].art)
})

test('arena links round-trip without changing discipline, game settings or fragment',()=>{
  for(const base of ['https://example.org/','https://example.org/dmt/','file:///web/dmt/index.html']){
    const source=base+'?feel=spring&bed=return&stats=max#practice'
    let url=new URL(source)
    for(const entry of championships){
      url=arenaUrl(url,entry)
      assert.equal(arenaById(url.searchParams.get('arena')),entry)
    }
    assert.equal(arenaUrl(url,gym).href,source)
  }
  for(const id of [null,'','toString','unknown','baku'])assert.equal(arenaById(id),gym)
})

test('changing pad colours preserves the sleeve label, loaded bed, contact height and springs',t=>{
  const model=createTrampoline()
  t.after(()=>model.dispose())
  model.setDeflection(.72,.36,-.14)
  const {geometry,material}=model.bed
  const before=geometry.attributes.position.array.slice()
  const springs=model.suspension.children.find(m=>m.isInstancedMesh).instanceMatrix.array
  const initialSprings=springs.slice()
  const height=model.heightAt(.36,-.14)
  const {sew,color}=model.pads.geometry.attributes
  const original=color.array.slice()
  let label=0
  while(label<color.count&&sew.getY(label)>0)label++
  assert.ok(label>0&&label<color.count)
  const initial=material.map.repeat.clone()
  for(const entry of [championships[0],championships.at(-1),gym]){
    setPadColor(model.pads,entry.pad)
    if(entry===gym)assert.deepEqual(color.array,original)
    else{
      assert.equal(new T.Color().fromBufferAttribute(color,0).getHexString(),entry.pad.slice(1))
      assert.deepEqual(color.array.slice(3*label),original.slice(3*label))
    }
    assert.equal(model.heightAt(.36,-.14),height)
    assert.ok(material.map.repeat.equals(initial))
    assert.deepEqual(geometry.attributes.position.array,before)
    assert.deepEqual(springs,initialSprings)
  }
})

test('a replaced arena releases shared buffers, maps and instances exactly once',()=>{
  const world=new T.Group(),room=new T.Group()
  world.add(room)
  const map=new T.Texture(),material=new T.MeshBasicMaterial({map})
  const box=new T.BoxGeometry(),mesh=new T.InstancedMesh(box,material,2)
  room.add(mesh,new T.Mesh(box,material))
  const counts=new Map()
  for(const item of [map,material,box,mesh]){
    counts.set(item,0)
    item.addEventListener('dispose',()=>counts.set(item,counts.get(item)+1))
  }
  disposeRoom(room)
  assert.equal(world.children.length,0)
  assert.deepEqual([...counts.values()],[1,1,1,1])
})

test('badges are per championship and shared across games without lost writes',()=>{
  const data=new Map()
  const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)}
  const first=badgeBook(storage),second=badgeBook(storage)
  assert.equal(first.earn(gym),false)
  assert.equal(first.earn({id:'unknown'}),false)
  assert.equal(first.count,0)
  const [world,european]=championships.filter(a=>a.city==='Baku')
  assert.equal(first.earn(world),true)
  assert.equal(first.earn(world),false)
  assert.equal(second.earn(european),true)
  first.sync()
  assert.equal(first.count,2)
  assert.ok(first.has(european))
  for(const entry of championships)first.earn(entry)
  const next=badgeBook(storage)
  assert.equal(next.count,championships.length)
  assert.equal(next.earn(world),false)
  assert.ok(!next.has(gym))
})

test('badges still work in memory if storage is unavailable',()=>{
  const denied=()=>{throw Error('Storage denied')}
  const book=badgeBook({getItem:denied,setItem:denied})
  assert.equal(book.earn(championships[0]),true)
  book.sync()
  assert.equal(book.earn(championships[0]),false)
  assert.equal(book.count,1)
})

test('arena and leotard links, persistence and fallback are independent',()=>{
  const venue=arenaById('birmingham-2011'),kit=arenaById('sofia-2022')
  const data=new Map([['tramped.arena.v1',venue.id]])
  const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)}
  const source=arenaUrl('https://example.org/dmt/?stats=max#practice',venue)
  const dressed=leotardUrl(source,kit)
  assert.equal(dressed.searchParams.get('arena'),venue.id)
  assert.equal(readLeotard(dressed.search,storage),kit)
  assert.equal(readLeotard(arenaUrl(dressed,gym).search,storage),kit)
  assert.equal(leotardUrl(dressed,gym).href,source.href)
  assert.equal(readLeotard('',storage),gym)
  saveLeotard(kit,storage)
  assert.equal(data.get('tramped.arena.v1'),venue.id)
  assert.equal(readLeotard('',storage),kit)
  assert.equal(readLeotard('?leotard=birmingham-2011',storage),venue)
  assert.equal(readLeotard('?leotard=unknown',storage),gym)
  data.set(leotardKey,'invalid')
  assert.equal(readLeotard('',storage),gym)
  const denied=()=>{throw Error('Storage denied')}
  saveLeotard(kit,{setItem:denied})
  assert.equal(readLeotard('',{getItem:denied}),gym)
  assert.equal(readLeotard(dressed.search,{getItem:denied}),kit)
})

test('Both Tramped swatches are steel blue with fewer bright accents on the singlet',t=>{
  globalThis.Path2D=Path2D
  t.after(()=>{delete globalThis.Path2D})
  const accents=female=>{
    const canvas=leotardArt(createCanvas(400,500),gym,true,female)
    const {data}=canvas.getContext('2d').getImageData(0,0,400,500)
    let blue=0,bright=0,opaque=0
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<230)continue
      opaque++
      if(data[i+2]>data[i]+20)blue++
      if(data[i]>175&&data[i+1]>195&&data[i+2]>210)bright++
    }
    assert.ok(opaque>50000&&blue>.85*opaque)
    return bright/opaque
  }
  const singlet=accents(false)
  assert.ok(singlet>0&&singlet<accents(true)/2)
})

for(const athlete of ['male','female'])test(athlete+' — every competition print reuses one texture and can return to training',t=>{
  const rig=displayRig(athlete)
  const {geometry,material}=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const positions=geometry.attributes.position.array.slice()
  const dress=fitLeotard(rig)
  const shader={uniforms:{},vertexShader:'',fragmentShader:'#include <map_fragment>'}
  material.onBeforeCompile(shader)
  const {hasPrint,panelMap,clothColor,homeDesign}=shader.uniforms
  assert.match(shader.fragmentShader,/texture2D\(panelMap,panelUV\)/)
  const hips=rig.root.getObjectsByProperty('isMesh',true).filter(m=>m.material.userData.leotard)
  assert.equal(hips.length,athlete==='female'?2:0)
  for(const hip of hips){
    const part={uniforms:{},vertexShader:'#include <uv_vertex>',fragmentShader:'#include <color_fragment>'}
    hip.material.onBeforeCompile(part)
    assert.equal(part.uniforms.panelMap,panelMap)
    assert.equal(part.uniforms.hasPrint,hasPrint)
    assert.match(part.fragmentShader,/texture2D\(panelMap,panelUV\)/)
  }
  assert.equal(hasPrint.value,false)
  assert.equal(panelMap.value,null)
  assert.equal(homeDesign.value,true)
  rig.dress({...homeKit,accent:'#55acee'})
  assert.equal(homeDesign.value,false)
  globalThis.Path2D=Path2D
  globalThis.document={createElement:()=>createCanvas(1,1)}
  t.after(()=>{delete globalThis.document;delete globalThis.Path2D})
  const designs=new Set()
  let texture
  for(const entry of championships){
    dress(entry)
    assert.ok(hasPrint.value)
    assert.equal(homeDesign.value,false)
    texture??=panelMap.value
    assert.equal(panelMap.value,texture)
    assert.deepEqual([texture.image.width,texture.image.height],[256,320])
    designs.add(texture.image.toDataURL())
  }
  assert.equal(designs.size,championships.length)
  dress(gym)
  assert.equal(hasPrint.value,false)
  assert.equal(homeDesign.value,true)
  assert.equal('#'+clothColor.value.getHexString(),homeKit.body)
  assert.deepEqual(geometry.attributes.position.array,positions)
  let released=false
  texture.addEventListener('dispose',()=>{released=true})
  material.dispose()
  assert.ok(released)
})
