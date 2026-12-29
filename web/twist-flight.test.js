import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {bodyMeter,poses} from './flight.js'
import {createPracticeFlight} from './practice-mode.js'
import {springFrame} from './visuals/spring-frame.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const together=n=>Array.from({length:n*2},(_,i)=>100+i*100)
const separate=[100,200,710,810,1330,1430]
const speed=g=>Math.round(Math.abs(g.spin)*180/Math.PI)

// Inputs from the timing chart. Release the arrow at the bottom of the
// bed. Flight times start on the first airborne tick, in simulation ms.
const lowPoint={2:476,4:1332,5:1783}
function fly({jump=4,charge=100,arrow='ArrowRight',shape='KeyF',taps=[],open=1860,act}={}){
  const g=createPracticeFlight(meter,clips)
  g.press('Space')
  for(let i=0;i<3000&&g.count<jump;i++,g.step()){
    if(g.count!==jump-1)continue
    if(i===lowPoint[jump]-charge-1)g.press(arrow)
    if(g.stage==='rebound'&&g.hand){
      assert.equal(Math.round(g.charge*100),charge)
      g.release(arrow)
      if(shape)g.press(shape)
    }
  }
  assert.equal(g.count,jump)
  const trace=[],fulls=[]
  for(let ms=0;ms<3000&&g.phase==='air';ms+=5,g.step()){
    trace.push([g.angle,g.spin,g.twist,g.yaw,g.airY])
    if(g.twist>=fulls.length+1)fulls.push(ms)
    if(shape&&ms===open)g.release(shape)
    if(taps.includes(ms-40))g.release('ArrowUp')
    if(taps.includes(ms))g.press('ArrowUp')
    act?.(g,ms)
  }
  const result=g.pendingLanding??g.lastLanding
  assert.equal(result.jump,jump)
  return {g,trace,fulls,result}
}

test('at equal height a slower flip leaves more time after the fifth twist',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const run=(charge,open)=>fly({jump:5,charge,arrow,taps:together(5),open})
    // Start the single directly in a twist, without the extra F impulse.
    const single=fly({jump:5,arrow,charge:25,shape:null,taps:together(5)})
    const double=run(40,1855),fastDouble=run(65,1675),triple=run(100,1885)
    for(const {result} of [double,fastDouble,triple])assert.equal(result.peak,single.result.peak)
    for(const [count,{result}] of [[1,single],[2,double]]){
      assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-count)<.01)
      assert.equal(result.twist,5)
    }
    assert.deepEqual(single.fulls,[465,740,1025,1320,1625])
    assert.deepEqual(double.fulls,[530,870,1215,1575,1940])
    assert.ok([365,370].includes(single.trace.length*5-single.fulls[4]))
    assert.ok([20,25].includes(double.trace.length*5-double.fulls[4]))
    assert.equal(fastDouble.result.reason,'Twist unfinished')
    assert.equal(triple.result.reason,'Twist unfinished')
    assert.ok(Math.abs(fastDouble.result.twist-4.885)<.01)
    assert.ok(Math.abs(triple.result.twist-4.227)<.01)
  }
})

test('arm timing changes the wrap without changing the time for a full turn',()=>{
  for(const [taps,pull] of [[[300],false],[[300,400],true],[[300,465],false],[[300,400,570],true]]){
    let peak=0,elbow=0
    const {result,fulls}=fly({taps,act(g){
      if(!g.twisting)return
      const pose=springFrame(g).pose
      peak=Math.max(peak,g.armFold)
      elbow=Math.max(elbow,pose.elbow)
    }})
    assert.equal(result.twist,taps.length/2)
    assert.ok(pull?peak>.98&&elbow>120:peak===0&&elbow<10)
    if(taps.length===2)assert.deepEqual(fulls,[805])
  }
})

test('bed taps keep their actual spacing for the arms when queued for toe-off',()=>{
  for(const [gap,fold] of [[10,1],[28,0]]){
    const g=createPracticeFlight(meter,clips)
    g.press('Space')
    for(let i=0;i<1000&&(!g.count||g.phase!=='bed');i++)g.step()
    const tap=()=>{g.press('ArrowUp');g.release('ArrowUp')}
    tap()
    for(let i=0;i<gap;i++)g.step()
    assert.equal(g.phase,'bed')
    tap()
    for(let i=0;i<200&&g.phase==='bed';i++)g.step()
    assert.equal(g.turns[0].armReach.to,fold)
    assert.equal(g.twistGoal,1)
  }
})

