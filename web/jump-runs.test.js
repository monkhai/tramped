import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import test from 'node:test'
import {ReleaseFlight,releaseTick} from './release-flight.js'
import {simulate,study,traces} from './jump-runs.mjs'

const recorded={skip:existsSync(new URL('../studies/decomp/traces/',import.meta.url))?false:'Optional recording archive is absent'}
test('the sample matches the rebound study and never links across a skipped contact',recorded,()=>{
  const clips=traces(),rows=clips.flatMap(c=>c.rows)
  assert.equal(clips.length,88)
  assert.equal(rows.length,434)
  assert.equal(rows.filter(r=>r.powered).length,380)
  for(const {rows} of clips)for(const [i,r] of rows.entries()){
    const previous=rows[i-1]
    assert.equal(Boolean(r.trick),previous?.jump===r.jump-1)
    if(r.trick)assert.equal(r.incoming,previous.h)
    assert.equal(r.throughContact,r.powered)
    if(r.powered)assert.ok(r.untilLaunch>140)
  }
})

test('the continuous simulation agrees with holding Space in ordinary ReleaseFlight',()=>{
  const game=new ReleaseFlight({jump:.5},()=>1)
  game.press('Space')
  const rows=simulate(.482,.5,Array.from({length:8},()=>({down:-5,hold:true})))
  for(const row of rows){
    let bed=0,air=0
    while(game.phase==='bed'&&bed++<500)game.step()
    assert.equal(game.phase,'air')
    assert.equal(game.peak,row.height)
    assert.equal(Math.round(bed*releaseTick*1000),row.bedMs)
    while(game.phase==='air'&&air++<500)game.step()
    assert.equal(game.phase,'bed')
    assert.equal(Math.round(air*releaseTick*1000),row.airMs)
  }
})

test('fixed-clock runs count only the first lost contact and preserve their full sample sizes',recorded,()=>{
  const {links,held}=study()
  const f=links.fixedClock
  assert.equal(f.runs,87)
  for(const groups of [f.byBed,f.byPower]){
    for(const key of ['runs','missed','missedRetimed'])
      assert.equal(Object.values(groups).reduce((n,s)=>n+s[key],0),f[key])
  }
  for(const groups of [f.byFirstMiss,f.byCause,f.byPreviousTrick])
    assert.equal(Object.values(groups).reduce((a,b)=>a+b,0),f.missed)
  assert.equal(links.tricks,links.afterAnyTrick.powered.n+links.afterAnyTrick.passive.n)
  for(const r of held.trials)assert.equal(r.data.length,r.powered+r.passive)
})
