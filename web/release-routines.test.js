import assert from 'node:assert/strict'
import test from 'node:test'
import {poses, bodyMeter} from './flight.js'
import {ReleaseFlight} from './release-flight.js'
import {releaseShapes, releaseShapeSeconds, releaseTwists, releaseTwistSeconds} from './release-routines.js'

const meter=bodyMeter()
function replay(input,seconds,rate=1,fps=60){
  const game=new ReleaseFlight({speed:rate,legacyPuck:true},meter)
  const jumps=[]
  function run(s){
    assert.notEqual(s.phase,'miss',s.notice)
    if(s.phase==='bed'&&s.count&&s.t===0){
      assert.equal(s.lastLanding.ok,true)
      assert.equal(s.pose.hip,0)
      assert.equal(s.pose.knee,0)
      jumps.push(s.lastLanding)
    }
    if(s.twisting&&s.twist>0&&!s.twistPoseChange){
      if(s.twistShape==='puck')assert.deepEqual(s.pose,poses.puck)
      else{
        assert.equal(s.twistShape,'straight')
        assert.equal(s.pose.hip,0)
        assert.equal(s.pose.knee,0)
      }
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

test('Release twists demo shows both twist shapes and two twisting back flips',()=>{
  const jumps=replay(releaseTwists,releaseTwistSeconds)
  assert.deepEqual(jumps.map(j=>j.twist),[0,.5,0,1,.5,.5,0,.5,.5,.5,.5])
  assert.deepEqual(jumps.slice(4,6).map(j=>[j.shape,j.twistShape]),[['puck','puck'],['pike','straight']])
  for(const jump of jumps.slice(7,9)){
    assert.equal(jump.direction,'back')
    assert.equal(jump.twistShape,'puck')
  }
  assert.deepEqual(replay(releaseTwists,releaseTwistSeconds,.5,24),jumps)
  assert.deepEqual(replay(releaseTwists,releaseTwistSeconds,1,144),jumps)
})
