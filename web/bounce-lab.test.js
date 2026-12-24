import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {bodyMeter,poses} from './flight.js'
import {strongHeightRun} from './spring-demo.js'
import {PlayableSpring} from './visuals/spring-frame.js'
import {inputClock} from './input-clock.js'
import {alignment,defaults,LabFlight,labLog,readTune,setStrength,transfer} from './bounce-lab.js'
import {tuneUrl} from './bounce-panel.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const settings=strongHeightRun.settings
const create=(tune=defaults)=>new LabFlight(settings,meter,clips,tune)
const near=(x,y,e=.001)=>assert.ok(Math.abs(x-y)<=e,x+' vs '+y)
function play(g,events,end){
  let next=0
  for(let i=0;i<end&&g.phase!=='miss';i++){
    while(events[next]?.[0]===i){
      const [,key,down]=events[next++]
      if(down)g.press(key)
      else g.release(key)
    }
    g.step()
  }
  return g
}
const footfall=(g,jump)=>g.rows.find(e=>e.type==='landing'&&e.jump===jump)
const inputs=(exit='ArrowRight')=>[
  [0,'Space',1],[276,'ArrowRight',1],[443,'ArrowRight',0],[443,'KeyD',1],
  [637,'KeyD',0],[637,'ArrowUp',1],[641,exit,1],[647,'ArrowUp',0],
  [832,exit,0],[832,'KeyS',1],[1092,'KeyS',0]
]

test('the lab link round trips all eight settings, including a zero carry, and the model',()=>{
  const tune={build:80,window:170,carry:0,layout:475,pike:1.4,tuck:2.25,fold:1.3,twist:3.05}
  const url=new URL(tuneUrl('https://example.org/trampoline.html?arena=pamplona-2025#practice',tune,true))
  assert.deepEqual(readTune(url.searchParams),tune)
  assert.equal(url.searchParams.get('model'),'original')
  assert.equal(tuneUrl(url,defaults,false),'https://example.org/trampoline.html?arena=pamplona-2025&lab=1#practice')
  assert.deepEqual(readTune(new URLSearchParams('build=&layout=418&twist=NaN&carry=-4&fold=99')),
    {...defaults,layout:420,carry:0,fold:1.7})
})

test('Original matches High Bounce, including the second-bounce five-twist triple. Tuned falls short',()=>{
  const events=[[0,'Space',1],[300,'ArrowRight',1],[450,'ArrowRight',0],[507,'KeyF',1]]
  for(let t=562;t<782;t+=22)events.push([t,'ArrowUp',1],[t+7,'ArrowUp',0])
  events.push([857,'KeyF',0])
  const plain=play(new PlayableSpring(settings,meter,clips),events,950)
  const original=play(create(null),events,950)
  const tuned=play(create(),events,950)
  assert.deepEqual(original.lastLanding,plain.lastLanding)
  for(const key of ['x','v','angle','yaw','count','peak','phase'])assert.equal(original[key],plain[key])
  const result=footfall(original,2)
  assert.equal(result.to,'feet')
  near(result.flip,3,.06)
  assert.equal(result.twist,5)
  assert.ok(result.peakSpin>600)
  assert.equal(tuned.lastLanding.jump,2)
  assert.equal(tuned.lastLanding.reason,'Twist unfinished')
  assert.ok(tuned.lastLanding.twist<3&&tuned.lastLanding.flip<2)
  assert.ok(tuned.lastLanding.peak<result.peak)
})

test('arrow release uses the actual low point, with a broad sweet spot and soft edges',()=>{
  for(const ms of [-70,-50,0,40,70])assert.equal(setStrength(ms/1000,140),1)
  assert.ok(setStrength(.08,140)>.99)
  assert.ok(setStrength(.12,140)<setStrength(.12,220))
  assert.equal(setStrength(-.15,140),setStrength(.15,140))
  for(const i of [405,429,443,457,470,490]){
    const g=play(create(),[[0,'Space',1],[276,'ArrowRight',1],[i,'ArrowRight',0],[i,'KeyF',1]],550)
    const set=g.lastSet
    assert.equal(set.releaseMs,(i-443)*5)
    near(set.timing,100*setStrength(set.releaseMs/1000,defaults.window),.01)
    assert.equal(set.charge,100)
    assert.equal(set.carry,0)
  }
})

