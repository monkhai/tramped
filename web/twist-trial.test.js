import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {bodyMeter,poses} from './flight.js'
import {strongHeightRun} from './spring-demo.js'
import {PlayableSpring,springFrame} from './visuals/spring-frame.js'
import {ChartTwistTrial,CoastTrial,TakeoffTrial,TwistTrial} from './twist-trial.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const together=n=>Array.from({length:n*2},(_,i)=>100+i*100)
const separate=[100,200,710,810,1330,1430]
const speed=g=>Math.round(Math.abs(g.spin)*180/Math.PI)

// Inputs from the timing chart. Release the arrow at the bottom of the
// bed. Flight times start on the first airborne tick, in simulation ms.
const lowPoint={2:476,4:1332,5:1783}
function fly({Game=TwistTrial,jump=4,charge=100,arrow='ArrowRight',shape='KeyF',taps=[],open=1860,brakeMs,flipCarry,act}={}){
  const g=new Game({...strongHeightRun.settings,legacyPuck:true},meter,clips)
  if(brakeMs!==undefined)g.settings.brakeMs=brakeMs
  if(flipCarry!==undefined)g.settings.flipCarry=flipCarry
  g.press('Space')
  for(let i=0;i<3000&&g.count<jump;i++,g.step()){
    if(g.count!==jump-1)continue
    if(i===lowPoint[jump]-charge-1)g.press(arrow)
    if(g.stage==='rebound'&&g.hand){
      assert.equal(Math.round(g.charge*100),charge)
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

test('at equal height a slower flip leaves more time after the fifth twist',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const run=(charge,open)=>fly({jump:5,charge,arrow,taps:together(5),open})
    const single=run(10,1040),double=run(40,1855),fastDouble=run(50,1675),triple=run(100,1885)
    for(const {result} of [double,fastDouble,triple])assert.equal(result.peak,single.result.peak)
    for(const [count,{result}] of [[1,single],[2,double]]){
      assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-count)<.01)
      assert.equal(result.twist,5)
    }
    assert.deepEqual(single.fulls,[505,815,1135,1465,1805])
    assert.deepEqual(double.fulls,[530,870,1215,1575,1940])
    assert.equal(single.trace.length*5-single.fulls[4],185)
    assert.ok([20,25].includes(double.trace.length*5-double.fulls[4]))
    assert.equal(fastDouble.result.reason,'Twist unfinished')
    assert.equal(triple.result.reason,'Twist unfinished')
    assert.ok(Math.abs(fastDouble.result.twist-4.91)<.01)
    assert.ok(Math.abs(triple.result.twist-4.23)<.01)
  }
})

test('layout uses Free Play arm timing and puck half twists always pull in during the trial',()=>{
  for(const shape of ['KeyF','KeyA']){
    for(const [taps,pull] of [[[300],false],[[300,400],true],[[300,465],false],[[300,400,570],true]]){
      for(const Game of [PlayableSpring,CoastTrial]){
        let peak=0,elbow=0
        const {result,fulls}=fly({Game,shape,taps,act(g){
          if(!g.twisting)return
          const pose=springFrame(g).pose
          peak=Math.max(peak,g.armFold)
          elbow=Math.max(elbow,pose.elbow)
        }})
        assert.equal(result.twist,taps.length/2)
        const bent=pull||Game===CoastTrial&&shape==='KeyA'
        assert.ok(bent?peak>.98&&elbow>120:peak===0&&elbow<10)
        // Both spacings complete the same turn on the trial clock.
        if(Game===CoastTrial&&shape==='KeyF'&&taps.length===2)assert.deepEqual(fulls,[805])
      }
    }
  }
})

