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

test('exit holds round-trip in contact logs and old quarter taps still replay',()=>{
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
  const held=runLog(g.snapshot())
  assert.ok(read(held).some(r=>r.key==='Shift'&&r.down))
  assert.equal(compare(g,held).exitHeld,true)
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
