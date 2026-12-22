import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {arenas,championships,worlds,europeans,arenaById,arenaUrl,gym} from './arenas/catalog.js'
import {badgeBook} from './arenas/badges.js'
import {disposeRoom} from './arenas/field.js'
import {createTrampoline} from '../studies/trampoline/model.js'

test('each championship has a distinct link and a complete competition floor',()=>{
  assert.equal(new Set(arenas.map(a=>a.id)).size,arenas.length)
  for(const series of [worlds,europeans]){
    const events=championships.filter(a=>a.series===series)
    assert.ok(events.length>=6)
    assert.deepEqual(events.map(a=>a.year),events.map(a=>a.year).sort((a,b)=>b-a))
    for(const entry of events){
      assert.ok(entry.id.endsWith('-'+entry.year))
      assert.equal(arenaById(entry.id),entry)
      assert.ok(entry.city&&entry.venue&&entry.country&&entry.art)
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

test('changing competition markings preserves a loaded bed, its contact height and springs',t=>{
  const model=createTrampoline()
  t.after(()=>model.dispose())
  model.setDeflection(.72,.36,-.14)
  const {geometry,material}=model.bed
  const before=geometry.attributes.position.array.slice()
  const springs=model.suspension.children.find(m=>m.isInstancedMesh).instanceMatrix.array
  const initialSprings=springs.slice()
  const height=model.heightAt(.36,-.14)
  const initial=material.map.repeat.clone()
  const shader={vertexShader:'',fragmentShader:'',uniforms:{}}
  material.onBeforeCompile(shader)
  for(const active of [true,false,true,false]){
    model.setCompetition(active)
    assert.equal(shader.uniforms.competition.value,active)
    assert.equal(material.map.repeat.equals(initial),!active)
    assert.deepEqual(material.map.repeat,material.bumpMap.repeat)
    assert.equal(model.heightAt(.36,-.14),height)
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