test('A holds puck before and after a twist, with bent arms only for halves',()=>{
  for(const amounts of [[.5],[.25],[.25,.25],[.5,.25],[.25,.5]]){
    let elbow=poses.straight.elbow,peak=0
    const {result}=fly({Game:CoastTrial,shape:'KeyA',act(g,ms){
      if(ms===300||ms===400&&amounts.length>1)g.press('ArrowUp',amounts[(ms-300)/100])
      if(ms===340||ms===440)g.release('ArrowUp')
      if(ms<285||ms>850)return
      const pose=springFrame(g).pose
      assert.equal(pose.hip,poses.puck.hip)
      assert.ok(Math.abs(pose.elbow-elbow)<12)
      elbow=pose.elbow
      if(!g.turns.length||g.turns[0].straightArms)assert.equal(g.pose.elbow,poses.straight.elbow)
      if(g.twisting)peak=Math.max(peak,elbow)
    }})
    assert.equal(result.twist,amounts.reduce((a,b)=>a+b))
    assert.equal(result.twistShape,'puck')
    assert.equal(peak>120,amounts.includes(.5))
  }
})

test('A switches a moving twist between puck and layout without changing the twist clock',()=>{
  for(const key of ['KeyS','KeyD','KeyA','KeyF']){
    const taps=key==='KeyF'?[300,460,620,780,940,1100]:[300,400,500,600,700,800]
    let previous
    const run=change=>fly({Game:CoastTrial,jump:5,taps,act(g,ms){
      if(ms===50&&key!=='KeyF')g.press(key)
      if(!change)return
      if([510,630,755,900].includes(ms)){
        if(g.keys.has('KeyA'))g.release('KeyA')
        else g.press('KeyA')
      }
      if(ms<475||ms>1020)return
      const pose=springFrame(g).pose
      if([485,620,745,870,1020].includes(ms)){
        const folded=g.keys.has('KeyA')
        assert.equal(g.twistShape,folded?'puck':'straight')
        assert.equal(pose.hip,folded?poses.puck.hip:poses.straight.hip)
        if(key==='KeyF')assert.equal(pose.elbow>120,folded)
      }
      if(previous){
        assert.ok(g.twist>previous.twist)
        assert.ok(Math.abs(pose.hip-previous.hip)<6)
        assert.ok(Math.abs(pose.shoulder-previous.shoulder)<5)
      }
      previous={twist:g.twist,hip:pose.hip,shoulder:pose.shoulder}
    }})
    const baseline=run(false),changed=run(true)
    assert.equal(changed.result.twist,3)
    assert.deepEqual(changed.fulls,baseline.fulls)
    for(let i=0;i<=changed.fulls.at(-1)/5;i++)assert.equal(changed.trace[i][2],baseline.trace[i][2])
  }
})

