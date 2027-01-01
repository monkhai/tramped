import assert from 'node:assert/strict'
import test from 'node:test'
import {Flight} from './flight.js'
import {ReleaseFlight} from './release-flight.js'
import {SpringFlight,maxStats} from './spring-flight.js'
import {advanceSession,inputClock} from './input-clock.js'
import {Score} from './score.js'

function replay(fps,releaseAt,stallAfter=Infinity){
  const f=new Flight({},()=>1)
  const run={game:f,board:new Score({storage:null}),started:true,elapsed:0}
  const clock=inputClock(elapsed=>advanceSession(run,elapsed))
  clock.at(0)
  f.press('Space')
  const events=[[12201,()=>f.press('ArrowLeft')],[releaseAt,()=>f.release('ArrowLeft')]]
  for(let i=1;i<=fps*14;i++){
    const frame=i*1000/fps
    if(frame>stallAfter&&frame<releaseAt)continue
    while(events.length&&events[0][0]<=frame){
      const [time,apply]=events.shift()
      clock.at(time)
      apply()
    }
    clock.at(frame)
  }
  return {spin:f.spin,angle:f.angle,count:f.count,total:f.total}
}
test('the release near contact has the same outcome at every display rate',()=>{
  for(const release of [12720,12760]){
    const expected=replay(120,release)
    assert.equal(expected.spin>0,release===12760)
    for(const fps of [24,30,60,90,144])assert.deepEqual(replay(fps,release),expected)
  }
})
test('a 260 ms render gap before a release still advances through touchdown',()=>{
  const normal=replay(60,12760)
  assert.ok(normal.spin>0)
  assert.deepEqual(replay(60,12760,12500),normal)
  assert.deepEqual(replay(60,12720,12460),replay(60,12720))
})
test('catch-up stops exactly at the timed session boundary',()=>{
  for(const minutes of [1,3,5]){
    const game=new Flight({speed:1},()=>1),board=new Score({minutes,storage:null})
    const elapsed=60*minutes-.25
    const run={game,board,started:true,elapsed}
    board.advance(elapsed)
    game.press('Space')
    advanceSession(run,.4)
    assert.equal(board.ended,true)
    assert.equal(run.elapsed,60*minutes)
    assert.ok(Math.abs(game.total-.25)<1e-9)
  }
})
test('a clock jump after sleep bounds physics and counts the remaining wall time',()=>{
  const game=new Flight({speed:1},()=>1),board=new Score({minutes:3,storage:null})
  const run={game,board,started:true,elapsed:0}
  game.press('Space')
  advanceSession(run,3600)
  assert.ok(Math.abs(game.total-1)<1e-9)
  assert.equal(board.ended,true)
  assert.equal(run.elapsed,180)
})
test('an older animation frame cannot replay time, and resuming excludes the pause',()=>{
  const steps=[],clock=inputClock(t=>steps.push(t))
  for(const t of [100,115,110,120])clock.at(t)
  clock.reset()
  clock.at(5000)
  clock.at(5010)
  assert.deepEqual(steps,[0,.015,.005,0,.01])
})

function delivered(releaseMs,deliveryMs) {
  const game=new Flight({},()=>1)
  const run={game,board:new Score({minutes:1,storage:null}),started:true,elapsed:0}
  const clock=inputClock(dt=>advanceSession(run,dt),()=>game)
  clock.at(0)
  game.press('Space')
  for(let now=100;now<=12200;now+=100)clock.at(now)
  clock.at(12201,true)
  game.press('ArrowLeft')
  for(let now=12220;now<=deliveryMs;now+=20)clock.at(now)
  clock.release(game,'ArrowLeft',releaseMs)
  for(let now=deliveryMs+20;now<=13800;now+=20)clock.at(now)
  return [game.phase,game.spin,game.angle,game.total,run.board.jump,
    run.board.score,Math.round(run.board.remaining*1000)]
}
test('late delivery of a timestamped arrow release preserves the actual contact decision',()=>{
  for(const ms of [12720,12760,13360,13400]){
    const reference=delivered(ms,ms)
    assert.deepEqual(delivered(ms,ms+60),reference)
    // The 13,400 ms case is already airborne and used the held charge.
    assert.equal(reference[1]>0,ms!==12720)
    assert.equal(reference.at(-1),46200)
  }
})
test('a new shape command cannot be discarded by a stale keyup',()=>{
  const game=new Flight({},()=>1)
  const clock=inputClock(dt=>game.advance(dt),()=>game)
  clock.at(0)
  game.press('Space')
  game.press('ArrowLeft')
  clock.at(200)
  clock.at(220,true)
  game.press('KeyS')
  clock.at(235)
  clock.release(game,'ArrowLeft',215)
  assert.ok(game.keys.has('KeyS'))
  assert.ok(game.armed>0)
})

