import assert from 'node:assert/strict'
import test from 'node:test'
import {poses, bodyMeter} from './flight.js'
import {ReleaseFlight} from './release-flight.js'
import {releaseShapes, releaseShapeSeconds} from './release-routines.js'

const meter=bodyMeter()
function replay(input,seconds,rate=1,fps=60){
  const game=new ReleaseFlight({speed:rate},meter)
  const jumps=[]
  function run(s){
    assert.notEqual(s.phase,'miss',s.notice)
    if(s.phase==='bed'&&s.count&&s.t===0){
      assert.equal(s.lastLanding.ok,true)
      assert.equal(s.pose.hip,0)
      assert.equal(s.pose.knee,0)
      jumps.push(s.lastLanding)
    }
    if(s.twisting&&s.twist>0){
      assert.equal(s.twistShape,'straight')
      assert.equal(s.pose.hip,0)
      assert.equal(s.pose.knee,0)
    }
    input(s)
  }
  const length=seconds/rate
  for(let frame=0;frame<Math.ceil(length*fps);frame++){
    game.advance(Math.min(1/fps,length-frame/fps),run)
  }
  assert.equal(game.phase,'bed')
  assert.equal(game.keys.size,0)
  for(const jump of jumps){
    if(jump.direction)assert.ok(Math.abs(jump.flip-1)*360<1,'Single flip finishes within one degree')
  }
  return jumps
}

test('Release shapes demo lands the tuck and pike in opposite directions',()=>{
  const jumps=replay(releaseShapes,releaseShapeSeconds)
  assert.equal(jumps.length,8)
  assert.deepEqual(jumps.slice(5,7).map(j=>[j.direction,j.shape]),[['front','tuck'],['back','pike']])
  assert.deepEqual(replay(releaseShapes,releaseShapeSeconds,.5,24),jumps)
})