test('bed taps keep their actual spacing for the arms when queued for toe-off',()=>{
  for(const [gap,fold] of [[10,1],[28,0]]){
    const g=new CoastTrial(strongHeightRun.settings,meter,clips)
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

test('the earlier chart still plays the same linked and separate twists',()=>{
  const run=taps=>fly({Game:ChartTwistTrial,taps})
  const split=run([100,200,710,810,1320,1420])
  assert.deepEqual(split.fulls,[460,1090,1840])
  assert.ok(split.result.ok&&split.result.to==='feet')
  assert.deepEqual(run(together(4)).fulls,[460,735,1155,1730])
  assert.ok(Math.abs(run(together(6)).result.twist-4.303)<.001)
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

// Use the fixed-rate clock from the original chart with today's shape keys.
class FixedRateSpring extends PlayableSpring {
  get usesCadenceTwist(){return false}
}

test('the original five-twist triple on bounce two runs out of airtime in the trial',()=>{
  const inputs={jump:2,taps:together(5).map(t=>t+115),open:1700}
  const original=fly({...inputs,Game:FixedRateSpring}).result
  assert.ok(original.ok&&original.to==='feet'&&Math.round(original.flip)===3)
  assert.equal(original.twist,5)
  const trial=fly(inputs).result
  assert.equal(trial.reason,'Twist unfinished')
  assert.ok(Math.abs(trial.twist-3.741)<.001)
  assert.equal(trial.peak,original.peak)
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

test('plain shapes match Free Play and folded twists keep the pre-cadence timing',()=>{
  for(const options of [{},{shape:'KeyD'},{shape:'KeyD',open:1330,taps:[1330]},
    {shape:'KeyA',taps:together(3)},{shape:'KeyS'}]){
    const original=fly({...options,Game:options.taps?FixedRateSpring:PlayableSpring})
    const trial=fly(options)
    assert.deepEqual(trial.trace,original.trace)
    assert.deepEqual(trial.result,original.result)
  }
})

test('the twist trial accepts quarter and half taps with either layout or the puck key',()=>{
  for(const shape of ['KeyF','KeyA']){
    let pose
    const {trace,result}=fly({jump:5,Game:CoastTrial,shape,act(g,ms){
      if(ms===300)g.press('ArrowUp',.25)
      if(ms===400)g.press('ArrowUp',.5)
      if(ms===340||ms===440)g.release('ArrowUp')
      if(ms===425)pose=g.twistShape
    }})
    assert.equal(pose,shape==='KeyF'?'straight':'puck')
    assert.equal(result.twist,.75)
    for(let i=1;i<trace.length;i++)assert.ok(trace[i][2]>=trace[i-1][2]-1e-9)
  }
})

test('holding F and adding D builds pike speed smoothly across the first layout',()=>{
  const run=(delay,Game=TakeoffTrial,arrow='ArrowRight')=>fly({Game,arrow,jump:5,taps:[1205,1305,1405],act(g,ms){
    if(ms===delay)g.press('KeyD')
    if(ms===1445)g.release('KeyD')
  }}).trace
  const rate=trace=>Math.abs(trace[300/5][1])*180/Math.PI
  const angle=trace=>Math.abs(trace[1205/5][0])*180/Math.PI
  const direct=run(0),full=run(95)
  assert.deepEqual(direct,run(0,TwistTrial))
  assert.deepEqual(full,run(95,TwistTrial))
  assert.equal(Math.round(rate(direct)),645)
  assert.equal(Math.round(rate(full)),709)
  let previous=direct
  for(let ms=5;ms<=95;ms+=5){
    const next=run(ms)
    assert.ok(rate(next)>rate(previous)&&rate(next)-rate(previous)<5.2)
    assert.ok(Math.abs(angle(next)-angle(previous))<5)
    previous=next
  }
  assert.equal(Math.round(rate(run(50,TakeoffTrial,'ArrowLeft'))),679)
  assert.ok(angle(run(150))<angle(full))
})

test('the takeoff trial leaves the earlier curve, later folds and other shapes alone',()=>{
  for(const setup of [{shape:'KeyD'},{shape:'KeyS'},{taps:separate},
    {act(g,ms){if(ms===50)g.press('KeyS')}},
    {act(g,ms){if(ms===150)g.press('KeyD')}}]){
    const a=fly(setup),b=fly({...setup,Game:TakeoffTrial})
    assert.deepEqual(b.trace,a.trace)
    assert.deepEqual(b.result,a.result)
  }
})

const flipRate=([,spin])=>Math.abs(spin)*180/Math.PI

test('400 ms and 5% reproduce the earlier braking across five separate half twists',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const options={jump:5,arrow,open:150,taps:[100,525,950,1375,1800]}
    const {trace}=fly({...options,Game:CoastTrial,brakeMs:400,flipCarry:5})
    const old=fly({...options,Game:TakeoffTrial}).trace
    assert.ok(flipRate(old[1900/5])<3)
    const base=flipRate(trace[95/5])
    for(let ms=250;ms<=1900;ms+=5){
      const i=ms/5,rate=flipRate(trace[i])
      assert.equal(trace[i][2],old[i][2])
      assert.equal(Math.sign(trace[i][1]),Math.sign(trace[19][1]))
      assert.ok(rate<=flipRate(trace[i-1]))
      assert.ok(rate/base>.0499)
      if(ms>=650)assert.ok(Math.abs(rate/base-.05)<.0001)
    }
    // Most braking is over by 200 ms, then a gentle tail leads into the coast.
    assert.deepEqual([250,350,450,550,650,1900].map(ms=>Math.round(flipRate(trace[ms/5]))),
      [585,335,69,41,28,28])
  }
})

test('brake time changes the slowdown after opening and leaves the twist clock alone',()=>{
  const run=brakeMs=>fly({Game:CoastTrial,jump:5,open:150,taps:[100,525,950,1375,1800],brakeMs}).trace
  const current=run()
  assert.deepEqual(current,run(150))
  assert.deepEqual([250,300,325,350,375,400].map(ms=>Math.round(flipRate(current[ms/5]))),
    [585,198,50,29,13,7])
  for(const duration of [0,5,75,150,400]){
    const trace=run(duration)
    assert.deepEqual(trace.slice(0,250/5),current.slice(0,250/5))
    const target=flipRate(trace[95/5])*.0125
    for(let ms=250;ms<=1900;ms+=5){
      const i=ms/5,rate=flipRate(trace[i])
      assert.equal(trace[i][2],current[i][2])
      assert.ok(rate<=flipRate(trace[i-1]))
      if(ms>=250+duration)assert.ok(Math.abs(rate-target)<.1)
      else assert.ok(rate>target)
    }
  }
})

test('zero brake time applies carry once at full opening, including a zero target',()=>{
  for(const percent of [0,20]){
    const {trace}=fly({Game:CoastTrial,brakeMs:0,jump:5,taps:[100,200],open:1250,flipCarry:percent})
    assert.equal(Math.round(flipRate(trace[1345/5])),551)
    assert.equal(Math.round(flipRate(trace[1350/5])),percent===0?0:110)
    assert.equal(Math.round(flipRate(trace[1750/5])),percent===0?0:110)
    if(!percent)assert.equal(trace[1350/5][0],trace[1750/5][0])
  }
})

test('flip carry changes the end speed without changing the wrap or its twist timing',()=>{
  const run=flipCarry=>fly({Game:CoastTrial,jump:5,open:150,taps:[100,525,950,1375,1800],flipCarry}).trace
  const original=run()
  assert.deepEqual(run(1.25),original)
  for(const percent of [0,.25,.5,1.25,2.5,5,12,24,25]){
    const trace=run(percent)
    assert.deepEqual(trace.slice(0,250/5+1),original.slice(0,250/5+1))
    const target=flipRate(trace[95/5])*percent/100
    for(let i=250/5;i<=1900/5;i++){
      assert.equal(trace[i][2],original[i][2])
      if(i>=400/5)assert.ok(Math.abs(flipRate(trace[i])-target)<.1)
    }
  }
})

test('pike and tuck sample carry and brake time once at opening',()=>{
  for(const key of ['KeyD','KeyS']){
    const {trace}=fly({Game:CoastTrial,jump:5,taps:[600,700,800],open:1320,act(g,ms){
      if(ms===50)g.press(key)
      if(ms===840)g.release(key)
      if(ms===1300)Object.assign(g.settings,{flipCarry:12,brakeMs:400})
      if(ms===1500)Object.assign(g.settings,{flipCarry:0,brakeMs:0})
    }})
    assert.equal(trace[1090/5][2],1.5)
    assert.ok(flipRate(trace[1570/5])>flipRate(trace[800/5])*.2)
    assert.ok(Math.abs(flipRate(trace[1850/5])/flipRate(trace[800/5])-.12)<.001)
  }
})

test('even the lightest charged layout keeps turning through repeated wraps',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const {trace}=fly({Game:CoastTrial,jump:5,arrow,charge:1,open:150,taps:[100,525,950,1375,1800]})
    const direction=Math.sign(trace[95/5][1])
    for(let i=650/5;i<=1900/5;i++)assert.ok((trace[i][0]-trace[i-1][0])*direction>0)
    const degrees=(trace[1700/5][0]-trace[700/5][0])*direction*180/Math.PI
    assert.ok(Math.abs(degrees-3.3)<.1)
  }
})

test('F → FD → three taps → F carries a pike rudy out through the opening',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const run=(open,brakeMs)=>fly({Game:CoastTrial,jump:5,arrow,taps:[805,905,1005],open,brakeMs,act(g,ms){
      if(ms===50)g.press('KeyD')
      if(ms===1045)g.release('KeyD')
    }})
    for(const [at,duration] of [[1795,150],[1840,0]]){
      const {result}=run(at,duration)
      assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-3)<.01)
      assert.equal(result.twist,1.5)
    }
    const {trace,result}=run(1725,400)
    assert.ok(result.ok&&result.to==='feet'&&Math.abs(result.flip-3)<.03)
    assert.equal(result.twist,1.5)
    assert.deepEqual([805,1005,1500,1800].map(ms=>Math.round(flipRate(trace[ms/5]))),[679,543,435,435])
    for(let i=805/5;i<=1825/5;i++)assert.ok(Math.abs(flipRate(trace[i])-flipRate(trace[i-1]))<12)
    // A late opening is still easing on the way down to the bed.
    assert.deepEqual([1825,1850,1875,1900,1925,1950].map(ms=>Math.round(flipRate(trace[ms/5]))),
      [435,418,375,314,243,171])
    // Releasing F one tick later across the return to layout shifts the
    // same brake curve by one tick. Once settled, the extra angle is one
    // tick of layout speed minus one tick of the final carry speed.
    for(const duration of [0,150,400]){
      const a=run(1390,duration).trace,b=run(1395,duration).trace
      const end=1950/5
      const extra=Math.abs(a[end][0]-b[end][0])*180/Math.PI
      const expected=(flipRate(a[1450/5])-flipRate(a[end]))*.005
      assert.ok(Math.abs(extra-expected)<.001)
      assert.ok(Math.abs(flipRate(a[end])-flipRate(b[end]))<.01)
      for(const frames of [a,b]){
        assert.ok(Math.abs(flipRate(frames[end])/flipRate(frames[1005/5])-.0125)<.001)
      }
    }
  }
})

