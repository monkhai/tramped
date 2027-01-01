import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {bodyMeter,poses} from './flight.js'
import {inputClock} from './input-clock.js'
import {RecordedFlight,replayRun,runLog} from './run-log.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const read=text=>text.trim().split('\n').map(line=>JSON.parse(line))
function compare(game,text){
  const copy=replayRun(text,meter,clips)
  for(const k of ['phase','stage','keys','turns','total','buffer','charge','yaw','angle','spin',
    'count','armFold','safetyPlatforms','x','airY','support','lastLanding','pendingLanding','surface'])
    assert.deepEqual(copy[k],game[k],k)
  return copy
}

test('a paused download includes held controls and replays a resumed run with cancelled holds',()=>{
  const g=new RecordedFlight(meter,clips)
  assert.equal(g.snapshot(),null)
  g.setSafetyPlatforms(true)
  g.press('Space')
  g.press('Space')
  g.press('ArrowLeft')
  g.advance(.20)
  const paused=g.snapshot({arena:'sofia-2022',athlete:'female',view:1})
  const text=runLog(paused)
  const rows=read(text)
  assert.equal(rows[0].format,'tramped.trampoline')
  assert.equal(rows[0].arena,'sofia-2022')
  assert.equal(rows[0].athlete,'female')
  assert.equal(rows[0].view,1)
  assert.equal(rows[0].tickMs,5)
  assert.equal(rows.at(-1).type,'paused')
  assert.deepEqual(rows.at(-1).keys,['Space','ArrowLeft'])
  assert.equal(rows.filter(r=>r.type==='input').length,2)
  assert.ok(compare(g,text).charge>0)
  g.clearKeys()
  g.press('Space')
  g.setSafetyPlatforms(false)
  g.advance(1.2)
  assert.equal(runLog(paused),text)
  const resumed=runLog(g.snapshot({ended:true}))
  assert.equal(read(resumed).filter(r=>r.cancel).length,1)
  assert.equal(read(resumed).at(-1).type,'result')
  assert.equal(compare(g,resumed).spin,0)
  g.reset()
  assert.equal(g.snapshot(),null)
  g.press('Space')
  assert.deepEqual(read(runLog(g.snapshot())).map(r=>r.type),['run','input','paused'])
})

test('late half taps replay once at their fractional input times',()=>{
  for(const gap of [174,175]){
    const g=new RecordedFlight(meter,clips)
    g.press('Space')
    while(g.phase!=='air'||!g.count)g.step()
    const clock=inputClock(seconds=>g.advance(seconds),()=>g)
    clock.at(0)
    clock.at(70)
    clock.twist(g,21)
    clock.release(g,'ArrowUp',50)
    clock.at(160)
    clock.at(230)
    clock.twist(g,21+gap)
    clock.release(g,'ArrowUp',225)
    const text=runLog(g.snapshot())
    assert.equal(g.turns.at(-1).cadenceFold,Number(gap===174))
    const taps=read(text).filter(e=>e.key==='ArrowUp')
    assert.deepEqual(taps.map(t=>t.twist),[.5,undefined,.5,undefined])
    assert.ok(taps.every(t=>t.offsetSeconds>0&&t.offsetSeconds<.005))
    compare(g,text)
  }
})

test('queued twists survive late delivery on the bed with the original tap spacing',()=>{
  function play(gap,late){
    const g=new RecordedFlight(meter,clips)
    const clock=inputClock(seconds=>g.advance(seconds),()=>g)
    g.press('Space')
    clock.at(0)
    for(const time of [479,479+gap]){
      clock.at(time-8)
      if(late)clock.at(time+39)
      clock.twist(g,time)
      clock.release(g,'ArrowUp',time+12)
      clock.at(time+39)
      assert.equal(g.phase,'bed')
    }
    assert.deepEqual(g.bedTwists,[.5,.5])
    clock.at(1100)
    assert.equal(g.twistGoal,1)
    assert.equal(g.turns[0].armReach.to,Number(gap<175))
    const text=runLog(g.snapshot())
    compare(g,text)
    return read(text).filter(e=>e.key==='ArrowUp').map(e=>[e.at,e.down,e.offsetSeconds])
  }
  for(const gap of [174.9,175,175.1])assert.deepEqual(play(gap,true),play(gap,false))
})

test('shape taps keep both timestamps through a stall just before landing',()=>{
  for(const [key,press,release,delay,latePress] of [
    ['KeyF',2764,2966,11],['KeyS',2870,3025,80],['KeyD',2801,3013,80],
    // A 35 ms tap can arrive entirely between two draws.
    ['KeyD',2716,2751,80,true],['KeyF',2781,2941,29,true]
  ]){
    function play(late){
      const g=new RecordedFlight(meter,clips)
      g.settings.controlledTravel=true
      const clock=inputClock(seconds=>g.advance(seconds),()=>g)
      clock.at(0)
      g.press('Space')
      for(let ms=16;ms<press;ms+=16)clock.at(ms)
      if(late&&latePress)clock.at(press+delay)
      clock.press(g,key,press)
      clock.at(release-8)
      if(late)clock.at(release+delay)
      assert.equal(g.phase,'air')
      clock.release(g,key,release)
      clock.at(3190)
      assert.equal(g.phase,'bed')
      const text=runLog(g.snapshot())
      compare(g,text)
      // Dividing the interval into different frames can change the
      // last floating point bit. Compare input offsets in nanoseconds.
      return read(text).filter(e=>e.key===key).map(e=>[e.at,e.down,Math.round(e.offsetSeconds*1e9)])
    }
    assert.deepEqual(play(true),play(false),key)
  }
})

