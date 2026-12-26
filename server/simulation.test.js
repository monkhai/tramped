import test from 'node:test'
import assert from 'node:assert/strict'
import {PlayableSpring} from '../web/visuals/spring-frame.js'
import {Attempt,tickMs,trampolineSettings} from '../web/ranked/rules.js'
import {example} from '../web/dmt/replay.js'
import {LiveRun,simulation,inspectRecording} from './simulation.js'

function routine(stop = 10) {
  const run = new LiveRun('trampoline')
  const client = new Attempt('trampoline',new PlayableSpring(trampolineSettings))
  const input = (tick,key,down) => {
    client.input(key,down)
    run.receive([tick,key,down],tick*tickMs)
  }
  input(0,'Space',1)
  let last = 0
  for (let i=1;i<10000&&!client.result;i++) {
    client.advance(i)
    const game = client.game
    if (game.phase==='air' && game.count>last && game.count<=stop && game.t>.3) {
      last = game.count
      input(i,'ArrowUp',1)
      input(i,'ArrowUp',0)
    } else if (i%30===0 || client.result) run.receive([i],i*tickMs)
  }
  assert.deepEqual(client.landings,run.attempt.landings)
  assert.deepEqual(client.result,run.attempt.result)
  return run
}

test('ten linked skills match the rendered physics tick for tick and only earn DD once per skill',()=>{
  const run = routine()
  assert.deepEqual(run.attempt.result,{state:'verified',points:2951,count:10,
    parts:{center:1000,flight:1941,difficulty:10}})
  assert.deepEqual(inspectRecording('trampoline',run.recording()).result,run.attempt.result)
  assert.throws(()=>run.receive([run.attempt.tick+1],33000))
})

test('warm-up alone and a break after skill nine cannot post',()=>{
  const warmup = routine(0)
  assert.equal(warmup.attempt.result.count,0)
  assert.equal(warmup.attempt.result.state,'incomplete')
  const missed = routine(9)
  assert.equal(missed.attempt.result.count,9)
  assert.equal(missed.attempt.result.state,'incomplete')
  assert.match(missed.attempt.result.reason,/straight bounce/)
})

test('Double Mini requires two skills and a stable landing, never the run-up alone',()=>{
  const pass = simulation('dmt')
  while (!pass.result) {
    example(pass.game)
    pass.advance(pass.tick+1)
  }
  assert.deepEqual(pass.result,{state:'verified',points:1740,count:2,parts:{landing:1000,difficulty:740}})
  assert.deepEqual(pass.landings.map(l => l.leg),['Mount','Dismount'])
  const straight = simulation('dmt')
  straight.input('Space',1)
  straight.advance(556)
  straight.input('Space',0)
  straight.advance(859)
  straight.input('Space',1)
  straight.advance(1800)
  assert.equal(straight.result.state,'incomplete')
  assert.match(straight.result.reason,/mount and dismount/)
})

test('puck is reserved for Double Mini when twisting from a tuck',()=>{
  const attempt = simulation('trampoline')
  const g = attempt.game
  attempt.input('Space',1)
  while (!g.canStartTwist) attempt.advance(attempt.tick+1)
  attempt.input('KeyS',1)
  attempt.advance(attempt.tick+40)
  attempt.input('ArrowUp',1)
  assert.equal(g.turns[0].shape,'straight')
  const pass = simulation('dmt')
  while (!pass.result) { example(pass.game); pass.advance(pass.tick+1) }
  assert.equal(pass.game.steps[0].twistShape,'puck')
})

test('live verifier refuses scores, arbitrary state, resets, invalid edges, skipped time and time travel',()=>{
  const fresh = () => new LiveRun('trampoline')
  for (const frame of [{score:9999},[],[1,'Space',1],[0,'KeyS',1],[0,'Space',true],[0,'Space',1,5]])
    assert.throws(()=>fresh().receive(frame,0))
  for (const [frame,time] of [
    [[1,'Space',1],10],[[1,'KeyR',1],10],[[1,'KeyA',1],10],[[1,'ArrowUp',0],10],[[1,'KeyS',1,1],10],
    [[1,'Space',0,'reset'],10],[[1.5],10],[[1000],0],[[2],1200],[[200],1366],[[Infinity],0],[[1,{},1],5]
  ]) {
    const run = fresh()
    run.receive([0,'Space',1],0)
    assert.throws(()=>run.receive(frame,time))
  }
  const replay = fresh()
  replay.receive([0,'Space',1],0)
  replay.receive([40],270)
  assert.throws(()=>replay.receive([39,'Space',0],270))
  const flood = fresh()
  flood.receive([0,'Space',1],0)
  assert.throws(()=>{for(let i=1;i<=78;i++) flood.receive([i],i*tickMs)})
})
