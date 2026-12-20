import test from 'node:test'
import assert from 'node:assert/strict'
import {ReleaseFlight} from './release-flight.js'
import {sequence} from './run-study.mjs'

const tap=f=>{f.press('ArrowUp');f.release('ArrowUp')}
function until(f,test){
  for(let i=0;i<3000;i++){
    if(test(f))return
    assert.notEqual(f.phase,'miss')
    f.step()
  }
  assert.fail('Timed out on jump '+f.count)
}
function attempt(start,puck=false,hold=false){
  const f=new ReleaseFlight({},()=>1)
  f.press('Space')
  until(f,()=>f.phase==='air')
  if(puck)f.press('KeyS')
  until(f,()=>Math.round(f.t*1000)===start)
  tap(f)
  if(puck&&!hold)f.release('KeyS')
  if(!puck&&hold)f.press('KeyF')
  until(f,()=>f.t>=.3-1e-9)
  tap(f)
  until(f,()=>f.phase!=='air')
  return f
}

test('a straight twist ending on the last tick lands on feet and preserves the next jump',()=>{
  const early=attempt(135),edge=attempt(140),late=attempt(145)
  for(const f of [early,edge,late]){
    assert.equal(f.lastLanding.ok,true)
    assert.equal(f.lastLanding.to,'feet')
    assert.equal(f.peak,early.peak)
  }
  assert.equal(edge.lastLanding.twist,1)
  assert.equal(late.lastLanding.twist,.5)
  assert.equal(attempt(140,false,true).lastLanding.reason,'Release the shape before landing')
})

test('puck uses the Release opening time and still needs enough room to straighten',()=>{
  // The first full takes 708.1 ms. Allow 100 ms to unfold and a physics
  // tick to hand the finished turn back to the opening animation.
  for(const start of [0,35,40]){
    const f=attempt(start,true)
    assert.equal(f.lastLanding.ok,true)
    assert.equal(f.lastLanding.twist,start<=35?1:.5)
    assert.equal(f.lastLanding.twistShape,'puck')
    assert.equal(f.touch.hip,0)
  }
  assert.equal(attempt(0,true,true).lastLanding.ok,false)
})
test('a queued tap at the end of coasting survives the return to rest and fires only once',()=>{
  const f=new ReleaseFlight({},()=>1)
  f.press('Space')
  f.release('Space')
  until(f,()=>f.phase==='bed'&&f.peak===0)
  tap(f)
  until(f,()=>f.phase==='ready')
  assert.equal(f.twistQueued,1)
  f.press('Space')
  const n=f.count
  until(f,()=>f.lastLanding?.jump===n+1)
  assert.equal(f.lastLanding.twist,.5)
  until(f,()=>f.lastLanding?.jump===n+2)
  assert.equal(f.lastLanding.twist,0)
})
test('a half, full and half link without a height tax, missing one push affects later jumps',()=>{
  const linked=sequence(),skipped=sequence(true),plain=sequence(false,true)
  assert.deepEqual(linked.map(r=>r.peak),plain.map(r=>r.peak))
  for(const rows of [linked,skipped]){
    assert.deepEqual(rows.slice(4,7).map(r=>r.turned),[180,360,180])
    assert.equal(rows[6].linked,3)
    assert.equal(rows[6].score,220)
  }
  assert.ok(skipped[5].peak<skipped[4].peak)
  assert.ok(skipped[6].peak>skipped[5].peak&&skipped[6].peak<linked[6].peak)
})