test('Set and the previous Exit versions preserve their own early half-twist timing',()=>{
  const g=new RecordedFlight(meter,clips)
  g.settings.controlledTravel=true
  g.press('Space')
  g.press('ArrowLeft')
  for(let i=0;i<110;i++)g.step()
  g.release('ArrowLeft')
  g.press('Shift')
  while(!g.count)g.step()
  for(let i=0;i<150;i++){
    if(i===18)g.press('ArrowUp')
    if(i===32){g.release('ArrowUp');g.press('KeyS')}
    if(i===38)g.release('Shift')
    g.step()
    if(i===18)compare(g,runLog(g.snapshot()))
  }
  const snapshot=g.snapshot()
  assert.equal(snapshot.header.settings.setVersion,1)
  const current=compare(g,runLog(snapshot))
  delete snapshot.header.settings.setVersion
  snapshot.header.settings.exitRate=1.05
  snapshot.header.settings.exitCarry=true
  const previous=replayRun(runLog(snapshot),meter,clips)
  assert.equal(Math.round(previous.rotation*180/Math.PI),744)
  assert.ok(previous.angle>current.angle)
  delete snapshot.header.settings.exitCarry
  const old=replayRun(runLog(snapshot),meter,clips)
  assert.equal(Math.round(current.rotation*180/Math.PI),744)
  assert.equal(Math.round(old.rotation*180/Math.PI),629)
  assert.equal(old.kicks,current.kicks)
})

test('Set round-trips in preview logs and old Exit speeds and quarter taps still replay',()=>{
  const g=new RecordedFlight(meter,clips)
  g.settings.controlledTravel=true
  g.press('Space')
  while(g.phase!=='bed')g.step()
  g.press('ArrowLeft')
  g.press('Shift')
  while(g.stage!=='rebound')g.step()
  g.release('ArrowLeft')
  while(!g.count)g.step()
  g.advance(.2)
  const snapshot=g.snapshot()
  const held=runLog(snapshot)
  assert.ok(read(held).some(r=>r.key==='Shift'&&r.down))
  assert.equal(compare(g,held).exitHeld,true)
  assert.equal(read(held)[0].settings.setVersion,1)
  assert.equal(read(held)[0].settings.exitRate,undefined)
  delete snapshot.header.settings.setVersion
  snapshot.header.settings.exitRate=1.05
  const previous=replayRun(runLog(snapshot),meter,clips)
  assert.ok(previous.rotation>g.rotation)
  // The same input sequence from an untagged preview used 90% of layout.
  delete snapshot.header.settings.exitRate
  const legacy=replayRun(runLog(snapshot),meter,clips)
  assert.ok(Math.abs(legacy.rotation/previous.rotation-.9/1.05)<1e-6)
  g.release('Shift')
  g.advance(.1)
  assert.equal(compare(g,runLog(g.snapshot())).exitHeld,false)

  const old=new RecordedFlight(meter,clips)
  old.press('Space')
  while(!old.count)old.step()
  old.press('ArrowUp',.25)
  old.release('ArrowUp')
  old.advance(.25)
  const historical=runLog(old.snapshot())
  assert.equal(compare(old,historical).twistGoal,.25)
  assert.ok(read(historical).some(r=>r.key==='ArrowUp'&&r.twist===.25))
})

test('a missed landing and the fall after it replay from the downloaded controls alone',()=>{
  const g=new RecordedFlight(meter,clips)
  g.press('Space')
  for(let at=0;at<1200&&!g.fall;at++){
    if(at===375)g.press('ArrowRight')
    if(at===476){g.release('ArrowRight');g.press('KeyF')}
    if(at===851)g.release('KeyF')
    if(at>=537&&at<817){
      if((at-537)%28===0)g.press('ArrowUp')
      if((at-537)%28===8)g.release('ArrowUp')
    }
    g.step()
  }
  assert.equal(g.notice,'Twist unfinished')
  g.advance(.37)
  const text=runLog(g.snapshot())
  assert.ok(text.endsWith('\n'))
  const rows=read(text)
  assert.equal(rows.at(-1).type,'result')
  assert.equal(rows.filter(r=>r.type==='takeoff').length,2)
  const miss=rows.find(r=>r.type==='miss'),end=rows.at(-1)
  assert.deepEqual(miss.landing,g.lastLanding)
  assert.equal(miss.verticalMps,g.v)
  assert.ok(Number.isFinite(miss.spinDegPerSec))
  assert.equal(end.spinDegPerSec,undefined)
  assert.equal(end.verticalMps,g.fall.body.vy)
  assert.equal(end.horizontalMps,g.fall.sign*g.fall.body.vx)
  assert.notEqual(end.verticalMps,miss.verticalMps)
  const replay=compare(g,text)
  assert.deepEqual(replay.fall.q,g.fall.q)
  assert.throws(()=>replayRun(text.replace('tramped.trampoline','tramped.dmt')),/Trampoline run/)
})
