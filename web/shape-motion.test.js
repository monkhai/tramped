import assert from 'node:assert/strict'
import test from 'node:test'
import {Flight,bodyMeter,poses,tick} from './flight.js'

const meter=bodyMeter()
function advance(f,steps){
  for(let i=0;i<steps;i++)f.step()
}
function takeoff(jump,flip=1){
  const f=new Flight({flip},meter)
  f.press('Space')
  while(f.count<jump && f.total<30){
    if(f.phase==='bed'&&f.count===jump-1){
      if(!f.t)f.press('ArrowLeft')
      if(f.charge===1)f.release('ArrowLeft')
    }
    f.step()
  }
  assert.equal(f.count,jump)
  assert.ok(f.spin>0)
  return f
}
function land(f){
  for(let i=0;i<3/tick&&f.phase==='air';i++)f.step()
  return f.lastLanding
}

test('the overhead hold starts at takeoff and cannot restart in midair',()=>{
  for(const key of ['KeyS','KeyD']){
    const early=takeoff(6),duringReach=takeoff(6),late=takeoff(6)
    early.press(key)
    advance(early,12)
    assert.deepEqual(early.pose,poses.takeoff)
    advance(duringReach,8)
    duringReach.press(key)
    advance(duringReach,4)
    assert.deepEqual(duringReach.pose,early.pose)
    advance(early,7)
    advance(duringReach,7)
    assert.ok(Math.abs(early.pose.hip-duringReach.pose.hip)<1e-7)
    advance(late,72)
    late.press(key)
    late.step()
    assert.ok(late.pose.hip>0)
    advance(late,7)
    assert.ok(late.pose.hip>=10)
  }
})

test('a descending shape change uses the current shoulder position',()=>{
  for(const key of ['KeyD','KeyS','KeyF']){
    const f=takeoff(6)
    advance(f,129)
    const shoulder=f.pose.shoulder
    f.press(key)
    f.step()
    assert.ok(Math.abs(shoulder-f.pose.shoulder)<5)
  }
})

test('one more step in a nearly complete tuck no longer reverses the rotation gain',()=>{
  let angle=0
  for(let time=55;time<=64;time++){
    const f=takeoff(12,1.2)
    f.press('KeyS')
    advance(f,time)
    f.release('KeyS')
    const current=land(f).flip*360
    if(angle)assert.ok(current>=angle && current-angle<2,angle+' to '+current)
    angle=current
  }
})

test('full charge at the same height permits a layout, full tuck and full pike at default power',()=>{
  for(const [key,shape] of [['KeyS','tuck'],['KeyD','pike'],['KeyF','straight']]){
    const f=takeoff(12)
    f.press(key)
    advance(f,78)
    assert.deepEqual(f.pose,poses[shape])
    if(key!=='KeyF')f.release(key)
    const result=land(f)
    assert.ok(result.ok)
    assert.equal(Math.round(result.flip),1)
    assert.equal(result.shape,shape)
  }
})

test('an early release remains visible across touchdown and clears on the next charge',()=>{
  const f=new Flight({},meter)
  f.press('Space')
  advance(f,145)
  f.press('ArrowLeft')
  f.release('ArrowLeft')
  f.step()
  assert.equal(f.phase,'bed')
  assert.equal(f.armed,0)
  assert.match(f.notice,/early release/i)
  f.press('ArrowLeft')
  assert.equal(f.notice,'')
})
