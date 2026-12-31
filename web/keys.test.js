import assert from 'node:assert/strict'
import test from 'node:test'
import {actions,assign,bindable,label,lookup,restoreBindings,standard} from './keys.js'

test('Free Play starts with the documented seven action keys plus reset and camera',()=>{
  const expected=['Space','KeyS','KeyD','KeyF','ArrowLeft','ArrowRight','ArrowUp','KeyR','KeyC']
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

test('restoring keys preserves custom bindings, including A assigned to tuck',()=>{
  const saved={...standard,KeyS:'KeyA',KeyA:'KeyS'}
  const restored=restoreBindings(saved)
  assert.deepEqual(restored,{...standard,KeyS:'KeyA'})
  assert.equal(lookup(restored,'KeyA'),'KeyS')
})

test('the standard game leaves A free and has no Exit action',()=>{
  assert.equal(lookup(standard,'KeyA'),undefined)
  assert.throws(()=>assign(standard,'KeyA','KeyB'),RangeError)
  assert.throws(()=>assign(standard,'Shift','KeyA'),RangeError)
})

test('the contact preview maps A to the recorded exit action and ignores both Shift keys',()=>{
  const preview=restoreBindings(null,true)
  assert.equal(lookup(preview,'KeyA'),'Shift')
  assert.equal(label(preview.Shift),'A')
  for(const code of ['ShiftLeft','ShiftRight']){
    assert.equal(lookup(preview,code),undefined)
    assert.equal(lookup(standard,code),undefined)
    assert.equal(bindable(code),false)
  }
})

test('Exit keeps existing A bindings usable and participates in saved key swaps',()=>{
  const custom={...standard,KeyS:'KeyA'}
  const preview=restoreBindings(custom,true)
  assert.deepEqual(preview,{...custom,Shift:'KeyS'})
  assert.deepEqual(restoreBindings({...custom,Shift:'KeyA'},true),preview)
  const swapped=assign(preview,'Shift','KeyA')
  assert.deepEqual(swapped,{...standard,Shift:'KeyA'})
  assert.deepEqual(restoreBindings(swapped,true),swapped)
  assert.deepEqual(restoreBindings(swapped),standard)
})
