import assert from 'node:assert/strict'
import test from 'node:test'
import {bodyMeter, Flight, tick} from './flight.js'

const meter=bodyMeter()
const left='ArrowLeft',right='ArrowRight'
function until(f,done){
  for(let i=0;i<6000;i++){
    if(done())return
    assert.notEqual(f.phase,'miss',f.notice)
    f.step()
  }
  assert.fail('Timed out on jump '+f.count+' in '+f.phase)
}

function approach(jump){
  const f=new Flight({},meter)
  f.press('Space')
  until(f,()=>f.phase==='air'&&f.count===jump-1&&f.v<0)
  return f
}

function layout(jump,{arrow=left,releaseOnBed=false,late=false}={}){
  const f=approach(jump)
  f.press(arrow)
  until(f,()=>f.phase==='bed'&&f.t>.16)
  assert.equal(f.charge,1)
  if(releaseOnBed)f.release(arrow)
  if(!late)f.press('KeyF')
  until(f,()=>f.phase==='air')
  assert.equal(f.count,jump)
  assert.equal(Math.sign(f.spin),arrow===left?1:-1)
  assert.equal(f.charge,0)
  assert.equal(f.hand,0)
  assert.equal(f.keys.has(arrow),!releaseOnBed)
  if(late){
    f.advance(.15)
    f.press('KeyF')
  }
  until(f,()=>f.t>=.4)
  assert.ok(Math.abs(f.angle)>Math.PI/2)
  const spin=f.spin
  f.release(arrow)
  assert.equal(f.spin,spin)
  assert.equal(f.notice,'')
  until(f,()=>f.phase!=='air')
  return f.lastLanding
}

test('a held arrow and F land one straight flip with F before or just after takeoff',()=>{
  for(const n of [6,8,10,12,20]){
    const held=layout(n)
    assert.equal(held.ok,true,'jump '+n)
    assert.equal(held.direction,'back')
    assert.equal(held.shape,'straight')
    assert.equal(Math.round(held.flip),1)
    assert.deepEqual(layout(n,{releaseOnBed:true}),held)
    assert.deepEqual(layout(n,{arrow:right}),{...held,direction:'front'})
    const late=layout(n,{late:true})
    assert.ok(late.ok&&Math.round(late.flip)===1)
  }
  assert.equal(layout(5).reason,'Rotation unfinished','a low bounce still needs more airtime')
})

test('a continuous hold flips once, then a fresh press can flip again',()=>{
  const f=approach(8)
  f.press(left)
  f.press('KeyF')
  until(f,()=>f.count===8)
  assert.ok(f.spin>0)
  until(f,()=>f.count===9)
  assert.equal(f.spin,0)
  assert.equal(f.charge,0)
  assert.ok(f.keys.has(left))
  f.release(left)
  assert.equal(f.notice,'')
  f.press(left)
  until(f,()=>f.count===10)
  assert.ok(f.spin>0)
})

test('overlapping arrows cannot rearm a spent key or switch the takeoff direction',()=>{
  const f=approach(8)
  f.press(left)
  f.press(right)
  f.press('KeyF')
  until(f,()=>f.count===8)
  assert.ok(f.spin>0)
  f.release(right)
  assert.equal(f.hand,0)
  f.press(right)
  f.step()
  assert.ok(f.hand<0&&f.charge>0)
  f.release(right)
  assert.equal(f.hand,0)
  until(f,()=>f.count===9)
  assert.equal(f.spin,0)
})

test('a late hold uses only the accumulated charge, including the takeoff tick',()=>{
  const full=approach(8),partial=approach(8)
  full.press(left)
  until(full,()=>full.count===8)
  until(partial,()=>partial.phase==='bed'&&partial.duration-partial.t<=19*tick)
  partial.press(left)
  until(partial,()=>partial.count===8)
  assert.ok(Math.abs(partial.spin/full.spin-19*tick/.316)<1e-9)
})
