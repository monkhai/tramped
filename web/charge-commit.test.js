import assert from 'node:assert/strict'
import test from 'node:test'
import {Flight,tick} from './flight.js'

const left='ArrowLeft',right='ArrowRight'
function step(game,count){
  for(let i=0;i<count;i++)game.step()
}
function until(game,phase){
  for(let i=0;i<4/tick&&game.phase!==phase;i++)game.step()
  assert.equal(game.phase,phase)
}
function start(key=left,ticks=38){
  const game=new Flight({},()=>1)
  game.press(key)
  step(game,ticks)
  game.press('Space')
  assert.equal(game.phase,'bed')
  return game
}

test('first charged release locks direction and power until launch',()=>{
  const reference=start(left,14)
  reference.release(left)
  until(reference,'air')
  assert.ok(reference.spin>0)
  for(const key of [left,right])for(const next of [left,right])for(const ticks of [0,4,38]){
    const game=start(key,14)
    const charge=game.charge
    assert.ok(Math.abs(charge-14*tick/.316)<1e-9)
    game.release(key)
    const committed=charge*(key===left?1:-1)
    assert.equal(game.armed,committed)
    game.press(next)
    step(game,ticks)
    game.release(next)
    assert.equal(game.armed,committed)
    assert.equal(game.charge,0)
    until(game,'air')
    assert.equal(game.armed,0)
    assert.equal(game.spin,Math.sign(committed)*reference.spin)
  }
})

test('releasing the opposite arrow 1 ms across liftoff cannot reverse a set flip',()=>{
  for(const releaseAt of [13.390,13.391]){
    const game=new Flight({},()=>1)
    game.press('Space')
    game.advance(12.201)
    game.press(left)
    game.advance(.559)
    game.release(left)
    assert.equal(game.armed,1)
    game.advance(.140)
    game.press(right)
    game.advance(releaseAt-12.900)
    assert.equal(game.phase,releaseAt===13.390?'bed':'air')
    game.release(right)
    game.advance(13.410-releaseAt)
    assert.ok(game.spin>0)
  }
})

test('a zero-duration tap leaves the bed available for a charged flip',()=>{
  const game=start(left,0)
  game.release(left)
  assert.equal(game.armed,0)
  game.press(right)
  step(game,38)
  game.release(right)
  assert.equal(game.armed,-1)
})

test('tapping the opposite arrow cannot steal a running charge',()=>{
  const game=start(left,20)
  game.press(right)
  step(game,18)
  game.release(right)
  assert.equal(game.hand,1)
  assert.equal(game.charge,1)
  assert.equal(game.armed,0)
  game.release(left)
  assert.equal(game.armed,1)
})

test('a held second arrow takes over at zero and can charge for the next contact',()=>{
  const game=start(right,1)
  game.press(left)
  step(game,1)
  game.release(right)
  const locked=game.armed
  assert.ok(locked<0)
  assert.equal(game.hand,1)
  assert.equal(game.charge,0)
  until(game,'air')
  assert.ok(game.spin<0)
  until(game,'bed')
  assert.equal(game.armed,0)
  game.release(left)
  assert.equal(game.armed,1)
})

test('clearing held keys preserves an existing lock but cancels pending charges',()=>{
  const game=start()
  game.release(left)
  game.press(right)
  step(game,8)
  game.clearKeys()
  assert.equal(game.hand,0)
  assert.equal(game.charge,0)
  assert.equal(game.armed,1)
  until(game,'air')
  assert.ok(game.spin>0)
})
