import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {bodyMeter,poses} from './flight.js'
import {strongHeightRun} from './spring-demo.js'
import {PlayableSpring} from './visuals/spring-frame.js'
import {TwistTrial} from './twist-trial.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const together=n=>Array.from({length:n*2},(_,i)=>100+i*100)
const separate=[100,200,710,810,1320,1420]
const speed=g=>Math.round(Math.abs(g.spin)*180/Math.PI)

// Inputs from the timing chart. Release the arrow at the bottom of the
// bed. Flight times start on the first airborne tick, in simulation ms.
function fly({Game=TwistTrial,jump=4,arrow='ArrowRight',shape='KeyF',taps=[],open=1860,act}={}){
  const g=new Game(strongHeightRun.settings,meter,clips)
  g.press('Space')
  for(let i=0;i<3000&&g.count<jump;i++,g.step()){
    if(g.count!==jump-1)continue
    if(g.stage==='fall')g.press(arrow)
    if(g.stage==='rebound'&&g.hand){
      assert.equal(g.charge,1)
      g.release(arrow)
      g.press(shape)
    }
  }
  assert.equal(g.count,jump)
  const trace=[],fulls=[]
  for(let ms=0;ms<3000&&g.phase==='air';ms+=5,g.step()){
    trace.push([g.angle,g.spin,g.twist,g.yaw,g.airY])
    if(g.twist>=fulls.length+1)fulls.push(ms)
    if(ms===open)g.release(shape)
    if(taps.includes(ms-40))g.release('ArrowUp')
    if(taps.includes(ms))g.press('ArrowUp')
    act?.(g,ms)
  }
  const result=g.pendingLanding??g.lastLanding
  assert.equal(result.jump,jump)
  return {g,trace,fulls,result}
}

test('a full per flip earns three brief boosts, queuing the same three fulls earns one',()=>{
  const peaks=[]
  const split=fly({taps:separate,act(g,ms){
    if([95,200,550,810,1200,1420,1800].includes(ms))peaks.push(speed(g))
  }})
  assert.deepEqual(peaks,[552,585,552,585,552,585,551])
  assert.deepEqual(split.fulls,[460,1090,1840])
  assert.equal(split.result.twist,3)
  assert.equal(split.result.to,'feet')
  assert.ok(split.result.ok)
  assert.equal(Math.round(split.result.flip*360),1072)
  const linked=fly({taps:together(3)})
  assert.deepEqual(linked.fulls,[460,735,1155])
  assert.equal(linked.result.reason,'Rotation unfinished')
  assert.equal(Math.round(linked.result.flip*360),1058)
})

test('the original five-twist triple on bounce two runs out of airtime in the trial',()=>{
  const inputs={jump:2,taps:together(5).map(t=>t+115),open:1700}
  const original=fly({...inputs,Game:PlayableSpring}).result
  assert.ok(original.ok&&original.to==='feet'&&Math.round(original.flip)===3)
  assert.equal(original.twist,5)
  const trial=fly(inputs).result
  assert.equal(trial.reason,'Twist unfinished')
  assert.ok(Math.abs(trial.twist-4.04)<.001)
  assert.equal(trial.peak,original.peak)
})

test('a higher straight triple can finish four twists, a fifth or sixth runs out of time',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const {result,fulls}=fly({jump:5,arrow,taps:together(4),open:1890})
    assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-3)<.02)
    assert.equal(result.twist,4)
    assert.deepEqual(fulls,[460,735,1155,1730])
  }
  for(const count of [5,6]){
    const {result,trace}=fly({taps:together(count)})
    assert.equal(result.reason,'Twist unfinished')
    assert.ok(Math.abs(result.twist-4.303)<.001)
    assert.ok(trace.every((s,i)=>!i||s[2]>=trace[i-1][2]&&s[2]-trace[i-1][2]<.02))
  }
})

test('opening a layout brakes the flip once during a long twist, re-holding cancels a pending opening',()=>{
  const rates=[]
  fly({taps:together(3),open:240,act(g,ms){
    if([335,340,1000,1300].includes(ms))rates.push(speed(g))
  }})
  assert.deepEqual(rates,[585,110,110,110])
  fly({taps:together(3),open:240,act(g,ms){
    if(ms===315)g.press('KeyF')
    if(ms===1000)assert.equal(speed(g),552)
  }})
})

test('twist timing starts fresh on the next bounce, including turns queued on the bed',()=>{
  const {g}=fly({taps:separate})
  for(let i=0;i<2;i++){g.press('ArrowUp');g.release('ArrowUp')}
  for(let i=0;i<200&&g.phase==='bed';i++)g.step()
  assert.equal(g.count,5)
  for(let i=0;i<74;i++)g.step()
  assert.equal(g.twist,1)
  assert.equal(g.spin,0)
})

test('plain layouts, pikes, half-outs and puck twists match regular High Bounce tick for tick',()=>{
  for(const options of [{},{shape:'KeyD'},{shape:'KeyD',open:1330,taps:[1330]},
    {shape:'KeyS',taps:together(3)},{shape:'KeyS'}]){
    const original=fly({...options,Game:PlayableSpring})
    const trial=fly(options)
    assert.deepEqual(trial.trace,original.trace)
    assert.deepEqual(trial.result,original.result)
  }
})
