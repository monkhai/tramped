import test from 'node:test'
import assert from 'node:assert/strict'
import {simulate} from './solve.js'
import {metrics} from './chart.js'
import {arrivals,arrival,comparison,comparisonUrl,csv,preset,settings} from './experiments.js'
import {checkpoints,reading} from './analysis.js'
import {compareFilm,film} from './references.js'
import {gameRates} from './timing.mjs'

test('the fitted movement cannot see the test athlete’s measured outcomes',()=>{
  const original=compareFilm()
  const other=structuredClone(film)
  other[1].release+=2
  other[1].return-=2
  other[1].folded[1]++
  other[1].extended[0]--
  const altered=compareFilm(other)
  assert.notDeepEqual(altered.trials[1].observed,original.trials[1].observed)
  assert.deepEqual(altered.trials[1].predicted,original.trials[1].predicted)
  const {observed,predicted}=original.trials[1]
  assert.equal(observed.foldedMs,420)
  assert.equal(observed.extendedMs,400)
  const [full,fit]=preset('depth')
  assert.equal(fit.push,original.push)
  assert.equal(fit.depth,original.depth)
  assert.equal(full.depth,100)
  assert.deepEqual({...full,depth:fit.depth},fit)
  assert.ok(Math.abs(predicted.foldedMs-observed.foldedMs)<80)
  assert.ok(Math.abs(predicted.extendedMs-observed.extendedMs)<80)
  // Keep the independent, less accurate prediction visible as well.
  assert.ok(predicted.equalHeightMs-observed.flightMs>80)
})

test('the real Timing replay measures each shape before, during and after the wrap',async()=>{
  const {straight,pike,tuck}=await gameRates()
  assert.ok(straight[0]<pike[0]&&pike[0]<tuck[0])
  assert.ok(straight[1]>straight[0]&&straight[2]<straight[1])
  for(const row of [pike,tuck])assert.ok(row[1]<row[0]&&row[1]<row[2])
})

test('a link preserves edited A, B, zoom, clock and camera and ignores unknown controls',()=>{
  const base='https://example.org/rotation.html?view=example'
  const a=settings({...preset('twist')[1],lean:-.95,travel:.23,incoming:-1.6})
  const b=settings({...a,arms:'wrap',hold:905,sweep:-60})
  const trial={id:'twist',pair:[a,b],view:'side',zoom:true,plot:'turns',time:-120,speed:.25}
  const link=comparisonUrl(base,trial)
  assert.deepEqual(comparison(link,Object.keys(metrics)),trial)
  const bad=comparison(base+'#v=1&id=toString&view=..&a.depth=10500&b.middle=bad&b.first=x&b.hold=-90&b.arms=wrap&plot=bad&time=Infinity&speed=0',Object.keys(metrics))
  assert.equal(bad.id,'shape')
  assert.equal(bad.plot,'rate')
  assert.equal(bad.pair[0].depth,100)
  assert.equal(bad.pair[1].hold,840)
  assert.equal(bad.pair[1].first,'pike')
  assert.equal(bad.pair[1].middle,'straight')
  assert.equal(bad.speed,.5)
  assert.equal(bad.time,970)
})

test('export includes both launches, finite traces and the exact inputs behind each trial',()=>{
  const runs=preset('twist').map(o=>simulate(o))
  const [header,...rows]=csv(runs).trim().split('\n').map(s=>s.split(','))
  assert.ok(!rows.flat().some(v=>['','undefined','NaN','Infinity'].includes(v)))
  assert.ok(rows.every(row=>row.length===header.length))
  for(const [i,r] of runs.entries()){
    const data=rows.filter(row=>row[0]===(i?'B':'A'))
    assert.equal(data.length,r.frames.length)
    const lift=data.filter(row=>row[header.indexOf('from_toe_off_ms')]==='0')
    assert.equal(lift.length,1)
    assert.equal(+lift[0][header.indexOf('input_sweep')],r.o.sweep)
    assert.equal(data.at(-1)[header.indexOf('stage')],'First contact')
  }
})

test('missing intervals stay missing if first touch interrupts the final transition',()=>{
  const r=simulate({...preset('twist')[1],change:1220,hold:1000})
  const [,mid,end]=checkpoints(r)
  assert.ok(reading(r,mid[1]))
  assert.equal(reading(r,end[1]),null)
})

test('each entry preset preserves its own incoming lean and momentum on reload',()=>{
  for(const [key,{lean,incoming}] of Object.entries(arrivals)){
    const b=settings({...preset('takeoff')[1],lean:lean+.2,incoming:incoming-1})
    assert.equal(arrival(b.incoming),key)
    assert.equal(b.incoming,incoming-1)
    assert.equal(b.lean,+(lean+.2).toFixed(2))
    assert.deepEqual(settings(b),b)
    const r=simulate(b)
    assert.equal(r.frames[0].momentum,b.incoming)
    assert.ok(r.launch.velocity.y>0)
  }
})
