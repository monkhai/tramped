import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {bodyMeter,poses} from './flight.js'
import {strongHeightRun} from './spring-demo.js'
import {PlayableSpring} from './visuals/spring-frame.js'
import {inputClock} from './input-clock.js'
import {alignment,defaults,flightTune,LabFlight,labLog,readTune,setStrength,transfer,
  straightControls,straightDefaults,straightRates} from './bounce-lab.js'
import {tuneUrl} from './bounce-panel.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const settings=strongHeightRun.settings
const create=(tune=defaults)=>new LabFlight({...settings,legacyPuck:true},meter,clips,tune)
const timing=flightTune({...defaults,build:75,window:160,carry:4,twist:4},'timing')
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
  const url=new URL(tuneUrl('https://example.org/trampoline.html?arena=pamplona-2025#practice',tune,'original'))
  assert.deepEqual(readTune(url.searchParams),tune)
  assert.equal(url.searchParams.get('model'),'original')
  assert.equal(flightTune(tune,'original'),null)
  const link=new URL(tuneUrl(url,tune,'timing'))
  assert.deepEqual(flightTune(readTune(link.searchParams),link.searchParams.get('model')),
    {model:'timing',build:80,window:170,carry:0,twist:3.05})
  assert.deepEqual(flightTune(readTune(link.searchParams),'tuned'),tune)
  assert.equal(tuneUrl(link,defaults,'tuned'),'https://example.org/trampoline.html?arena=pamplona-2025&lab=1#practice')
  assert.deepEqual(readTune(new URLSearchParams('build=&layout=418&twist=NaN&carry=-4&fold=99')),
    {...defaults,layout:420,carry:0,fold:1.7})
})

