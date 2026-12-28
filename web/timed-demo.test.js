import test from 'node:test'
import assert from 'node:assert/strict'
import {TimedFlight} from './timed-flight.js'
import {timedTwists} from './timed-demo.js'

function replay(speed,fps){
  const game=new TimedFlight({speed,legacyPuck:true})
  const landings=[],entries=[]
  timedTwists.warmUp(game)
  assert.equal(game.count,3)
  function input(g){
    if(g.phase==='bed'&&g.t===0)landings.push(g.lastLanding)
    if(g.activeShape==='twist'){
      const entry=entries.at(-1)
      if(entry.jump===g.count&&entry.after===undefined)entry.after=g.rotation
    }else if(g.preparing){
      if(entries.at(-1)?.jump!==g.count)entries.push({jump:g.count,shape:g.activeShape,before:g.rotation})
    }
    timedTwists.input(g)
  }
  const length=(timedTwists.seconds-game.total)/speed
  for(let frame=0;frame<Math.ceil(length*fps);frame++){
    game.advance(Math.min(1/fps,length-frame/fps),input)
  }
  assert.equal(game.phase,'bed')
  assert.equal(game.keys.size,0)
  return {landings,entries}
}

test('Twist timing demo lands two full twists with opposite flip speed changes',()=>{
  const {landings,entries}=replay(timedTwists.speed,60)
  assert.deepEqual(landings.map(j=>j.twist),[0,1,0,1])
  for(const jump of landings){
    assert.ok(jump.ok)
    assert.equal(jump.to,'feet')
    if(jump.twist)assert.ok(Math.abs(jump.flip-1)*360<1)
  }
  assert.deepEqual(landings.filter(j=>j.twist).map(j=>j.twistShape),['straight','straight'])
  assert.deepEqual(entries.map(e=>e.shape),['straight','puck'])
  assert.ok(entries[0].after>entries[0].before)
  assert.ok(Math.abs(entries[1].after/entries[1].before-.8)<.001)
  assert.deepEqual(replay(timedTwists.speed*.5,24),{landings,entries})
})
