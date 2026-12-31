import test from 'node:test'
import assert from 'node:assert/strict'
import {createPracticeFlight} from '../web/practice-mode.js'
import {Attempt} from '../web/ranked/rules.js'
import {Repetitions} from '../web/ranked/repetition.js'
import {example} from '../web/dmt/replay.js'
import {LivePass} from '../web/dmt/presentation.js'
import {controlClock} from '../web/ranked/clock.js'
import {LiveRun,simulation,inspectRecording} from './simulation.js'
import {skillList} from './standings.js'

function routine(stop = 10) {
  const run = new LiveRun('trampoline')
  const client = new Attempt('trampoline',createPracticeFlight())
  assert.deepEqual(client.game.settings,run.attempt.game.settings)
  const input = (tick,key,down) => {
    client.input(key,down)
    run.receive([tick,key,down],tick*client.tickMs)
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
    } else if (i%30===0 || client.result) run.receive([i],i*client.tickMs)
  }
  assert.deepEqual(client.landings,run.attempt.landings)
  assert.deepEqual(client.result,run.attempt.result)
  return run
}

test('ten linked skills match the rendered physics tick for tick and only earn DD once per skill',()=>{
  const run = routine()
  assert.deepEqual(run.attempt.result,{state:'verified',points:2951,count:10,repeats:9,
    parts:{center:1000,flight:1941,difficulty:10}})
  assert.deepEqual(inspectRecording('trampoline',run.recording()).result,run.attempt.result)
  const {landings} = run.recording()
  assert.ok(landings.every(({raw,...entry})=>raw.twist===.5 && !('label' in entry) && !('skill' in raw)))
  assert.deepEqual(skillList('trampoline',landings),
    Array.from({length:10},(_,i)=>({label:'Half twist',difficulty:i ? 0 : 10,repeat:i>0})))
  assert.throws(()=>run.receive([run.attempt.tick+1],33000))
})

test('live ranked rejects quarter twist and exit inputs while old streams retain quarter twists',()=>{
  for(const event of ['trampoline','dmt']){
    for(const edge of [[1,'ArrowUp',1,1],[1,'Shift',1]]){
      const run=new LiveRun(event)
      run.receive([0,'Space',1],0)
      assert.throws(()=>run.receive(edge,run.attempt.tickMs),/Invalid control stream/)
    }
  }
  const run=new LiveRun('trampoline')
  const {attempt}=run
  run.receive([0,'Space',1],0)
  for(let tick=20;!attempt.game.count;tick+=20)run.receive([tick],tick*attempt.tickMs)
  const tap=attempt.tick,land=tap+350
  const old={inputs:[[0,'Space',1],[tap,'ArrowUp',1,1],[tap,'ArrowUp',0]],ticks:land}
  assert.equal(inspectRecording('trampoline',old).landings[0].raw.twist,.25)
})

// Each observation represents one 5 ms physics tick, just as in a live run.
function judgeSequence() {
  const judging = new Repetitions()
  return ({flip=1,twist=0,direction='front',shape='straight',from,to,
    samples=[],holds=[[flip<1 ? .25 : .45,shape]]}={}) => {
    judging.resetFlight()
    for (const [rotation,pose,turns=0,ticks=10] of holds) {
      for (let tick=0;tick<ticks;tick++) judging.observe({
        phase:'air',startAngle:0,angle:rotation*2*Math.PI,twist:turns,twisting:false,
        pose:typeof pose==='object' ? pose : {hip:pose==='straight'?0:115,knee:pose==='tuck'?125:0}
      })
    }
    return judging.judge({flip,twist,direction,shape,from,to},samples)
  }
}

test('jump shapes, takeoff and landing surfaces count, incidental shapes on a twist do not',()=>{
  const judge = judgeSequence()
  for (const shape of ['tuck','pike','straddle']) assert.equal(judge({flip:0,shape}).repeat,false)
  assert.equal(judge({flip:0,shape:'tuck'}).repeat,true)
  assert.equal(judge({flip:0,to:'seat'}).repeat,false)
  assert.equal(judge({flip:0,to:'seat',shape:'pike'}).repeat,true)
  assert.equal(judge({flip:0,from:'seat',twist:.5}).repeat,false)
  assert.equal(judge({flip:0,twist:.5}).repeat,false)
  assert.equal(judge({flip:0,twist:.5,shape:'tuck'}).repeat,true)
})

test('position distinguishes low twists from 270° and full twists only beyond 450°',()=>{
  const judge = judgeSequence()
  for (const [flip,twist,to,repeated] of [
    [.25,.5,'back',true],[.75,.5,'back',false],[1,.5,'feet',false],
    [1,1,'feet',true],[1.25,1,'front',true],[1.5,1,'front',false]
  ]) {
    const element = {flip,twist,to}
    assert.equal(judge({...element,shape:'tuck'}).repeat,false)
    assert.equal(judge({...element,shape:'pike'}).repeat,repeated)
    assert.equal(judge({...element,shape:'tuck'}).repeat,true)
  }
  assert.equal(judge({twist:1,direction:'back'}).repeat,false)
  assert.equal(judgeSequence()({twist:1}).repeat,false)
})