test('Original follows Free Play tap timing on a second-bounce five-twist attempt',()=>{
  const events=[[0,'Space',1],[300,'ArrowRight',1],[450,'ArrowRight',0],[507,'KeyF',1]]
  for(let t=562;t<782;t+=22)events.push([t,'ArrowUp',1],[t+7,'ArrowUp',0])
  events.push([857,'KeyF',0])
  const plain=play(new PlayableSpring(settings,meter,clips),events,950)
  const original=play(create(null),events,950)
  const tuned=play(create(),events,950)
  assert.deepEqual(original.lastLanding,plain.lastLanding)
  for(const key of ['x','v','angle','yaw','count','peak','phase'])assert.equal(original[key],plain[key])
  const result=original.rows.find(e=>e.type==='miss'&&e.jump===2)
  assert.equal(result.jump,2)
  assert.equal(result.reason,'Rotation unfinished')
  near(result.flip,2.931,.001)
  assert.equal(result.twist,5)
  assert.ok(result.peakSpin>600)
  assert.equal(tuned.lastLanding.jump,2)
  assert.equal(tuned.lastLanding.reason,'Twist unfinished')
  assert.ok(tuned.lastLanding.twist<3&&tuned.lastLanding.flip<2)
  assert.ok(tuned.lastLanding.peak<result.peak)
  const timed=play(create(timing),events,950)
  assert.ok(timed.lastLanding.flip<2.6&&timed.lastLanding.twist<5)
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

test('Timing preserves the original shape impulses and opening at the power earned on the bed',()=>{
  // Compare at the same age in flight. Height build changes the clock
  // time of the second takeoff, but the old 100 ms fold is independent.
  function sample(tune,release){
    const g=play(create(tune),[[0,'Space',1],[285,'ArrowRight',1],[release,'ArrowRight',0],[release,'KeyF',1]],release+1)
    while(g.count<2&&g.total<3)g.step()
    assert.equal(g.count,2)
    const rates=[]
    for(let i=0;i<220;i++){
      if(i===50)g.press('KeyD')
      if(i===100)g.release('KeyD')
      if(i===150)g.release('KeyF')
      g.step()
      rates.push(g.spin)
    }
    return {rates,set:g.lastSet,lift:g.lift}
  }
  const original=sample(null,475),center=sample(timing,449)
  for(const offset of [-28,-16,0,16,28]){
    const {rates,set,lift}=sample(timing,449+offset)
    const power=setStrength(offset*.005,160)
    assert.equal(set.releaseMs,5*offset)
    near(set.timing,100*power,.01)
    near(lift,center.lift)
    for(let i=0;i<rates.length;i++)near(rates[i],original.rates[i]*lift*power,.00001)
  }
  assert.ok(Math.abs(center.rates[75])>Math.abs(center.rates[45]))
  near(center.rates[185]/center.rates[145],.2)
})

test('Timing logs the onset and speed of each wrap, including puck and linked taps',()=>{
  function twist(tap,key){
    const events=[[0,'Space',1],[1501,'ArrowRight',1],[1721,'ArrowRight',0],[1721,key,1]]
    for(const at of [tap,tap+20])events.push([at,'ArrowUp',1],[at+6,'ArrowUp',0])
    const g=play(create(timing),events,tap+42)
    const [row,...rest]=g.rows.filter(r=>r.type==='twist')
    assert.deepEqual(rest,[])
    assert.equal(row.jump,5)
    assert.equal(row.prepMs,100)
    assert.equal(row.at,tap+20)
    const takeoff=g.rows.find(r=>r.type==='takeoff'&&r.jump===row.jump)
    assert.equal(row.startMs,(row.at-takeoff.at)*5)
    const before=g.twist
    g.step()
    near((g.twist-before)/g.stepSize,row.turnsPerSecond,.006)
    assert.deepEqual({...g.lastTwist,type:'twist',at:row.at},row)
    return row
  }
  const up=twist(1798,'KeyF'),down=twist(2038,'KeyF'),puck=twist(1798,'KeyA')
  assert.ok(down.startMs>up.startMs)
  assert.equal(up.shape,'straight')
  assert.equal(puck.shape,'puck')
  for(const key of ['KeyS','KeyD']){
    const opened=twist(1798,key)
    assert.equal(opened.shape,'straight')
    near(opened.turnsPerSecond,up.turnsPerSecond)
  }
  near(up.turnsPerSecond,down.turnsPerSecond)
  near(up.turnsPerSecond,3.99,.01)
  near(puck.turnsPerSecond,.86*up.turnsPerSecond,.01)
})

test('Timing records separate starts when a twist interrupts a fold and another follows later',()=>{
  const g=play(create(timing),[
    [0,'Space',1],[1501,'ArrowRight',1],[1721,'ArrowRight',0],[1721,'KeyF',1],
    [1763,'ArrowUp',1],[1769,'ArrowUp',0],[1960,'ArrowUp',1],[1966,'ArrowUp',0]
  ],2050)
  const launch=g.rows.find(e=>e.type==='takeoff'&&e.jump===5)
  const taps=g.rows.filter(e=>e.type==='input'&&e.key==='ArrowUp'&&e.down)
  const turns=g.rows.filter(e=>e.type==='twist')
  assert.equal(turns.length,2)
  for(const [i,turn] of turns.entries()){
    assert.equal(turn.startMs,(taps[i].at-launch.at)*5+turn.prepMs)
    // The pose can finish between ticks. The log row belongs to the
    // first simulation tick that sees the turn in progress.
    const sampled=(turn.at-launch.at)*5
    assert.ok(sampled>=turn.startMs&&sampled-turn.startMs<=5)
  }
  assert.deepEqual(turns.map(r=>r.prepMs),[100,100])
  assert.equal(turns[0].turnsPerSecond,turns[1].turnsPerSecond)
  assert.equal(g.lastTwist.startMs,turns[1].startMs)
})

test('Timing keeps the same double straight when a twist tap crosses the last layout tick',()=>{
  const results=[1766,1767].map(tap=>{
    const g=play(create(timing),[
      [0,'Space',1],[1501,'ArrowRight',1],[1721,'ArrowRight',0],[1721,'KeyF',1],
      [tap,'ArrowUp',1],[1775,'ArrowUp',0],[1788,'ArrowUp',1],[1797,'ArrowUp',0],[2118,'KeyF',0]
    ],2210)
    const landing=footfall(g,5)
    assert.equal(landing?.to,'feet')
    near(landing.flip,2,.025)
    assert.equal(landing.twist,1)
    assert.equal(g.lastSet.timing,100)
    const turns=g.rows.filter(r=>r.type==='twist')
    assert.equal(turns.length,1)
    assert.equal(turns[0].prepMs,100)
    near(turns[0].turnsPerSecond,3.99,.01)
    return {landing,turn:turns[0]}
  })
  const [a,b]=results
  assert.equal(b.turn.startMs-a.turn.startMs,5)
  near(a.landing.flip*360,b.landing.flip*360,2)
})

test('Timing keeps flip speed continuous across a fold, kick-out and return from a twist',()=>{
  function sample(key,move,after){
    const g=play(create(timing),[[0,'Space',1],[285,'ArrowLeft',1],[449,'ArrowLeft',0]],520)
    assert.equal(g.count,2)
    g.press(key)
    if(move==='open'){
      play(g,[],65)
      g.release(key)
    }else if(move==='recover'){
      g.press('ArrowUp')
      g.release('ArrowUp')
      for(let i=0;i<90&&g.turns.length;i++)g.step()
      assert.equal(g.twist,.5)
    }
    play(g,[],after)
    g.press('ArrowUp')
    g.release('ArrowUp')
    play(g,[],125-after)
    assert.ok(g.kicks<=3)
    return {angle:g.angle,spin:g.spin,turn:g.lastTwist}
  }
  for(const key of ['KeyF','KeyD','KeyS'])for(const move of ['fold','open','recover']){
    const a=sample(key,move,19),b=sample(key,move,20)
    near(a.angle,b.angle,.06)
    near(a.spin,b.spin,.08)
    assert.ok(b.turn.startMs>=a.turn.startMs&&b.turn.startMs-a.turn.startMs<=10)
    assert.equal(b.turn.turnsPerSecond,a.turn.turnsPerSecond)
  }
})

test('Timing restores a separate twist impulse gradually and respects the three kick limit',()=>{
  const rates=[0,50,100,150,200].map(holdMs=>{
    const g=play(create(timing),[[0,'Space',1],[285,'ArrowLeft',1],[449,'ArrowLeft',0]],520)
    g.press('KeyF')
    play(g,[],20+holdMs/5)
    g.press('ArrowUp')
    g.release('ArrowUp')
    play(g,[],21)
    const rate=g.spin
    play(g,[[56,'KeyD',1],[78,'KeyS',1]],100)
    assert.equal(g.kicks,3)
    return rate
  })
  for(let i=1;i<rates.length;i++)assert.ok(rates[i]>rates[i-1])
  near(rates[2],(rates[0]+rates[4])/2)
})

test('Timing keeps the connected triple pike half-out to quad after building height',()=>{
  const events=[[0,'Space',1],[1501,'ArrowRight',1],[1721,'ArrowRight',0],[1721,'KeyD',1],
    [1950,'ArrowRight',1],[2027,'KeyD',0],[2027,'ArrowUp',1],[2036,'ArrowUp',0],
    [2173,'ArrowRight',0],[2173,'KeyS',1],[2584,'KeyS',0]]
  const g=play(create(timing),events,2640)
  const pike=footfall(g,5),tuck=footfall(g,6)
  assert.deepEqual([pike.shape,pike.twist,pike.to,tuck.direction,tuck.shape,tuck.to],
    ['pike',.5,'feet','back','tuck','feet'])
  near(pike.flip,3,.02)
  near(tuck.flip,4,.02)
  const [a,b]=g.rows.filter(r=>r.type==='set')
  assert.equal(a.carry,0)
  assert.ok(b.carry>0&&b.carry<=timing.carry)
  const back=play(create(timing),events.map(([t,k,d])=>[t,t>=1950&&k==='ArrowRight'?'ArrowLeft':k,d]),2250)
  near(back.lastSet.carry,-b.carry)
})

const straight=flightTune(straightDefaults,'straight')
// Release on the second low point. After the arming tick each step
// of arrow hold earns one percent. Toe-off is tick 507.
function layout(charge,key='KeyF',arrow='ArrowRight'){
  return [[0,'Space',1],[475-charge,arrow,1],[476,arrow,0],[476,key,1]]
}

test('the straight trial scales only the layout bonus below the chosen arrow charge',()=>{
  for(const charge of [0,1,25,50,59,60,100]){
    const keys=layout(charge)
    const original=play(create(null),keys,526)
    const trial=play(create(straight),keys,526)
    assert.equal(trial.takeoffSpeed,original.takeoffSpeed)
    if(!charge){
      assert.equal(trial.lastStraight,null)
      assert.equal(trial.spin,original.spin)
      continue
    }
    const sample=trial.lastStraight
    assert.equal(sample.charge,charge)
    assert.deepEqual(sample,original.lastStraight)
    const deg=g=>Math.round(Math.abs(g.spin)*180/Math.PI)
    assert.deepEqual(straightRates(sample,straight),[deg(original),deg(trial)])
    near(trial.spin,sample.base+sample.bonus*Math.min(1,charge/60),.0001)
    if(charge>=60)assert.equal(trial.spin,original.spin)
    if(charge===1)assert.deepEqual([deg(original),deg(trial)],[264,7])
    if(charge===50)assert.deepEqual([deg(original),deg(trial)],[407,363])
  }
})

test('a half-charge layout can land a single with the same opening that overrotates in Free Play',()=>{
  const keys=[...layout(50),[507+760/5,'KeyF',0]]
  const original=play(create(null),keys,930)
  const trial=play(create(straight),keys,930)
  assert.equal(original.lastLanding.reason,'Rotation unfinished')
  near(original.lastLanding.flip*360,404,1)
  const single=footfall(trial,2)
  assert.equal(single.to,'feet')
  assert.equal(single.twist,0)
  near(single.flip*360,359,1)
})

test('the straight speed slider leaves the bed, direct pike, tuck and twist alone',()=>{
  const lower=flightTune({fullAt:0,straightSpeed:97},'straight')
  for(const key of ['KeyD','KeyS','ArrowUp','KeyF']){
    const events=layout(100,key,'ArrowLeft')
    const trial=play(create(lower),events,707)
    const normal=play(new PlayableSpring(settings,meter,clips),events,707)
    for(const k of ['count','t','v','h','takeoffSpeed','twist','yaw'])assert.equal(trial[k],normal[k])
    if(key==='KeyF'){
      near(trial.spin/normal.spin,.97,.00001)
      near(trial.spin*180/Math.PI,535,.02)
    }else{
      assert.equal(trial.lastStraight,null)
      assert.equal(trial.spin,normal.spin)
      assert.equal(trial.angle,normal.angle)
    }
  }
})

test('a late arrow and a layout on the same tick keep the entire arrow impulse',()=>{
  const events=[[0,'Space',1],[474,'ArrowLeft',1],[506,'KeyF',1],[525,'ArrowLeft',0]]
  const sample=play(create(straight),events,527)
  const ref=play(create(null),events,527)
  assert.equal(sample.lastStraight.charge,50)
  assert.deepEqual(sample.lastStraight,ref.lastStraight)
  assert.equal(sample.kicks,1)
  const {base,bonus}=sample.lastStraight
  near(sample.spin,base+bonus*50/60,.0001)
})

test('opening and pressing layout again keeps the usual discount on the second boost',()=>{
  const keys=[...layout(30),[550,'KeyF',0],[590,'KeyF',1]]
  const first=play(create(straight),keys,530)
  const second=play(create(straight),keys,610)
  near(second.lastStraight.bonus,first.lastStraight.bonus*4/9)
  near(second.spin,second.lastStraight.base+second.lastStraight.bonus/2,.0001)
  assert.equal(second.kicks,2)
  assert.equal(second.rows.filter(row=>row.type==='layout').length,2)
  const fixed=play(create({...straight,fullAt:0}),keys,650)
  const plain=play(new PlayableSpring(settings,meter,clips),keys,650)
  for(const k of ['angle','spin','x','v','h'])assert.equal(fixed[k],plain[k])
})

test('straight comparisons round trip apart from Tuned and latch at takeoff',()=>{
  const href='https://example.org/trampoline.html?arena=pamplona-2025'
  const settings=readTune(new URLSearchParams('fullAt=0&straightSpeed=97&build=0'),straightControls)
  const link=new URL(tuneUrl(href,settings,'original'))
  assert.equal(link.searchParams.get('lab'),'straight')
  assert.equal(link.searchParams.get('model'),'original')
  assert.deepEqual(readTune(link.searchParams,straightControls),{fullAt:0,straightSpeed:97})
  assert.equal(tuneUrl(link,straightDefaults,'straight'),href+'&lab=straight')
  const next=flightTune(settings,'straight')
  const g=play(create(straight),layout(50),510)
  g.nextTune=next
  play(g,[],20)
  near(Math.abs(g.spin)*180/Math.PI,363,.1)
  const [info,...rows]=labLog(g).trim().split('\n').map(JSON.parse)
  assert.deepEqual(rows.find(row=>row.type==='takeoff'&&row.jump===2).tune,straight)
  assert.deepEqual(info.nextTune,next)
  assert.deepEqual(rows.find(row=>row.type==='layout'),{
    type:'layout',at:526,jump:2,charge:50,originalDegPerSec:407,trialDegPerSec:363
  })
  g.reset()
  assert.equal(g.lastStraight,null)
  play(g,layout(100),707)
  near(Math.abs(g.spin)*180/Math.PI,535,.02)
})