test('opening keeps the twist clock and leaves untwisted and puck flights alone',()=>{
  for(const [charge,open,count,flips,brakeMs] of [[10,1015,5,1,400],[10,1125,5,1],[40,1855,5,2],[100,1885,4,3],[100,1885,6,0]]){
    const options={jump:5,charge,open,taps:together(count),brakeMs}
    const {result,fulls}=fly({...options,Game:CoastTrial})
    assert.deepEqual(fulls,fly({...options,Game:TakeoffTrial}).fulls)
    if(flips)assert.ok(result.ok&&result.to==='feet'&&Math.round(result.flip)===flips&&result.twist===count)
    else assert.equal(result.reason,'Twist unfinished')
  }
  for(const options of [{open:850},{shape:'KeyD'},{shape:'KeyA',taps:together(3)}]){
    assert.deepEqual(fly({...options,Game:CoastTrial}).trace,fly({...options,Game:TakeoffTrial}).trace)
  }
})

test('F held through tuck and pike gives the same rudy timing and gradual flip reduction',()=>{
  for(const arrow of ['ArrowRight','ArrowLeft']){
    const run=(key,releaseFirst)=>fly({Game:CoastTrial,jump:5,arrow,taps:[700,800],open:1740,act(g,ms){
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
  const layout=fly({...options,Game:TakeoffTrial})
  const trial=fly({...options,Game:CoastTrial})
  assert.deepEqual(trial.fulls,layout.fulls)
  assert.equal(trial.trace.findIndex(s=>s[2]===1.5)*5,1310)
})
