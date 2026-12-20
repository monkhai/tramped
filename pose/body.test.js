import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createAthlete} from './athlete.js'
import {homeKit,validKit} from './leotard.js'
import {initial} from './poses.js'
import {stance} from './stance.js'
import base from './assets/body.json' with {type:'json'}

const athlete=createAthlete()
const mesh=athlete.root.children.find(o=>o.isMesh && o.geometry.attributes.bindPoint)
const geometry=mesh.geometry

test('skin and garment maps stay fixed to the standing vertices through a pose change',()=>{
  athlete.applyPose(stance)
  const surfaces=[]
  athlete.root.traverse(obj=>{
    if(!obj.isMesh||!obj.material.userData.studySurface)return
    const {study,studyNormal,position}=obj.geometry.attributes
    assert.equal(study.count,position.count)
    assert.ok(studyNormal.array.every(Number.isFinite))
    assert.notEqual(study.array,position.array)
    assert.deepEqual(study.array,position.clone().applyMatrix4(obj.matrixWorld).array)
    surfaces.push({study,position,start:study.array.slice()})
  })
  assert.equal(surfaces.length,3)
  athlete.applyPose(initial.tuck)
  for(const {study,position,start} of surfaces){
    assert.deepEqual(study.array,start)
    assert.notDeepEqual(position.array,start)
  }
  athlete.applyPose({})
})

test('fitted upper body keeps valid quad indices and nested arm weights',()=>{
  assert.ok(base.vertices.length>5000)
  for(const row of base.vertices){
    const [,,,arm,lower,wrist,finger]=row
    assert.ok(row.every(Number.isFinite))
    assert.ok(arm<=1 && arm>=lower && lower>=wrist && wrist>=finger && finger>=0)
  }
  assert.ok(base.faces.every(face=>face.every(i=>Number.isInteger(i)&&i>=0&&i<base.vertices.length)))
})

test('neutral binding and skinning return exactly to the reference after posing',()=>{
  athlete.applyPose({})
  const {position,bindPoint}=geometry.attributes
  const start=position.array.slice()
  const a=new Vector3(), b=new Vector3()
  for(let i=0;i<position.count;i++){
    a.fromBufferAttribute(position,i)
    b.fromBufferAttribute(bindPoint,i)
    assert.ok(a.distanceTo(b)<1e-6)
  }
  for(const p of [...Object.values(initial),{neck:40,chestSide:30,middleTwist:20,shoulder:210,spread:120,elbow:137,wristTwist:-98}]){
    athlete.applyPose(p)
    assert.notDeepEqual(position.array,start)
    athlete.root.traverse(obj=>{
      if(!obj.isMesh)return
      const {position,normal}=obj.geometry.attributes
      assert.ok(position.array.every(Number.isFinite))
      assert.ok(normal.array.every(Number.isFinite))
    })
  }
  athlete.applyPose({})
  assert.deepEqual(position.array,start)
})

test('wardrobe colors and pattern vary without changing geometry or joint positions',()=>{
  athlete.applyPose(initial.pike)
  const vertices=geometry.attributes.position.array.slice()
  const matrix=athlete.joints.wrist.matrixWorld.clone()
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <map_fragment>'}
  mesh.material.onBeforeCompile(shader)
  const {clothColor,panelColor,bindingColor,patternIndex}=shader.uniforms
  const custom={pattern:'sides',body:'#204433',accent:'#eedbbc',binding:'#010203'}
  athlete.dress(custom)
  assert.equal(clothColor.value.getHexString(),'204433')
  assert.equal(panelColor.value.getHexString(),'eedbbc')
  assert.equal(bindingColor.value.getHexString(),'010203')
  assert.equal(patternIndex.value,1)
  assert.deepEqual(geometry.attributes.position.array,vertices)
  assert.ok(athlete.joints.wrist.matrixWorld.equals(matrix))
  assert.equal(validKit({...custom,body:'not a color'}),false)
  assert.equal(validKit({...custom,pattern:'constructor'}),false)
  assert.throws(()=>athlete.dress({pattern:'sweep'}))
  athlete.dress(homeKit)
  assert.equal(patternIndex.value,0)
  assert.equal('#'+clothColor.value.getHexString(),homeKit.body)
})
