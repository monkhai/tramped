import assert from 'node:assert/strict'
import test from 'node:test'
import {clearControls,missFeedback} from './practice-controls.js'
import {flipCharge} from './hud.js'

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

test('flip charge button marks release-ready only on the charged direction inside the release zone',()=>{
  const button=flip=>{
    const classes=new Set(),props=new Map()
    return {
      dataset:{flip:String(flip)},
      style:{
        getPropertyValue:k=>props.get(k)??'',
        setProperty:(k,v)=>props.set(k,v)
      },
      classList:{
        toggle:(name,on)=>on?classes.add(name):classes.delete(name),
        has:name=>classes.has(name)
      }
    }
  }
  const left=button(1),right=button(-1)
  flipCharge(left,.6,false);flipCharge(right,.6,false)
  assert.equal(left.style.getPropertyValue('--charge'),'60%')
  assert.equal(left.classList.has('release-ready'),false)
  assert.equal(right.classList.has('release-ready'),false)
  flipCharge(left,.6,true);flipCharge(right,.6,true)
  assert.equal(left.classList.has('release-ready'),true)
  assert.equal(right.classList.has('release-ready'),false)
  flipCharge(left,1,true)
  assert.equal(left.classList.has('full-charge'),true)
  assert.equal(left.classList.has('release-ready'),true)
  flipCharge(left,1,false)
  assert.equal(left.classList.has('full-charge'),true)
  assert.equal(left.classList.has('release-ready'),false)
  flipCharge(left,0,true)
  assert.equal(left.classList.has('release-ready'),false)
})