test('judge the least difficult sustained shape in the window using the 135° joint boundaries',()=>{
  const judge = judgeSequence()
  assert.equal(judge({holds:[[.2,'tuck',0,7],[.8,'pike']]}).shape,'straight')
  assert.equal(judge({holds:[[.2,'tuck',0,5],[.3,'straight'],[.4,'tuck',0,5]]}).shape,'straight')
  assert.equal(judge({holds:[[.4,{hip:44,knee:90}]]}).shape,'straight')
  assert.equal(judge({holds:[[.4,{hip:45,knee:44}]]}).shape,'pike')
  assert.equal(judge({holds:[[.4,'pike',0,30],[.6,{hip:45,knee:45},0,8]]}).shape,'tuck')
  assert.equal(judge({flip:2,holds:[[.3,'tuck'],[.7,'pike']]}).shape,'pike')
  assert.equal(judge({flip:2,direction:'back',holds:[[.3,'tuck'],[.7,'pike']]}).shape,'tuck')
  assert.equal(judge({flip:2,holds:[[.5,'pike',0,30],[1.3,'tuck']]}).shape,'tuck')
  assert.equal(judge({flip:2,shape:'tuck'}).repeat,true)
})

test('a distinct early, late or clearly separated phase distinguishes multiple somersaults',()=>{
  const judge = judgeSequence()
  for (const flip of [1.75,2]) {
    const salto = {flip,twist:1,to:flip===2?'feet':'back'}
    assert.equal(judge({...salto,samples:[1]}).repeat,false)
    assert.equal(judge({...salto,samples:[0]}).repeat,false)
    assert.equal(judge({...salto,samples:[.41]}).repeat,true)
    assert.equal(judge({...salto,samples:[.5]}).repeat,true)
    const split = {...salto,samples:[.5],holds:[[1,'straight',.5]]}
    assert.equal(judge(split).repeat,false)
    assert.equal(judge(split).repeat,true)
  }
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
  assert.equal(pass.game.settings.auto,true)
  assert.equal(pass.game.timeScale,.85)
  assert.equal(pass.tickMs,5/.85)
  while (!pass.result) {
    example(pass.game)
    pass.advance(pass.tick+1)
  }
  assert.deepEqual(pass.result,{state:'verified',points:2370,count:2,parts:{landing:1000,difficulty:1370}})
  assert.deepEqual(pass.landings.map(l => l.leg),['Mount','Dismount'])
  const straight = simulation('dmt')
  straight.input('Space',1)
  straight.advance(556)
  straight.input('Space',0)
  straight.advance(1800)
  assert.equal(straight.result.state,'incomplete')
  assert.match(straight.result.reason,/mount and dismount/)
})

test('ranked passes use the same inputs, elapsed time, bed taps and verdict as Free Play',()=>{
  for(const routine of ['quad','split','full','rudy']){
    const server=new LiveRun('dmt')
    const {inertia,clips}=server.attempt.game
    const practice=new LivePass({routine},inertia,clips)
    for(let i=0;i<1800&&!practice.ended;i++){example(practice);practice.step()}
    assert.equal(practice.outcome.zone,'A')
    const game=new LivePass({},inertia,clips)
    const attempt=new Attempt('dmt',game)
    let now=0
    const clock=controlClock({attempt},{
      send:frame=>server.receive(frame,now),progress(){},checking(){},abort:assert.fail
    })
    let next=0
    for(let tick=0;tick<1800&&!attempt.result;tick++){
      now=tick*5/.85+.01
      clock.at(now)
      while(practice.inputs[next]?.at===tick){
        const {key,down}=practice.inputs[next++]
        if(!down)clock.release(game,key,now)
        else if(key==='ArrowUp')clock.twist(game,now)
        else clock.press(game,key,now)
      }
      if(tick===20)clock.press(game,'KeyS',now) // ignored during the run
    }
    assert.deepEqual(game.inputs,practice.inputs)
    assert.deepEqual(game.steps,practice.steps)
    assert.deepEqual(game.outcome,practice.outcome)
    assert.equal(attempt.result.state,'verified')
    assert.deepEqual(server.attempt.result,attempt.result)
    assert.deepEqual(server.attempt.landings,attempt.landings)
    assert.deepEqual(inspectRecording('dmt',server.recording()).result,attempt.result)
  }
})

test('twisting from tuck uses straight in both ranked events',()=>{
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
  assert.equal(pass.game.steps[0].twistShape,'straight')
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
  assert.throws(()=>{for(let i=1;i<=78;i++) flood.receive([i],i*flood.attempt.tickMs)})
})