test('a full per flip earns three brief boosts, queuing the same three fulls earns one',()=>{
  const peaks=[]
  const split=fly({taps:separate,act(g,ms){
    if([95,200,550,810,1200,1430,1800].includes(ms))peaks.push(speed(g))
  }})
  assert.deepEqual(peaks,[552,585,552,585,552,585,551])
  assert.deepEqual(split.fulls,[605,1225,1855])
  assert.equal(split.result.twist,3)
  assert.equal(split.result.to,'feet')
  assert.ok(split.result.ok)
  assert.equal(Math.round(split.result.flip*360),1072)
  const linked=fly({taps:together(3)})
  assert.deepEqual(linked.fulls,[605,1015,1440])
  assert.equal(linked.result.reason,'Rotation unfinished')
  assert.equal(Math.round(linked.result.flip*360),1058)
})

test('a full-charge straight triple on bounce two runs out of airtime before five twists',()=>{
  for(const [first,gap,open,twist] of [[150,140,1720,3.879],[215,100,1700,3.729]]){
    const taps=Array.from({length:10},(_,i)=>first+i*gap)
    const {result}=fly({jump:2,taps,open})
    assert.equal(result.reason,'Twist unfinished')
    assert.ok(Math.abs(result.twist-twist)<.001)
  }
})

test('a higher straight triple can finish four twists, a fifth or sixth runs out of time',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const {result,fulls}=fly({jump:5,arrow,taps:together(4),open:1885})
    assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-3)<.02)
    assert.equal(result.twist,4)
    assert.deepEqual(fulls,[605,1015,1440,1870])
  }
  for(const count of [5,6]){
    const {result,trace}=fly({taps:together(count)})
    assert.equal(result.reason,'Twist unfinished')
    assert.ok(Math.abs(result.twist-4.153)<.001)
    assert.ok(trace.every((s,i)=>!i||s[2]>=trace[i-1][2]&&s[2]-trace[i-1][2]<.02))
  }
})

test('releasing F during linked twists keeps the flip moving until the last twist opens',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const run=(open,act)=>fly({arrow,taps:together(3),open,act})
    const held=run(1885)
    const last=held.fulls.at(-1)
    assert.equal(last,1440)
    for(const open of [150,240,1000,last-5]){
      const {trace}=run(open)
      const end=(last+100)/5
      assert.deepEqual(trace.slice(0,end),held.trace.slice(0,end))
      assert.ok(Math.abs(trace[end][1]/held.trace[end][1]-.2)<.0001)
      assert.ok(Math.abs(trace[1700/5][1]/held.trace[1700/5][1]-.2)<.0001)
    }
    const reheld=run(240,(g,ms)=>{if(ms===640)g.press('KeyF')})
    assert.deepEqual(reheld.trace.slice(0,1800/5),held.trace.slice(0,1800/5))
  }
})

test('opening between wraps changes flip speed without resetting the twist pace',()=>{
  const rates=[]
  for(const open of [240,1885]){
    const {fulls}=fly({jump:5,taps:[100,200,980,1080],open,act(g,ms){
      if(ms===980)rates.push(speed(g))
    }})
    assert.deepEqual(fulls,[605,1495])
  }
  assert.deepEqual(rates,[110,552])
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

test('quarter and half taps from layout turn continuously',()=>{
  let pose
  const {trace,result}=fly({jump:5,act(g,ms){
    if(ms===300)g.press('ArrowUp',.25)
    if(ms===400)g.press('ArrowUp',.5)
    if(ms===340||ms===440)g.release('ArrowUp')
    if(ms===425)pose=g.twistShape
  }})
  assert.equal(pose,'straight')
  assert.equal(result.twist,.75)
  for(let i=1;i<trace.length;i++)assert.ok(trace[i][2]>=trace[i-1][2]-1e-9)
})

test('holding F and adding D builds pike speed smoothly across the first layout',()=>{
  const run=(delay,arrow='ArrowRight')=>fly({arrow,jump:5,taps:[1205,1305,1405],act(g,ms){
    if(ms===delay)g.press('KeyD')
    if(ms===1445)g.release('KeyD')
  }}).trace
  const rate=trace=>Math.abs(trace[300/5][1])*180/Math.PI
  const angle=trace=>Math.abs(trace[1205/5][0])*180/Math.PI
  const direct=run(0),full=run(95)
  assert.equal(Math.round(rate(direct)),645)
  assert.equal(Math.round(rate(full)),709)
  let previous=direct
  for(let ms=5;ms<=95;ms+=5){
    const next=run(ms)
    assert.ok(rate(next)>rate(previous)&&rate(next)-rate(previous)<5.2)
    assert.ok(Math.abs(angle(next)-angle(previous))<5)
    previous=next
  }
  assert.equal(Math.round(rate(run(50,'ArrowLeft'))),679)
  assert.ok(angle(run(150))<angle(full))
})

const flipRate=([,spin])=>Math.abs(spin)*180/Math.PI

test('even the lightest charged layout keeps turning through repeated wraps',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const {trace}=fly({jump:5,arrow,charge:1,open:150,taps:[100,525,950,1375,1800]})
    const direction=Math.sign(trace[95/5][1])
    for(let i=650/5;i<=1900/5;i++)assert.ok((trace[i][0]-trace[i-1][0])*direction>0)
    const degrees=(trace[1700/5][0]-trace[700/5][0])*direction*180/Math.PI
    assert.ok(Math.abs(degrees-Math.abs(trace[95/5][1])*180/Math.PI*.2)<.1)
  }
})

