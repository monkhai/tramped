import test from 'node:test'
import assert from 'node:assert/strict'
import {Pass} from './pass.js'
import {example,frame,replay,stepFrame} from './replay.js'
import {LivePass} from './presentation.js'
import {available} from '../../mobile/dmt/feedback.mjs'
import {bodyMeter} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {activate,onPress,primaryAction} from './action.js'

const meter=bodyMeter()
function player(){
  const game=new Pass({},meter)
  const clock=inputClock(dt=>game.advance(Math.min(.5,dt)),()=>game)
  const stamp=tick=>800+tick*5/game.timeScale
  let last=0
  function to(tick){
    while(last+35<tick)clock.at(stamp(last+=35))
    clock.at(stamp(last=tick))
  }
  function tap(tick){
    if(tick>last+35)to(tick-10)
    last=tick
    return activate(game,clock,stamp(tick))
  }
  return {game,to,tap,stamp}
}

test('Run stays active across pointer up, a synthetic click and a second finger',()=>{
  const {game,stamp}=player()
  const btn=new EventTarget()
  btn.setPointerCapture=()=>{}
  btn.blur=()=>{}
  const times=[]
  onPress(btn,t=>times.push(t))
  const fire=(type,id,tick,detail=1)=>{
    const event=new Event(type,{cancelable:true})
    Object.defineProperties(event,{
      pointerId:{value:id},button:{value:0},timeStamp:{value:stamp(tick)},detail:{value:detail}
    })
    btn.dispatchEvent(event)
  }
  fire('pointerdown',1,0)
  fire('pointerdown',2,2)
  fire('pointerup',2,4)
  fire('pointerup',1,5)
  fire('click',1,5)
  assert.deepEqual(times,[stamp(0)])
  fire('pointerdown',3,556)
  fire('lostpointercapture',3,558)
  assert.deepEqual(times,[stamp(0),stamp(556)])
  fire('click',0,859,0)
  assert.equal(times[2],stamp(859))
  assert.equal(primaryAction(game),'Run')
})

test('every green Jump tap triggers the original hurdle at that exact tick',()=>{
  const initial=new Pass({},meter)
  initial.press('Space')
  let count=0
  for(let i=1;!initial.ended;i++){
    initial.step()
    if(initial.x<initial.window.early||initial.x>initial.window.late)continue
    const {game,tap,to}=player()
    assert.equal(tap(0),true)
    to(i-1)
    assert.equal(primaryAction(game),'Jump')
    assert.equal(primaryAction(frame(game)),'Jump')
    assert.equal(game.releaseX,null)
    assert.equal(tap(i),true)
    assert.equal(game.releaseX,initial.x)
    assert.equal(game.phase,'hurdle')
    assert.equal(tap(i+1),false)
    assert.deepEqual(game.inputs,[{at:0,key:'Space',down:true},{at:i,key:'Space',down:false}])
    count++
  }
  assert.equal(count,33)
})

test('Lift is a single press and the recorded pass sticks on the same spot',()=>{
  const {game,to,tap}=player()
  tap(0)
  tap(556)
  to(859)
  assert.equal(primaryAction(game),'Lift')
  assert.equal(tap(859),true)
  assert.equal(tap(860),false)
  to(1650)
  assert.equal(primaryAction(game),null)
  assert.equal(game.outcome.zone,'A')
  assert.equal(game.outcome.message,'Stuck it')
  assert.equal(game.inputs.length,3)
  const end=replay({},meter,game.inputs).at(-1)
  assert.deepEqual(end.result,game.outcome)
  assert.deepEqual(end.steps,game.steps)
})

test('Jump never steers an early or late tap to green, or fires by itself',()=>{
  for(const [tick,message] of [[500,'Hurdle too early'],[599,'Hurdle too late'],[null,'Runway ended']]){
    const {game,to,tap}=player()
    tap(0)
    if(tick)tap(tick)
    to(1200)
    assert.equal(game.outcome.message,message)
    assert.equal(game.releaseX===null,!tick)
    assert.equal(game.inputs.length,tick?2:1)
    assert.equal(tap(1200),false)
  }
})

