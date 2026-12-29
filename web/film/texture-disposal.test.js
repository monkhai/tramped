import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {Mesh,ShaderLib,Texture} from 'three'
import {disposeRoom,releaseGraphics} from '../arenas/field.js'
import {displayRig} from '../visuals/rig.js'
import {shadeAthlete} from '../visuals/shading.js'

function surfaceBindings(root){
  const bindings=[]
  root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const shader={...ShaderLib.standard,uniforms:{}}
    mesh.material.onBeforeCompile(shader)
    for(const [name,uniform] of Object.entries(shader.uniforms)){
      if(uniform.value?.isTexture)bindings.push({name,uniform,map:uniform.value})
    }
  })
  return bindings
}

for(const athlete of ['male','female'])test(athlete+' surface maps survive repeated context loss',t=>{
  const rig=displayRig(athlete)
  const asset=rig.female?'female-shading':'shading'
  const data=readFileSync(new URL('../visuals/'+asset+'.bin',import.meta.url))
  shadeAthlete(rig,data,new Texture({width:1,height:1}),new Texture({width:1,height:1}))
  const bindings=surfaceBindings(rig.root)
  const maps=new Map(bindings.map(({name,map})=>[map,name]))
  assert.deepEqual([...maps.values()].sort(),[
    ...(rig.female?[]:['drape','drape']),'fabricDetails','fiber','jersey'
  ])
  const counts=new Map()
  for(const map of maps.keys()){
    const count=()=>counts.set(map,counts.get(map)+1)
    counts.set(map,0)
    map.addEventListener('dispose',count)
    t.after(()=>map.removeEventListener('dispose',count))
  }
  const images=bindings.map(({map})=>map.image)
  for(let cycle=1;cycle<=2;cycle++){
    releaseGraphics(rig.root)
    for(const [map,name] of maps)assert.equal(counts.get(map),cycle,name)
    const restored=surfaceBindings(rig.root)
    assert.equal(restored.length,bindings.length)
    bindings.forEach(({name,uniform,map},i)=>{
      assert.ok(uniform.value===map&&restored[i].map===map,name)
      assert.ok(map.image===images[i],name)
    })
  }
})

test('room disposal skips borrowed textures and counts shared maps once',()=>{
  const room=new Mesh(),shared=new Texture(),borrowed=new Texture()
  room.material.map=shared
  room.material.userData.shaderTextures=[shared]
  room.material.userData.preview=borrowed
  const released=[]
  for(const map of [shared,borrowed])map.addEventListener('dispose',()=>released.push(map.id))
  disposeRoom(room)
  assert.deepEqual(released,[shared.id])
})
