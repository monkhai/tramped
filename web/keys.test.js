import assert from 'node:assert/strict'
import test from 'node:test'
import {actions,assign,bindable,label,lookup,restoreBindings,standard} from './keys.js'

test('Free Play starts with the documented eight action keys plus reset and camera',()=>{
  const expected=['Space','KeyA','KeyS','KeyD','KeyF','ArrowLeft','ArrowRight','ArrowUp','KeyR','KeyC']
  assert.deepEqual(Object.keys(actions),expected)
  for(const key of expected)assert.equal(lookup(standard,key),key)
  assert.equal(label('ArrowUp'),'↑')
  assert.equal(label('KeyF'),'F')
})
test('a key swap keeps every action reachable and restores without mutating defaults',()=>{
  const swapped=assign(standard,'ArrowUp','Space')
  assert.equal(lookup(swapped,'Space'),'ArrowUp')
  assert.equal(lookup(swapped,'ArrowUp'),'Space')
  assert.deepEqual(restoreBindings(swapped),swapped)
  assert.equal(lookup(standard,'Space'),'Space')
  const side=assign(swapped,'ArrowUp','KeyT')
  assert.equal(lookup(side,'Space'),undefined)
  assert.equal(lookup(side,'KeyT'),'ArrowUp')
})
test('reserved keys, invalid saved maps and duplicate assignments cannot break play',()=>{
  for(const key of ['Escape','Tab','F5','Enter','MetaLeft','KeyAfoo','__proto__',null])assert.ok(!bindable(key))
  for(const invalid of [null,{}, {...standard,Space:'SpaceB'}, {...standard,KeyF:'KeyC'}])
    assert.deepEqual(restoreBindings(invalid),standard)
  assert.throws(()=>assign(standard,'Space','Escape'))
})

test('adding puck preserves legacy bindings, even when A is already taken',()=>{
  const {KeyA,...legacy}=standard
  legacy.KeyS=KeyA
  assert.deepEqual(restoreBindings(legacy),{...legacy,KeyA:'KeyB'})
})
