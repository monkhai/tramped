import test from 'node:test'
import assert from 'node:assert/strict'
import {Pass} from './pass.js'
import {frame,replay} from './replay.js'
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

function button(press,release){
  const btn=new EventTarget()
  btn.setPointerCapture=()=>{}
  btn.blur=()=>{}
  onPress(btn,press,release)
  return (type,id,time,detail=1)=>{
    const event=new Event(type,{cancelable:true})
    Object.defineProperties(event,{
      pointerId:{value:id},button:{value:0},timeStamp:{value:time},detail:{value:detail}
    })
    btn.dispatchEvent(event)
  }
}

test('Run stays active across pointer up, a synthetic click and a second finger',()=>{
  const {game,stamp}=player()
  const times=[]
  const send=button(t=>times.push(t))
  const fire=(type,id,tick,detail)=>send(type,id,stamp(tick),detail)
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

test('a button hold ends once, on its own finger, and keyboard clicks stay taps',()=>{
  const edges=[]
  const fire=button(t=>{edges.push(t);return t>0},t=>edges.push(-t))
  fire('pointerdown',1,0)
  fire('pointerup',1,10)
  fire('pointerdown',2,20)
  fire('pointerdown',3,30)
  fire('pointerup',3,40)
  fire('pointerup',2,50)
  fire('lostpointercapture',2,60)
  fire('click',2,70)
  fire('pointerdown',4,80)
  fire('pointercancel',4,90)
  fire('lostpointercapture',4,100)
  fire('click',0,110,0)
  assert.deepEqual(edges,[0,20,-50,80,-90,110,-110])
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