test('a pike half-out feeds a back tuck in screen space and a reversal spends that rotation',()=>{
  const good=play(create(),inputs(),1270)
  const off=play(create({...defaults,carry:0}),inputs(),1270)
  const reverse=play(create(),inputs('ArrowLeft'),1270)
  const a=footfall(good,2),b=footfall(good,3)
  assert.deepEqual([a.direction,a.shape,a.twist,a.facing],['front','pike',.5,'left'])
  assert.deepEqual([b.direction,b.shape,b.to],['back','tuck','feet'])
  near(a.flip,2,.02)
  near(b.flip,3,.02)
  assert.ok(good.lastSet.carry>8&&good.lastSet.carry<=defaults.carry)
  assert.equal(reverse.lastSet.carry,-good.lastSet.carry)
  assert.equal(off.lastSet.carry,0)
  assert.ok(b.peakSpin>footfall(off,3).peakSpin)
  assert.ok(reverse.topRate<off.topRate)
  assert.ok(alignment(3,0,0,poses.straight)>alignment(19,.7,.4,poses.straight))
  assert.ok(alignment(3,0,0,poses.straight)>alignment(3,0,0,poses.tuck))
  assert.equal(transfer(20,8,1,1,12),.12)
})

test('a triple pike half-out to quad tuck is attainable through the same inputs after building height',()=>{
  const g=play(create(),[
    [0,'Space',1],[1484,'ArrowRight',1],[1702,'ArrowRight',0],[1702,'KeyD',1],
    [1932,'ArrowRight',1],[1983,'KeyD',0],[1983,'ArrowUp',1],[1993,'ArrowUp',0],
    [2149,'ArrowRight',0],[2149,'KeyS',1],[2517,'KeyS',0]
  ],2620)
  const a=footfall(g,5),b=footfall(g,6)
  assert.ok(a.peak>footfall(g,2).peak)
  near(a.flip,3,.02)
  assert.equal(a.twist,.5)
  near(b.flip,4,.02)
  assert.equal(b.to,'feet')
  assert.equal(b.shape,'tuck')
})

test('fold speed changes the transition, while pose ratios control the rate without stacking impulses',()=>{
  function sample(fold){
    const g=play(create({...defaults,fold}),[[0,'Space',1],[275,'ArrowRight',1],[443,'ArrowRight',0],[443,'KeyF',1]],530)
    const speed=()=>Math.abs(g.spin)
    const step=n=>{for(let i=0;i<n;i++)g.step();return speed()}
    const layout=speed()
    g.press('KeyD')
    const during=step(20),pike=step(50)
    g.release('KeyD')
    g.press('KeyS')
    const tuck=step(60)
    g.release('KeyS')
    const again=step(30)
    g.release('KeyF')
    const open=step(40)
    near(pike/layout,defaults.pike)
    near(tuck/layout,defaults.tuck)
    near(again/layout,1)
    assert.ok(open<again)
    return during
  }
  assert.ok(sample(1.5)>sample(.75))
})

test('midair tuning is deferred. A run records the actual model, settings and input sequence',()=>{
  const g=play(create(),inputs().slice(0,4),530)
  const prior=g.spin
  g.nextTune=null
  g.step()
  near(g.spin,prior,.3)
  assert.equal(g.tune,defaults)
  const next={...settings,auto:true}
  g.recordSettings(next)
  Object.assign(g.settings,next)
  for(const [at,key,down] of inputs().slice(4,8)){
    while(Math.round(g.total/.005)<at)g.step()
    if(down)g.press(key)
    else g.release(key)
  }
  for(let n=0;n<300&&g.count<3;n++)g.step()
  assert.equal(g.count,3)
  assert.equal(g.tune,null)
  const [header,...rows]=labLog(g).trim().split('\n').map(JSON.parse)
  assert.equal(header.tickMs,5)
  assert.equal(header.settings.auto,false)
  assert.equal(rows.find(r=>r.type==='settings').settings.auto,true)
  assert.deepEqual(rows.filter(r=>r.type==='takeoff').map(r=>r.tune),[defaults,defaults,null])
  assert.deepEqual(rows.filter(r=>r.type==='input').map(e=>[e.at,e.key,+e.down]),inputs().slice(0,8))
  g.reset()
  assert.equal(g.nextTune,null)
  assert.equal(g.lastSet,null)
  assert.equal(g.history,null)
})

test('a delayed release rewinds the observation log without duplicating the takeoff',()=>{
  function release(late){
    const g=create()
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    const at=tick=>800+tick*5/g.settings.speed+.00001
    clock.at(at(0))
    g.press('Space')
    for(let t=20;t<=280;t+=20)clock.at(at(t))
    g.press('ArrowRight')
    for(let t=300;t<=460;t+=20)clock.at(at(t))
    if(late)clock.at(at(482))
    clock.release(g,'ArrowRight',at(470))
    if(!late)clock.at(at(482))
    clock.at(at(520))
    return labLog(g)
  }
  const log=release(true)
  assert.equal(log,release(false))
  assert.equal(log.match(/"type":"set"/g).length,1)
})