test('F → FD → three taps → F carries a pike Rudy out through the opening',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const run=open=>fly({jump:5,arrow,taps:[805,905,1005],open,act(g,ms){
      if(ms===50)g.press('KeyD')
      if(ms===1045)g.release('KeyD')
    }})
    const {trace,result}=run(1830)
    assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-3)<.01)
    assert.equal(result.twist,1.5)
    assert.deepEqual([805,1005,1500,1800].map(ms=>Math.round(flipRate(trace[ms/5]))),[679,543,435,435])
    for(let i=805/5;i<=1825/5;i++)assert.ok(Math.abs(flipRate(trace[i])-flipRate(trace[i-1]))<12)
    // Releasing F one tick later during the return to layout shifts
    // the opening by one tick without changing the final speed fraction.
    const a=run(1390).trace,b=run(1395).trace
    const end=1950/5
    const extra=Math.abs(a[end][0]-b[end][0])*180/Math.PI
    const expected=(flipRate(a[1450/5])-flipRate(a[end]))*.005
    assert.ok(Math.abs(extra-expected)<.001)
    assert.ok(Math.abs(flipRate(a[end])-flipRate(b[end]))<.01)
    for(const frames of [a,b])
      assert.ok(Math.abs(flipRate(frames[end])/flipRate(frames[1450/5])-.2)<.001)
  }
})

test('F held through tuck and pike gives the same rudy timing and gradual flip reduction',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const run=(key,releaseFirst)=>fly({jump:5,arrow,taps:[700,800],open:1770,act(g,ms){
      if(ms===50)g.press(key)
      if(ms===600){
        if(releaseFirst)g.release(key)
        g.press('ArrowUp')
      }
      if(ms===640)g.release('ArrowUp')
      if(ms===840&&!releaseFirst)g.release(key)
    }})
    const pike=run('KeyD',false).trace
    for(const releaseFirst of [true,false]){
      const {trace,result}=run('KeyS',releaseFirst)
      assert.equal(result.twistShape,'straight')
      assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-3)<.03)
      assert.equal(result.twist,1.5)
      assert.equal(trace.findIndex(s=>s[2]===1.5)*5,1090)
      const ratio=(frames,i)=>flipRate(frames[i])/flipRate(frames[120])
      for(let i=600/5;i<=1950/5;i++){
        assert.equal(trace[i][2],pike[i][2])
        assert.ok(Math.abs(ratio(trace,i)-ratio(pike,i))<.0001)
      }
      assert.deepEqual([600,700,750,800].map(ms=>Math.round(flipRate(trace[ms/5]))),[726,726,653,581])
    }
  }
})

test('tapping after a completed tuck opening uses ordinary layout timing',()=>{
  const options={jump:5,taps:[600,700,800],act(g,ms){
    if(ms===50)g.press('KeyS')
    if(ms===500)g.release('KeyS')
  }}
  const {trace}=fly(options)
  assert.equal(trace.findIndex(s=>s[2]===1.5)*5,1310)
})
