import assert from 'node:assert/strict'
import test from 'node:test'
import {clearControls,chargeLabel,missFeedback} from './practice-controls.js'

test('the charge meter reports power and a queued flip without a prompt',()=>{
  assert.equal(chargeLabel({hand:1,charge:0}),'Charge 0%')
  assert.equal(chargeLabel({hand:-1,charge:.5268}),'Charge 53%')
  assert.equal(chargeLabel({hand:-1,charge:.999}),'Charge 99%')
  assert.equal(chargeLabel({hand:1,charge:1}),'Full power')
  assert.equal(chargeLabel({hand:0,armed:-.8}),'Flip queued')
  assert.equal(chargeLabel({hand:0,armed:0}),'')
})

test('rotation misses explain the nearest upright flip without hiding other reasons',()=>{
  const miss=angle=>missFeedback({reason:'Rotation unfinished',flip:angle/360})
  assert.equal(miss(321.99),'322° · 38° short of 360°')
  assert.equal(miss(405.1),'405° · 45° past 360°')
  assert.equal(miss(540),'540° · Half a turn from upright')
  assert.equal(miss(672),'672° · 48° short of 720°')
  for(const reason of ['Off center','Twist unfinished','Open earlier'])
    assert.equal(missFeedback({reason,flip:.87}),reason)
})

test('retry keeps every held Jump source, including remapped keys, and drops all other inputs',()=>{
  const physical=new Map([['KeyJ','Space'],['Space','KeyS']])
  const pointers=new Map([[6,'ArrowLeft'],[10,'Space'],[12,'Space']])
  assert.equal(clearControls(physical,pointers,true),true)
  assert.deepEqual([...physical],[['KeyJ','Space']])
  assert.deepEqual([...pointers],[[10,'Space'],[12,'Space']])
  physical.delete('KeyJ')
  pointers.delete(10)
  assert.equal(clearControls(physical,pointers,true),true)
  pointers.delete(12)
  assert.equal(clearControls(physical,pointers,true),false)
})

test('normal clears forget all holds and retries cannot invent a jump',()=>{
  const physical=new Map([['Space','Space']]),pointers=new Map([[3,'Space']])
  assert.equal(clearControls(physical,pointers),false)
  assert.equal(physical.size+pointers.size,0)
  pointers.set(9,'KeyF')
  assert.equal(clearControls(physical,pointers,true),false)
  assert.equal(physical.size+pointers.size,0)
})