function mount(speed,flatBed='worlds'){
  const game=new Pass({flatBed,speed},meter)
  game.press('Space')
  while(game.phase==='run'&&game.x<(game.window.early+game.window.late)/2)game.step()
  game.press('ArrowRight')
  game.release('Space')
  while(game.phase==='hurdle')game.step()
  assert.equal(game.phase,'bed')
  game.release('ArrowRight')
  const clock=inputClock(dt=>game.advance(dt),()=>game)
  const stamp=tick=>1000+tick*5/game.timeScale
  return {game,clock,stamp}
}

test('Worlds Lift uses the tap time when the last frame still showed the mount bed',()=>{
  for(const speed of [1,.8]){
    const probe=mount(speed).game
    let ticks=0
    while(probe.phase==='bed'){probe.step();ticks++}
    assert.equal(primaryAction(probe),'Lift')
    const {game,clock,stamp}=mount(speed)
    for(let i=0;i<ticks-1;i++)game.step()
    clock.at(stamp(0))
    assert.equal(primaryAction(game),null)
    assert.equal(activate(game,clock,stamp(2)),true)
    assert.equal(game.leg,'Mount')
    assert.ok(game.keys.has('Space'))
    assert.equal(activate(game,clock,stamp(3)),false)
  }
})

test('delayed Jump, charge, shape and split twist taps keep their order across frames',()=>{
  const reference=new Pass({flatBed:'worlds',routine:'split'},meter)
  for(let i=0;!reference.ended&&i<1700;i++){example(reference);reference.step()}
  assert.equal(reference.outcome.message,'Stuck it')
  const touch=(g,k)=>available(frame(g,false),k)
  for(const [hz,allowed] of [[24,touch],[60,null],[144,touch]]){
    const game=new LivePass({flatBed:'worlds'},meter)
    const clock=inputClock(dt=>game.advance(dt),()=>game)
    let next=0
    for(const {at,key,down} of reference.inputs){
      const time=at*stepFrame*1000
      // Dispatch together after a busy paint. A charge release and its
      // shape press have the same timestamp and may straddle takeoff.
      const delay=!at?0:key==='ArrowRight'&&!down?85:60
      while(next<=time+delay){clock.at(next);next+=1000/hz}
      if(key==='Space')assert.ok(activate(game,clock,time))
      else if(down)assert.ok(clock.press(game,key,time,allowed))
      else clock.release(game,key,time)
    }
    while(!game.ended&&next<8500){clock.at(next);next+=1000/hz}
    assert.deepEqual(game.inputs,reference.inputs)
    assert.deepEqual(game.steps,reference.steps)
    assert.deepEqual(game.outcome,reference.outcome)
  }
})

test('Worlds opening without an arrow uses the original release timestamp',()=>{
  function opening(speed,key,late,flatBed){
    const {game,clock,stamp}=mount(speed,flatBed)
    game.press(key)
    while(game.phase==='bed')game.step()
    assert.equal(game.phase,'air')
    assert.equal(game.hand,0)
    clock.at(stamp(0))
    clock.at(stamp(30))
    if(late)clock.at(stamp(44))
    clock.release(game,key,stamp(34))
    clock.at(stamp(60))
    return {inputs:game.inputs,angle:game.angle,spin:game.spin,pose:game.pose}
  }
  for(const speed of [1,.8])for(const key of ['KeyS','KeyD','KeyF']){
    assert.deepEqual(opening(speed,key,true),opening(speed,key,false))
  }
  for(const bed of ['current','deep']){
    const tick=late=>opening(1,'KeyS',late,bed).inputs.at(-1).at
    assert.equal(tick(true)-tick(false),10)
  }
})