function takeoffBatch(events,late=false,reverse=false){
  const game=new ReleaseFlight({},()=>1)
  const run={game,board:new Score({minutes:1,storage:null}),started:true,elapsed:0}
  const clock=inputClock(dt=>advanceSession(run,dt),()=>game)
  const wall=ms=>ms/game.settings.speed
  clock.at(0)
  game.press('Space')
  for(let ms=500;ms<7000;ms+=500)clock.at(wall(ms))
  clock.at(wall(7000),true)
  game.press('ArrowLeft')
  clock.at(wall(7450),true)
  game.press('KeyF')
  // Sixth takeoff at 7860 ms. Both keyups can reach JS after the frame
  // at +120 ms, even though the player released the arrow at +95 ms.
  clock.at(wall(7860))
  clock.at(wall(7925))
  if(late)clock.at(wall(7980))
  for(const [key,ms] of reverse?[...events].reverse():events)clock.release(game,key,wall(ms))
  clock.at(wall(7980))
  const start={spin:game.spin,angle:game.angle,kicks:game.kicks,keys:[...game.keys]}
  clock.at(wall(8440))
  clock.release(game,'KeyF',wall(8885))
  clock.at(wall(9150))
  return {start,landing:game.lastLanding,keys:[...game.keys],total:game.total,
    jump:run.board.jump,score:run.board.score,remaining:Math.round(run.board.remaining*1000)}
}
test('a late Space keyup cannot push the arrow release past the first shape change',()=>{
  const events=[['Space',7945],['ArrowLeft',7955]]
  const expected=takeoffBatch(events)
  assert.deepEqual(expected.start.keys,['KeyF'])
  assert.ok(expected.start.spin>0)
  assert.equal(expected.landing.ok,true)
  assert.equal(expected.score,6)
  assert.deepEqual(takeoffBatch(events,true),expected)
  assert.deepEqual(takeoffBatch(events,true,true),expected)
})
test('a late release batch preserves shape releases and keys still held',()=>{
  for(const events of [
    [['ArrowLeft',7955]],
    [['KeyF',7945],['ArrowLeft',7955]],
    [['ArrowLeft',7955],['KeyF',7965]],
    [['Space',7945],['KeyF',7955],['ArrowLeft',7955]]
  ])assert.deepEqual(takeoffBatch(events,true),takeoffBatch(events))
})
test('a release 65 ms late can fall inside a frame beginning outside the history window',()=>{
  function play(late){
    const game=new ReleaseFlight({speed:1},()=>1)
    for(const k of ['Space','KeyF','ArrowLeft'])game.press(k)
    for(let i=0;i<200&&game.phase==='bed';i++)game.step()
    const clock=inputClock(dt=>game.advance(dt),()=>game)
    clock.at(0)
    clock.at(20)
    if(!late)clock.release(game,'ArrowLeft',70)
    clock.at(80)
    clock.at(135)
    if(late)clock.release(game,'ArrowLeft',70)
    return [game.angle,game.spin,game.t,game.kicks]
  }
  assert.deepEqual(play(true),play(false))
})
test('a delayed shape release cannot turn an already scored miss into a landing',()=>{
  const game=new ReleaseFlight({},()=>1)
  const run={game,board:new Score({minutes:1,storage:null}),started:true,elapsed:0}
  const clock=inputClock(dt=>advanceSession(run,dt),()=>game)
  const wall=ms=>ms/game.settings.speed
  clock.at(0)
  for(const key of ['Space','ArrowLeft','KeyF'])game.press(key)
  for(const ms of [600,1255,1320])clock.at(wall(ms))
  const {lastLanding,fall}=game
  const {last,remaining}=run.board
  assert.equal(lastLanding.ok,false)
  // Opening at 1265 ms would have saved the 1305 ms touchdown.
  clock.release(game,'KeyF',wall(1265))
  assert.equal(game.phase,'miss')
  assert.equal(game.lastLanding,lastLanding)
  assert.equal(game.fall,fall)
  assert.deepEqual([...game.keys],['Space','ArrowLeft'])
  assert.equal(run.board.last,last)
  assert.equal(run.board.remaining,remaining)
})

