import test from 'node:test'
import assert from 'node:assert/strict'
import {standing,signed} from './flight.js'
import {controlClock} from './ranked/clock.js'
import {Attempt,trampolineSettings} from './ranked/rules.js'
import {PlayableSpring,springFrame} from './visuals/spring-frame.js'

function routine({skills=10,releaseAt=0,lastFlip=false}={}) {
  const game = new PlayableSpring(trampolineSettings)
  const attempt = new Attempt('trampoline',game)
  const run = {attempt}
  const sent = [], events = []
  const clock = controlClock(run,{
    send:frame=>sent.push(frame), abort:assert.fail,
    progress:a=>events.push(a.count), checking:bounce=>events.push(bounce?'finish':'miss'),
    landed:()=>events.push('landed')
  })
  assert.equal(clock.running,false)
  clock.press(game,'Space',0)
  assert.equal(clock.running,true)
  let last=0, queued=false
  for(let i=1;i<=attempt.limit&&!attempt.result;i++) {
    const now = i*attempt.tickMs+.01
    clock.at(now)
    if(lastFlip&&game.count===9) {
      if(game.phase==='air'&&game.t>1.1&&!game.keys.has('ArrowLeft'))clock.press(game,'ArrowLeft',now)
      if(game.phase==='bed'&&game.t>.06&&game.keys.has('ArrowLeft')) {
        clock.release(game,'ArrowLeft',now)
        clock.press(game,'KeyS',now)
      }
    }
    if(lastFlip&&game.count===10) {
      if(game.openNow&&game.t>1.25&&game.keys.has('KeyS'))clock.release(game,'KeyS',now)
      continue
    }
    if(game.phase==='air'&&game.count>last&&game.count<=skills&&game.t>.12) {
      last = game.count
      clock.twist(game,now)
      clock.release(game,'ArrowUp',now)
      if(last===releaseAt)clock.release(game,'Space',now)
      if(last===10)clock.press(game,'ArrowLeft',now)
    }
    // A flip can be queued while the tenth contact is still being judged.
    if(game.pendingLanding?.jump===10&&!queued) {
      clock.release(game,'ArrowLeft',now)
      clock.twist(game,now)
      clock.release(game,'ArrowUp',now)
      queued = game.queuedFlip && game.twistQueued===1
    }
  }
  return {game,attempt,run,clock,sent,events,queued}
}

test('ten skills close the stream, then one straight out-bounce ends in a stable stand',()=>{
  const {game,attempt,run,clock,sent,events,queued} = routine()
  assert.ok(queued)
  assert.deepEqual(events,[1,2,3,4,5,6,7,8,9,10,'finish'])
  const {tick} = attempt, frames = sent.length, landing = game.lastLanding
  assert.deepEqual(sent.at(-1),[tick])
  run.done = true // a fast server can return a verdict before liftoff
  assert.equal(clock.running,true)
  let peak=0, bend=0, reached=false, planted=false
  const phases = [game.phase]
  for(let i=1;i<=850;i+=3) {
    const now=(tick+i)*attempt.tickMs+.01
    clock.at(now)
    clock.press(game,'Space',now)
    clock.press(game,'KeyS',now)
    clock.twist(game,now)
    const frame=springFrame(game)
    if(phases.at(-1)!==game.phase)phases.push(game.phase)
    assert.equal(game.keys.size,0)
    assert.equal(game.armed,0)
    if(game.phase==='air') {
      assert.equal(game.twist,0)
      assert.ok(Math.abs(signed(frame.angle))<.01)
      assert.equal(frame.pose.knee,0)
      if(frame.pose.shoulder>170)reached=true
      peak=Math.max(peak,frame.h)
    }
    if(frame.planted) {
      planted=true
      bend=Math.max(bend,frame.pose.knee)
      assert.ok(frame.hullY<0)
    }
    if(planted)assert.equal(frame.phase,'bed')
  }
  assert.deepEqual(phases,['bed','air','bed'])
  assert.equal(clock.running,false)
  assert.ok(peak>2&&peak<landing.peak&&reached)
  assert.ok(bend>75)
  assert.deepEqual(springFrame(game).pose,standing)
  assert.deepEqual(events,[1,2,3,4,5,6,7,8,9,10,'finish','landed'])
  assert.equal(sent.length,frames)
  assert.equal(attempt.tick,tick)
  assert.equal(game.lastLanding,landing)
  assert.equal(attempt.count,10)
  assert.equal(attempt.result.points,2951)
  game.reset()
  assert.equal(game.outBounce,null)
  assert.equal(game.phase,'ready')
})

test('a tilted somersault finish straightens without unwinding the completed rotations',()=>{
  const {game,attempt,clock,events}=routine({lastFlip:true})
  assert.equal(attempt.result.state,'verified')
  assert.ok(game.lastLanding.flip>3.9)
  assert.ok(Math.abs(signed(game.angle))>.05)
  const x=game.x
  let previous=game.angle
  for(let i=1;i<850;i++) {
    clock.at((attempt.tick+i)*attempt.tickMs+.01)
    assert.ok(Math.abs(game.angle-previous)<.05)
    if(game.phase==='air')assert.ok(Math.abs(signed(game.angle))<.01)
    previous=game.angle
  }
  assert.equal(game.angle,8*Math.PI)
  assert.ok(Math.abs(game.x-x)<.4)
  assert.deepEqual(springFrame(game).pose,standing)
  assert.deepEqual(events.slice(10),['finish','landed'])
})

test('a low coasting finish settles at a slow refresh rate while the verdict is pending',()=>{
  const {game,attempt,clock,events}=routine({releaseAt:3})
  assert.equal(attempt.result.state,'verified')
  for(let i=0;i<60;i++)clock.at(attempt.tick*attempt.tickMs+i*100)
  assert.equal(game.count,11)
  assert.ok(game.peak>0&&game.peak<1)
  assert.deepEqual(springFrame(game).pose,standing)
  assert.deepEqual(events.slice(10),['finish','landed'])
})

test('breaking a routine after skill nine never starts the finish',()=>{
  const {game,attempt,clock,events}=routine({skills:9})
  assert.equal(attempt.result.state,'incomplete')
  assert.equal(game.outBounce,null)
  assert.equal(clock.at(attempt.tick*attempt.tickMs+5000),false)
  assert.deepEqual(events,[1,2,3,4,5,6,7,8,9,'miss'])
})
