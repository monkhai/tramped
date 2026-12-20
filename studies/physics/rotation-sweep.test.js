import test from 'node:test'
import assert from 'node:assert/strict'
import {warm,replay,sweepShape,onset} from './rotation-sweep.mjs'

test('cached shape openings agree with direct ReleaseFlight replays, including interrupted taps and holds',()=>{
  const w=warm()
  for(const key of ['KeyF','KeyD','KeyS']){
    const result=sweepShape(w,key,[100,50],true)
    assert.ok(result.verified>=50)
    assert.ok(result.maxErrorDegrees<1e-7)
  }
})

test('a charge committed anywhere on the bed matches a takeoff release at equal power',()=>{
  const w=warm()
  for(const charge of [1,50,100]){
    const run=release=>replay(w,{release,down:-1,up:205,charge})
    assert.deepEqual(run(-w.bed),run(0))
    assert.deepEqual(run(-1),run(0))
    assert.equal(run(-w.bed-1).firstMotionMs,null)
    assert.equal(run(w.rise).firstMotionMs,null)
    assert.equal(run(Infinity).firstMotionMs,null)
  }
})

test('a held layout carries the impulse across entry and fades out over the next 20 ticks',()=>{
  const w=warm()
  for(const down of [0,3,24]){
    for(const charge of [50,100]){
      const run=delay=>replay(w,{release:down+delay,down,up:205,charge})
      const before=run(19),onEntry=run(20)
      assert.equal(onEntry.boostMs,(down+20)*5)
      assert.equal(before.boostMs,onEntry.boostMs)
      assert.ok(Math.abs(before.at[500].angle-onEntry.at[500].angle)<2)
      let previous=onEntry.at[500].angle
      for(let i=21;i<=40;i++){
        const after=run(i)
        assert.equal(after.boostMs,i===40?null:(down+i)*5)
        assert.ok(after.at[500].angle<previous)
        previous=after.at[500].angle
      }
    }
  }
})

test('releasing an interrupted layout before the arrow forfeits carry, even one tick earlier',()=>{
  const w=warm()
  for(const release of [20,21,25,39]){
    const run=(up,key='KeyF')=>replay(w,{release,down:0,up,key})
    for(const up of [1,10,19,release-1])assert.equal(run(up).boostMs,null)
    assert.equal(run(release).boostMs,release*5)
    assert.equal(run(release+1).boostMs,release*5)
    for(const key of ['KeyS','KeyD'])assert.equal(run(205,key).boostMs,null)
  }
})

test('the onset report covers every charge at each release tick exactly once',()=>{
  const w=warm(),charges=[1,50,100],report=onset(w,charges)
  assert.equal(report.schedules,(w.N+w.bed+1)*charges.length)
  let next=report.firstReleaseMs
  for(const band of report.stages){
    assert.equal(band.fromMs,next)
    assert.ok(band.throughMs>=band.fromMs)
    assert.ok(band.single<=band.started&&band.boosted<=band.started&&band.started<=charges.length)
    next=band.throughMs+5
  }
  assert.equal(next,report.lastReleaseMs+5)
  for(const [up,charge,firstMotion,boost,at300,at500,angle,land] of report.samples){
    const m=replay(w,{release:up/5,charge,down:report.downMs/5,up:report.upMs/5})
    assert.deepEqual([firstMotion,boost,at300,at500,angle,land],
      [m.firstMotionMs,m.boostMs,m.at[300].angle,m.at[500].angle,Number(m.angle.toFixed(2)),m.land])
  }
})