function fiveTaps(Controller,taps,lateCount){
  const game=new Controller({...maxStats,speed:1,unload:true,recover:true,progressive:true},()=>1)
  game.press('Space')
  for(let i=0;i<400&&!game.count;i++)game.step()
  assert.equal(game.count,1)
  const run={game,board:new Score({storage:null}),started:true,elapsed:0}
  const clock=inputClock(dt=>advanceSession(run,dt),()=>game)
  clock.at(game.t*1000)
  const firstDelayed=taps.length-lateCount
  for(const [i,time] of taps.entries()){
    if(i===firstDelayed){
      clock.at(time-10)
      clock.at(time+55)
    }
    clock.twist(game,time)
    clock.release(game,'ArrowUp',time+5)
  }
  const planned=game.twistGoal
  clock.at(Controller===SpringFlight?1770:1170)
  return {planned,twist:game.lastLanding?.twist,ok:game.lastLanding?.ok,score:run.board.score}
}

test('delayed airborne keydowns each keep their original timing and rotation',()=>{
  const expected={planned:2.5,twist:2.5,ok:true,score:5}
  for(const [Controller,taps,lateCount] of [
    [ReleaseFlight,[100,195,300,410,795],1],
    [ReleaseFlight,[100,195,300,645,665],2],
    [SpringFlight,[300,340,380,420,1060],1]
  ]){
    assert.deepEqual(fiveTaps(Controller,taps,0),expected)
    assert.deepEqual(fiveTaps(Controller,taps,lateCount),expected)
  }
})

test('the 175 ms arm cutoff holds between ticks and after a late keydown',()=>{
  function reach(start,gap,late){
    const game=new SpringFlight({...maxStats,unload:true},()=>1)
    game.press('Space')
    for(let i=0;i<400&&!game.count;i++)game.step()
    const clock=inputClock(dt=>game.advance(dt),()=>game)
    clock.at(0)
    clock.twist(game,start)
    clock.release(game,'ArrowUp',start+10)
    const second=start+gap
    clock.at(second-12)
    if(late)clock.at(second+30)
    clock.twist(game,second)
    clock.at(second+30)
    assert.equal(game.twistGoal,1)
    return game.turns[0].armReach.to
  }
  for(const [gap,expected] of [[174.9,1],[175,0],[175.1,0]]){
    for(const start of [200,202,206]){
      for(const late of [false,true])assert.equal(reach(start,gap,late),expected)
    }
  }
})

test('a delayed Up from the bed cannot become a tap on the new flight',()=>{
  const game=new ReleaseFlight({speed:1},()=>1)
  const clock=inputClock(dt=>game.advance(dt),()=>game)
  let now=0
  clock.at(now)
  game.press('Space')
  while(!game.count&&now<1000)clock.at(now+=5)
  assert.equal(game.count,1)
  clock.twist(game,now-10)
  clock.release(game,'ArrowUp',now-5)
  assert.equal(game.twistGoal,0)
  clock.twist(game,now+5)
  assert.equal(game.twistGoal,.5)
})

test('a bed tap delivered after takeoff keeps its queued time and an earlier drop tap is ignored',()=>{
  const game=new SpringFlight({...maxStats,speed:1},()=>1)
  const clock=inputClock(dt=>game.advance(dt),()=>game)
  let now=0
  game.press('Space')
  clock.at(now)
  while(game.phase!=='bed'&&now<1000)clock.at(now+=5)
  assert.equal(game.phase,'bed')
  clock.twist(game,now-10)
  clock.release(game,'ArrowUp',now-5)
  assert.equal(game.twistQueued,0)
  while(!game.count&&now<1500)clock.at(now+=5)
  assert.equal(game.count,1)
  clock.twist(game,now-10)
  clock.release(game,'ArrowUp',now-5)
  assert.equal(game.twistGoal,.5)
  assert.ok(game.turns[0].tap<0)
  assert.ok(!game.keys.has('ArrowUp'))
})
