import test from 'node:test'
import assert from 'node:assert/strict'
import {Flight,bedDeflection,poses,rebound,standing,tick} from './flight.js'
import {createAthlete} from '../pose/athlete.js'
import {createBed} from '../studies/trampoline/bed.js'
import {TRAMPOLINE} from '../studies/trampoline/model.js'
import {measure} from './anatomy.js'

function until(game,done){
  for(let i=0;i<1200;i++){
    if(done(game))return i
    game.step()
  }
  assert.fail('Expected contact or liftoff')
}
function tap(game){
  game.press('Space')
  game.release('Space')
}
function firstReturn(){
  const game=new Flight({},()=>1)
  tap(game)
  until(game,s=>s.count===1&&s.phase==='bed')
  return game
}

test('held Space and automatic jumping keep the original powered contact',()=>{
  for(const auto of [false,true]){
    const game=new Flight({auto},()=>1)
    if(!auto)game.press('Space')
    assert.equal(until(game,s=>s.count===1&&s.phase==='bed'),146)
    assert.equal(game.peak,rebound(rebound(0,true),true))
    assert.equal(until(game,s=>s.phase==='air'),58)
  }
})

test('taps just before and after the first bed tick keep the same flip cutoff',()=>{
  // At 0.73× the first physics tick after touchdown costs 11.42 ms.
  for(const delay of [.010,.012]){
    const game=firstReturn()
    game.press('ArrowLeft')
    const {bottom,duration,total}=game
    game.advance(delay)
    tap(game)
    assert.equal(game.duration,duration)
    assert.equal(game.bottom,bottom)
    game.advance(.700-delay)
    game.release('ArrowLeft')
    assert.equal(game.armed,1)
    until(game,s=>s.phase==='air')
    assert.equal(Math.round((game.total-total)/tick),64)
    assert.equal(game.peak,rebound(rebound(0,true),true))
    assert.ok(game.spin>0)
  }
})

test('adding height on the way up preserves the current bed path and posture',()=>{
  const extra=firstReturn(),passive=firstReturn()
  for(const game of [extra,passive])game.advance(.510)
  tap(extra)
  until(passive,s=>{
    if(s.phase!=='bed')return true
    assert.equal(extra.depth,passive.depth)
    assert.deepEqual(extra.pose,passive.pose)
    extra.step()
    return false
  })
  assert.equal(extra.phase,'air')
  assert.ok(extra.v>passive.v)
})

test('a strong tap while sinking into a shallow bed cannot overshoot its bottom',()=>{
  const game=new Flight({jump:1.4},()=>1)
  tap(game)
  until(game,s=>s.phase==='bed'&&!s.peak&&s.t>.16)
  tap(game)
  until(game,s=>{
    assert.ok(s.depth<=s.bottom+1e-9)
    return s.phase==='air'
  })
  assert.equal(game.peak,rebound(game.incoming,true,1.4))
})

test('a last-tick tap on a stopping bounce preserves the flip and uses a full arm swing',()=>{
  const game=firstReturn()
  until(game,s=>s.phase==='bed'&&!s.peak)
  game.press('ArrowLeft')
  until(game,s=>s.phase==='bed'&&!s.peak&&s.t+tick>=s.duration)
  const previous=game.pose.shoulder
  game.release('ArrowLeft')
  tap(game)
  game.step()
  assert.equal(game.phase,'bed')
  assert.ok(Math.abs(game.pose.shoulder-previous)<1)
  assert.equal(game.depth,.07)
  assert.equal(game.armed,1)
  assert.equal(until(game,s=>s.phase==='air'),62)
  assert.equal(game.peak,rebound(0,true))
  assert.equal(game.pose.shoulder,poses.takeoff.shoulder)
  assert.ok(game.spin>0)
})

test('bed height stays continuous at rest and through maximum compression',()=>{
  const rig=createAthlete(),bed=createBed(TRAMPOLINE)
  const leg=pose=>{
    rig.applyPose(pose,true)
    const b=measure(rig)
    return b.center.y-b.minY
  }
  const lengths={rest:leg(standing),land:leg(poses.straight),release:leg(poses.takeoff)}
  const game=new Flight({},()=>1)
  function center(){
    const height=leg(game.pose)
    bed.deform(bedDeflection(game,height,lengths),0,0)
    return bed.heightAt(0,.10)+height
  }
  const rest=center()
  game.press('Space')
  assert.equal(center(),rest)
  until(game,s=>s.count===1&&s.phase==='bed'&&s.t<=s.duration*.51&&s.t+tick>s.duration*.51)
  const low=center()
  game.step()
  assert.ok(Math.abs(center()-low)<.003,'the center should move under 3 mm across the bottom tick')
})
