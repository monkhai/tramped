import test from 'node:test'
import assert from 'node:assert/strict'
import {SpringFlight,pushSpeed,landingSurface,springDefaults,maxStats,recoverLaunch,trampolineSettings,releaseGrace,lateRelease} from './spring-flight.js'
import {poses} from './flight.js'
import {springDemo,tripleTuck,twistDemo,heightRun} from './spring-demo.js'
import {Score} from './score.js'
import {inputClock} from './input-clock.js'
import {createTrampoline} from '../studies/trampoline/model.js'

const flight=(options={})=>new SpringFlight(options,()=>1)
const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)
function until(g,check,limit=2500){
  for(let i=0;i<limit;i++){
    if(check())return
    if(g.phase==='miss')break
    g.step()
  }
  assert.fail('Stopped at '+g.stage+' on jump '+g.count+' '+g.notice)
}

function setFlight(key,{powered=true,onRise=false,arrow='ArrowLeft'}={}){
  const g=flight({...trampolineSettings,controlledTravel:true})
  g.press('Space')
  if(!powered)g.release('Space')
  g.press(arrow)
  until(g,()=>g.phase==='bed')
  if(onRise)until(g,()=>g.count===1)
  if(key)g.press(key)
  g.release(arrow)
  if(!onRise)until(g,()=>g.count===1)
  return g
}

test('releasing a flip arrow on the bed or on the rise does not hold Set or spend a shape boost',()=>{
  for(const onRise of [false,true])for(const arrow of ['ArrowLeft','ArrowRight']){
    const g=setFlight(null,{onRise,arrow})
    for(let i=0;i<45;i++){
      g.step()
      assert.ok(g.flipped&&g.rotation!==0)
      assert.equal(g.exitHeld,false)
      assert.equal(g.kicks,0)
      assert.equal(g.spinBlend.nextShape,'open')
    }
  }
})

test('Set stays open and adds only 20% of the arrow charge, even after a full buildup',()=>{
  for(const powered of [false,true])for(const onRise of [false,true])for(const arrow of ['ArrowLeft','ArrowRight']){
    const options={powered,onRise,arrow}
    const set=setFlight('Shift',options),open=setFlight(null,options)
    for(let i=0;i<55;i++){
      set.step()
      open.step()
      assert.equal(set.powered,powered)
      assert.ok(set.flipped&&set.exitHeld)
      const ratio=set.rotation/open.rotation
      assert.ok(ratio>=1&&ratio<=1.200001)
      if(i>=19)near(ratio,1.2,2e-6)
    }
    assert.equal(set.kicks,1)
    assert.equal(set.spinBlend.nextShape,'straight')
    assert.equal(set.nextShape,'open')
    assert.equal(set.motionShape,undefined)
    assert.equal(set.action,'takeoff')
  }
  const normal=flight(trampolineSettings)
  normal.press('Shift')
  assert.equal(normal.keys.has('Shift'),false)
  assert.equal(normal.exitHeld,false)
})

test('Set can stay down across the bed without requiring a shape release',()=>{
  for(const arrow of [null,'ArrowLeft','ArrowRight']){
    const g=flight({...trampolineSettings,controlledTravel:true,entryLimit:25})
    g.press('Space')
    // A 350 ms charge lands a single with Set held.
    until(g,()=>g.total>=.19)
    if(arrow)g.press(arrow)
    until(g,()=>g.total>=.54)
    if(arrow)g.release(arrow)
    g.press('Shift')
    until(g,()=>g.count===2)
    assert.equal(g.lastLanding.ok,true)
    assert.equal(g.lastLanding.to,'feet')
    if(arrow)near(g.lastLanding.flip,1,.03)
    assert.equal(g.exitHeld,true)
    assert.equal(g.heldShape,undefined)
  }
})

test('holding Set does not excuse an over-rotation or another selected shape',()=>{
  for(const key of [null,'KeyF','KeyS']){
    const g=flight({...trampolineSettings,controlledTravel:true})
    g.press('Space')
    if(!key)g.press('ArrowLeft')
    until(g,()=>g.total>=.54)
    if(!key)g.release('ArrowLeft')
    g.press('Shift')
    if(key)g.press(key)
    until(g,()=>g.phase==='miss',550)
    assert.equal(g.notice,key?'Release the shape before landing':'Rotation unfinished')
    if(!key)assert.ok(g.lastLanding.flip>1.4)
  }
})

test('a full Set earns the same grip speed as layout without recovering the angle spent setting',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight'])for(const key of ['KeyD','KeyS','KeyF']){
    const set=setFlight('Shift',{arrow}),layout=setFlight('KeyF',{arrow})
    for(let i=0;i<40;i++){set.step();layout.step()}
    assert.ok(Math.abs(set.rotation)<.7*Math.abs(layout.rotation))
    const lost=Math.abs(layout.angle-set.angle)
    set.press(key)
    set.release('Shift')
    layout.press(key)
    for(let i=0;i<60;i++){
      set.step()
      layout.step()
      assert.ok(Math.abs(set.rotation)<=Math.abs(layout.rotation)+1e-6)
      if(i>=19)near(set.rotation,layout.rotation,2e-6)
    }
    assert.ok(Math.abs(layout.angle-set.angle)>=lost)
    assert.equal(set.kicks,key==='KeyF'?1:2)
    assert.equal(set.kicks,layout.kicks)
    assert.equal(set.exitHeld,false)
    assert.equal(set.activeShape,layout.activeShape)
  }
})

test('a partial Set earns a gradual bonus into tuck or pike at one-tick intervals',()=>{
  for(const key of ['KeyS','KeyD']){
    let previous,first
    for(let age=0;age<=22;age++){
      const g=setFlight(null)
      if(age)g.press('Shift')
      for(let i=0;i<age;i++)g.step()
      const held=Math.abs(g.rotation)
      g.release('Shift')
      g.press(key)
      for(let i=0;i<65;i++){
        g.step()
        assert.ok(Math.abs(g.rotation)>=held-.001,'brake at '+age+' ticks')
      }
      const rate=Math.abs(g.rotation)*180/Math.PI
      const angle=Math.abs(g.angle-g.startAngle)*180/Math.PI
      if(previous){
        assert.ok(rate>=previous.rate-.01&&rate-previous.rate<6,'rate jump at '+age+' ticks')
        assert.ok(Math.abs(angle-previous.angle)<5,'angle jump at '+age+' ticks')
      }else first=rate
      if(age===20)assert.equal(g.kicks,2)
      previous={rate,angle}
    }
    assert.ok(previous.rate-first>(key==='KeyS'?19:64))
  }
})

test('alternating Set and layout cannot stack boosts',()=>{
  const set=setFlight('Shift'),layout=setFlight('KeyF')
  for(let i=0;i<150;i++){
    if(i%50===25)set.press('KeyF')
    if(i%50===0)set.release('KeyF')
    set.step()
    layout.step()
    assert.equal(set.kicks,layout.kicks)
    if(i%50===24)assert.ok(set.rotation<.7*layout.rotation)
    if(i%50===49)near(set.rotation,layout.rotation,2e-6)
  }
})

test('opening a Set brakes the actual speed even on a two-tick arrow tap',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight'])for(const ticks of [2,10,50,100]){
    const g=flight({...trampolineSettings,controlledTravel:true})
    g.press('Space')
    for(let i=0;i<110;i++){
      if(i===110-ticks)g.press(arrow)
      g.step()
    }
    g.release(arrow)
    g.press('Shift')
    until(g,()=>g.count&&g.t>.15)
    const heldRate=Math.abs(g.rotation)
    assert.ok(heldRate>0)
    g.release('Shift')
    for(let i=0;i<24;i++){
      g.step()
      assert.ok(Math.abs(g.rotation)<=heldRate)
    }
    near(Math.abs(g.rotation)/heldRate,.2,1e-4)
    assert.equal(g.activeShape,'open')
    assert.equal(g.kicks,1)
  }
})

test('Set keeps the arms overhead and mixed layout/Set taps complete the same full twist',()=>{
  const exit=setFlight('Shift'),layout=setFlight('KeyF')
  for(let i=0;i<25;i++){exit.step();layout.step()}
  exit.press('ArrowUp')
  layout.press('ArrowUp')
  assert.equal(exit.turns[0].entry.shoulder,poses.takeoff.shoulder)
  for(const g of [exit,layout]){
    assert.equal(g.twistGoal,.5)
    g.release('ArrowUp')
  }
  for(let i=0;i<18;i++){
    exit.step()
    layout.step()
    assert.equal(exit.yaw,layout.yaw)
  }
  exit.press('KeyF')
  exit.release('Shift')
  for(const g of [exit,layout]){
    g.press('ArrowUp')
    g.release('ArrowUp')
    assert.equal(g.twistGoal,1)
  }
  until(exit,()=>exit.twist===1)
  until(layout,()=>layout.twist===1)
  assert.equal(exit.t,layout.t)
  assert.equal(exit.count,layout.count)
  assert.equal(exit.yaw,layout.yaw)
})

test('a half twist carries the first Set into a tuck or pike across the 100 ms boundary',()=>{
  function run(tap,shape,arrow){
    const g=setFlight('Shift',{arrow})
    for(let i=0;i<150;i++){
      if(i===tap)g.press('ArrowUp')
      if(i===tap+10)g.release('ArrowUp')
      if(i===32)g.press(shape)
      if(i===38)g.release('Shift')
      g.step()
    }
    assert.equal(g.twist,.5)
    assert.equal(g.activeShape,shape==='KeyS'?'tuck':'pike')
    assert.equal(g.kicks,2)
    return {rate:Math.abs(g.rotation)*180/Math.PI,angle:Math.abs(g.angle-g.startAngle)*180/Math.PI}
  }
  for(const arrow of ['ArrowLeft','ArrowRight'])for(const shape of ['KeyS','KeyD']){
    let last=run(0,shape,arrow)
    const direct=last.rate
    for(let i=1;i<=21;i++){
      const next=run(i,shape,arrow)
      assert.ok(Math.abs(next.rate-last.rate)<10,'speed jump at '+i)
      assert.ok(Math.abs(next.angle-last.angle)<10,'turn jumps at '+i)
      last=next
    }
    assert.ok(last.rate>direct+100,'a full set still earns more than an immediate wrap')
  }
})

test('a late Set hold rewinds its edges on the same clock as the flight',()=>{
  function timed(late){
    const g=setFlight()
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    clock.at(0)
    if(late)clock.at(95)
    assert.ok(clock.press(g,'Shift',12))
    clock.release(g,'Shift',85)
    clock.at(120)
    return g
  }
  const expected=timed(false),late=timed(true)
  assert.equal(late.exitHeld,false)
  assert.deepEqual(late.spinBlend,expected.spinBlend)
  assert.equal(late.angle,expected.angle)
  assert.equal(late.rotation,expected.rotation)
})

test('the gym has a moving 10 × 6 spring grid and a 70 kg airborne athlete',()=>{
  const g=flight()
  assert.equal(g.dynamics.grid.nodes.length,60)
  assert.equal(g.dynamics.grid.springs.length,258)
  assert.equal(g.dynamics.athlete.mass,70)
  assert.equal(g.bodyHeight,3)
  g.press('Space')
  for(let i=0;i<11;i++)g.step()
  near(g.bodyHeight,2.98383,.00001)
  near(g.v,-.538995,.00001)
  until(g,()=>g.stage==='compression')
  const before=g.v
  assert.equal(g.powered,false)
  g.step()
  near(g.push,2.85*(1+before/11.7))
  const push=g.push
  g.release('Space')
  g.press('Space')
  assert.equal(g.push,push)
  until(g,()=>g.stage==='rebound')
  assert.ok(g.depth>.55)
  const tramp=createTrampoline()
  tramp.setSurface(g.surface)
  assert.ok(tramp.heightAt(0,0)<-.5)
  assert.ok(tramp.heightAt(1.9,0)>tramp.heightAt(0,0))
  until(g,()=>g.count===1)
  assert.ok(g.takeoffSpeed>4)
  assert.ok(g.surface.heights.some(h=>Math.abs(h)>.01))
  tramp.dispose()
})

test('jump power attenuates on impact, clamps, and scales by support',()=>{
  near(pushSpeed(1,-20),0)
  near(pushSpeed(.3,-5.85),1.425)
  near(pushSpeed(1,5),3.9)
  near(pushSpeed(.5,0,'back'),1.575)
  near(pushSpeed(.5,0,'front'),1.1025)
  near(pushSpeed(.5,0,'seat'),1.1025)
  near(pushSpeed(0,0),2.55)
})

test('contact must persist for four samples and a rising brush cannot add a jump',()=>{
  const g=flight()
  g.contact()
  g.touching=true
  for(let i=0;i<3;i++)g.observe()
  assert.equal(g.phase,'air')
  g.touching=false
  g.observe()
  g.touching=true
  for(let i=0;i<4;i++)g.observe()
  assert.equal(g.stage,'compression')
  const passive=flight()
  passive.press('Space')
  passive.release('Space')
  until(passive,()=>passive.stage==='rise')
  const vx=passive.vx
  passive.touching=true
  for(let i=0;i<6;i++)passive.observe()
  assert.equal(passive.stage,'rise')
  assert.equal(passive.count,1)
  assert.equal(passive.vx,vx)
})

test('switching to pike on the last tick of a layout release shortens the collision shape gradually',()=>{
  const g=flight({...maxStats,unload:true,progressive:true})
  g.press('Space')
  until(g,()=>g.count===1&&g.t>=.2)
  g.press('KeyF')
  until(g,()=>g.activeShape==='straight')
  g.release('KeyF')
  for(let i=0;i<19;i++)g.step()
  g.press('KeyD')
  for(let i=0;i<20;i++){
    const reach=g.airY-g.hullY
    g.step()
    const change=reach-(g.airY-g.hullY)
    assert.ok(change>0&&change<.05,'reach changed by '+change+' m on tick '+i)
  }
  assert.equal(g.activeShape,'pike')
})

test('feet and flat windows, pose lock, seat, twist cutoff and half-turn facing',()=>{
  const land=(a,y=0,s='open',t='open',r=0)=>landingSurface(a,y,s,t,r)
  for(const a of [-23,23.001,62,118.001,-118,-61.999,180])assert.ok(land(a).reason)
  for(const a of [-22.999,0,23])assert.equal(land(a).to,'feet')
  for(const a of [62.001,90,118]){
    assert.equal(land(a).to,'back')
    assert.equal(land(a,180).to,'front')
  }
  assert.equal(land(-62).to,'front')
  assert.equal(land(-117.999,180).to,'back')
  assert.equal(land(1,0,'pike','open').to,'seat')
  assert.ok(land(90,0,'open','pike').reason)
  assert.ok(land(0,0,'straight','tuck').reason)
  assert.equal(land(0,0,'straight','open',15).to,'feet')
  assert.equal(land(0,0,'twist','open',15.1).reason,'Twist unfinished')
})

test('the demo follows real contacts through a back drop and pullover, awarding on rebound',()=>{
  const g=flight()
  const results=[]
  g.advance(springDemo.seconds/g.timeScale,s=>{
    springDemo.input(s)
    if(s.pendingLanding)assert.notEqual(s.lastLanding?.jump,s.pendingLanding.jump)
    if(s.lastLanding&&results.at(-1)!==s.lastLanding){
      assert.equal(s.stage,'rebound')
      results.push(s.lastLanding)
    }
  })
  assert.deepEqual(results.map(j=>j.to),['feet','feet','back','feet','feet'])
  assert.equal(results[3].from,'back')
  near(results[2].flip*360,90,1)
  near(results[3].flip*360,270,1)
  assert.ok(results.every(j=>j.ok))
})

test('early lift demo scores a direct triple back tuck after two plain jumps',()=>{
  const g=flight(tripleTuck.settings)
  const board=new Score({demo:true,storage:null})
  const jumps=[]
  let rate=0,openAt,award
  g.advance(tripleTuck.seconds/g.timeScale,s=>{
    tripleTuck.input(s)
    assert.equal(s.keys.has('KeyD'),false)
    if(s.openNow)openAt??=s.t
    if(s.count===3&&s.stage==='rise')rate=Math.max(rate,Math.abs(s.spin)*180/Math.PI)
    if(s.lastLanding&&jumps.at(-1)!==s.lastLanding){
      jumps.push(s.lastLanding)
      award=board.land(s.lastLanding)
    }
  })
  assert.deepEqual(jumps.map(j=>j.to),['feet','feet','feet'])
  assert.ok(jumps.slice(0,2).every(j=>j.flip<.01))
  near(jumps[2].peak,2.725,.04)
  near(rate,726,1)
  near(openAt,1.41,.01)
  near(jumps[2].flip*360,1080,1)
  assert.equal(award.label,'Triple back tuck')
  g.reset()
  assert.equal(g.dynamics.options.unload,true)
  assert.equal(flight(maxStats).dynamics.options.unload,undefined)
})

test('a full charge on either side and an 85 ms response to the cue land a triple',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const g=flight({...maxStats,unload:true})
    g.press('Space')
    until(g,()=>g.count===2&&g.stage==='fall')
    g.press(arrow)
    until(g,()=>g.phase==='bed')
    near(g.charge,1)
    g.release(arrow)
    g.press('KeyS')
    until(g,()=>g.openNow)
    assert.equal(g.count,3)
    assert.ok(Math.abs(g.angle-g.startAngle)*180/Math.PI>960)
    for(let step=0;step<17;step++)g.step()
    g.release('KeyS')
    until(g,()=>g.lastLanding?.jump===3)
    assert.ok(g.lastLanding.ok)
    assert.equal(g.lastLanding.to,'feet')
    assert.equal(g.lastLanding.shape,'tuck')
    near(g.lastLanding.flip*360,1080,6)
    until(g,()=>g.count===4)
    assert.equal(g.liftoffSupport,'feet')
  }
})

test('the full twist example follows the active athlete and the same simulation clock',()=>{
  for(const [settings,ticks] of [[springDefaults,143],[{...springDefaults,...maxStats,unload:true},73]]){
    const demo=twistDemo(settings),g=flight(demo.settings)
    let start,finish
    for(let i=0;i<Math.round(demo.seconds/g.stepSize);i++){
      demo.input(g)
      if(g.twistGoal)start??=i
      g.step()
      if(g.twist>=1-1e-9)finish??=i+1
    }
    assert.equal(finish-start,ticks)
    assert.equal(g.timeScale,springDefaults.speed)
    assert.equal(g.lastLanding.twist,1)
    assert.equal(g.lastLanding.to,'feet')
    assert.ok(g.lastLanding.ok)
  }
})

test('height recovery is limited to the energy lost after a positive push on a hard impact',()=>{
  for(const [entry,drop,work] of [[-6.5,4,10],[-9,4,0],[-9,4,-2],[-8,2,2]]){
    near(recoverLaunch(7,entry,drop,work,9.8),7)
  }
  const energy=4*9.8+10
  for(const [entry,share] of [[-7.25,.2],[-8,.4],[-10,.4]]){
    const v=recoverLaunch(7,entry,4,10,9.8)
    near(v*v/2,24.5+share*(energy-24.5))
    assert.ok(v*v/2<energy)
  }
})

test('held Space builds height without centering or drifting off on a long run',()=>{
  const g=flight(heightRun.settings)
  g.press('Space')
  const peaks=[]
  let drift=0
  until(g,()=>{
    drift=Math.max(drift,Math.abs(g.x))
    if(g.lastLanding?.jump===peaks.length+1)peaks.push(g.lastLanding.peak)
    return peaks.length===30
  },16000)
  assert.ok(drift>.005&&drift<.20)
  assert.ok(peaks.slice(8).every(h=>h>3.6&&h<4.4))
  g.release('Space')
  until(g,()=>g.lastLanding?.jump===32)
  assert.ok(g.lastLanding.peak<peaks.at(-1)-.4)
})

test('height run keeps the setup and links a full, double and full twist on the rise',()=>{
  const g=flight(heightRun.settings),jumps=[]
  g.advance(heightRun.seconds/g.timeScale,s=>{
    heightRun.input(s)
    if(s.lastLanding?.jump===jumps.length+1)jumps.push(s.lastLanding)
  })
  assert.deepEqual(jumps.map(j=>j.twist),[0,0,0,0,0,1,2,1])
  assert.ok(jumps.every(j=>j.ok&&j.to==='feet'))
  for(const [i,target] of [1.37,1.985,2.717,3.147,3.29,3.536,3.854,3.956].entries())
    near(jumps[i].peak,target,.025)
})

test('only a tap on the bed queues a twist for the first takeoff',()=>{
  const g=flight(heightRun.settings)
  const tap=()=>{g.press('ArrowUp');g.release('ArrowUp')}
  tap()
  g.press('Space')
  for(let n=0;n<10;n++)g.step()
  tap()
  until(g,()=>g.phase==='bed')
  tap()
  assert.equal(g.twistQueued,1)
  assert.equal(g.twistGoal,0)
  assert.equal(g.turns.length,0)
  until(g,()=>g.lastLanding)
  assert.ok(g.lastLanding.ok)
  assert.equal(g.lastLanding.twist,.5)
  assert.equal(g.facing,'left')
})

test('a quarter twist keeps its heading at contact and links with mixed taps on the next jump',()=>{
  const g=flight(heightRun.settings)
  const tap=amount=>{g.press('ArrowUp',amount);g.release('ArrowUp')}
  g.press('Space')
  until(g,()=>g.count===1)
  tap(.25)
  until(g,()=>g.lastLanding?.jump===1)
  assert.ok(g.lastLanding.ok)
  assert.equal(g.lastLanding.twist,.25)
  near(g.yaw,Math.PI/2)
  until(g,()=>g.count===2)
  near(g.startYaw,Math.PI/2)
  tap()
  tap(.25)
  assert.equal(g.twistGoal,.75)
  until(g,()=>g.lastLanding?.jump===2)
  assert.ok(g.lastLanding.ok)
  assert.equal(g.lastLanding.twist,.75)
  near(g.yaw,0)
})

test('started twists at contact respect the 15° window',()=>{
  for(const [tick,taps,ok] of [[160,1,true],[161,1,true],[162,1,false],[134,2,true],[135,2,false]]){
    const g=flight(heightRun.settings)
    g.press('Space')
    until(g,()=>g.count===1&&Math.round(g.t/g.stepSize)===tick)
    for(let n=0;n<taps;n++){g.press('ArrowUp');g.release('ArrowUp')}
    until(g,()=>g.lastLanding)
    assert.equal(g.lastLanding.ok,ok)
    if(ok)assert.equal(g.facing,taps===1?'left':'right')
    else assert.equal(g.lastLanding.reason,'Twist unfinished')
  }
})

test('touchdown discards every twist that has yet to start',()=>{
  for(const [settings,tick,taps,first] of [
    [{...heightRun.settings,progressive:true},292,[.5],0],
    [heightRun.settings,200,[.5,.5],0],
    [heightRun.settings,200,[.25,.5],0],
    [heightRun.settings,200,[.5,.25],0],
    [heightRun.settings,160,[.5,.5],173],
    [heightRun.settings,160,[.5,.25],173],
    [heightRun.settings,173,[.25,.5],84]
  ]){
    const g=flight(settings)
    g.press('Space')
    until(g,()=>g.count===1&&Math.round(g.t/g.stepSize)===tick)
    for(const amount of taps){
      g.press('ArrowUp',amount)
      g.press('ArrowUp',amount) // A held key cannot register another tap.
      g.release('ArrowUp')
    }
    until(g,()=>g.phase==='bed')
    assert.equal(g.pendingLanding.ok,true)
    assert.equal(Math.round(g.pendingLanding.twist*360),first)
    assert.equal(g.twistGoal,0)
    assert.equal(g.twistQueued,0)
    until(g,()=>g.lastLanding?.jump===2)
    assert.equal(g.lastLanding.ok,true)
    assert.equal(g.lastLanding.twist,0)
  }
})

test('the green cue follows a direction change after a triple back',()=>{
  const g=flight(heightRun.settings)
  while(g.total<5.4&&!(g.phase==='bed'&&g.count===3)){
    tripleTuck.input(g)
    if(g.count===3&&g.stage==='fall')g.press('ArrowRight')
    g.step()
  }
  g.release('ArrowRight')
  g.press('KeyS')
  until(g,()=>g.count===4&&g.openNow)
  for(let i=0;i<17;i++)g.step()
  g.release('KeyS')
  until(g,()=>g.lastLanding?.jump===4)
  assert.ok(g.lastLanding.ok)
  assert.equal(g.lastLanding.direction,'front')
  near(g.lastLanding.flip,3,.05)
})

test('upright pike lands seated, a held tuck transfers to the fall solver',()=>{
  for(const key of ['KeyD','KeyS']){
    const g=flight()
    g.press('Space')
    until(g,()=>g.count===3&&g.t>.2)
    g.press(key)
    until(g,()=>g.phase!=='air')
    if(key==='KeyD'){
      assert.equal(g.support,'seat')
      const beforePush=g.v
      g.step()
      near(g.push,pushSpeed(.3,beforePush,'seat'))
      g.release(key)
      until(g,()=>g.count===4&&g.phase==='bed')
      assert.equal(g.support,'feet')
    }else{
      assert.equal(g.phase,'miss')
      assert.ok(g.fall)
      for(let i=0;i<20;i++)g.step()
      assert.ok(Number.isFinite(g.fall.y))
      g.press('KeyR')
      assert.equal(g.stage,'ready')
      assert.deepEqual(g.surface.heights,new Float64Array(60))
    }
  }
})

test('speed changes wall-clock time, delayed release restores independent bed state',()=>{
  const run=(speed,late)=>{
    const g=flight({speed})
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    clock.at(0)
    g.press('Space')
    clock.at(310/speed,true)
    g.press('ArrowLeft')
    clock.at(430/speed)
    if(late)clock.at(480/speed)
    clock.release(g,'ArrowLeft',450/speed)
    clock.at(670/speed)
    clock.at(920/speed)
    return [g.count,g.angle,g.spin,g.v,g.x,...g.surface.heights]
  }
  const golden=run(1,false)
  assert.ok(golden[2]>0)
  assert.deepEqual(run(springDefaults.speed,true),golden)
  assert.deepEqual(run(.5,false),golden)
})

test('flip releases work on the bed and through the post-takeoff grace window, never out of thin air',()=>{
  const setup=(chargeOnBed=true)=>{
    const g=flight({...maxStats,unload:true,recover:true,progressive:true})
    assert.equal(g.canRelease,false)
    g.press('Space')
    until(g,()=>g.count===2&&g.stage==='fall')
    assert.equal(g.canRelease,false)
    if(chargeOnBed)g.press('ArrowLeft')
    until(g,()=>g.phase==='bed')
    assert.equal(g.canRelease,true)
    return g
  }

  // Releasing while touching the bed commits the flip for takeoff.
  const onBed=setup(true)
  onBed.release('ArrowLeft')
  assert.equal(onBed.queuedFlip,true)
  assert.equal(onBed.canRelease,false)
  until(onBed,()=>onBed.count===3)
  assert.equal(onBed.flipped,true)
  assert.ok(onBed.spin>0)

  // Carrying a bed charge past takeoff stays releasable up to releaseGrace (100 ms), then closes.
  for(const [ms,allowed] of [[5,true],[50,true],[100,true],[105,false],[250,false],[600,false]]){
    const g=setup(true)
    until(g,()=>g.count===3&&Math.round(g.t*1000)===ms)
    assert.equal(g.stage,'rise')
    assert.equal(g.canRelease,allowed,'canRelease at '+ms+' ms')
    g.release('ArrowLeft')
    g.step()
    assert.equal(g.flipped,allowed,'flipped at '+ms+' ms')
    assert.equal(g.spin>0,allowed,'spin at '+ms+' ms')
    if(!allowed)assert.equal(g.notice,lateRelease)
  }

  // Starting a fresh charge in midair (even inside the grace window) cannot generate rotation.
  for(const [pressAt,releaseAt] of [[10,60],[10,95],[150,650]]){
    const g=setup(false)
    until(g,()=>g.count===3&&Math.round(g.t*1000)===pressAt)
    assert.equal(g.canRelease,false)
    g.press('ArrowLeft')
    until(g,()=>g.count===3&&Math.round(g.t*1000)===releaseAt)
    assert.equal(g.stage,'rise')
    assert.equal(g.canRelease,false)
    g.release('ArrowLeft')
    g.step()
    assert.equal(g.flipped,false)
    assert.equal(g.spin,0)
    assert.equal(g.notice,lateRelease)
  }

  // Pre-charging in midair and holding into the next bed contact still flips normally.
  const precharge=setup(false)
  until(precharge,()=>precharge.count===3&&precharge.t>=.35)
  precharge.press('ArrowRight')
  assert.equal(precharge.canRelease,false)
  until(precharge,()=>precharge.phase==='bed')
  assert.equal(precharge.canRelease,true)
  precharge.release('ArrowRight')
  until(precharge,()=>precharge.count===4)
  assert.equal(precharge.flipped,true)
  assert.ok(precharge.spin<0)

  // Holding past grace all the way through flight and releasing on the next bed still works.
  const heldThrough=setup(true)
  until(heldThrough,()=>heldThrough.count===3&&heldThrough.t>=.30)
  assert.equal(heldThrough.canRelease,false)
  assert.equal(heldThrough.spin,0)
  until(heldThrough,()=>heldThrough.phase==='bed')
  assert.equal(heldThrough.canRelease,true)
  heldThrough.release('ArrowLeft')
  until(heldThrough,()=>heldThrough.count===4)
  assert.ok(heldThrough.spin>0)

  // Back drops use the same release zone: releasable on bed contact, blocked later in midair.
  const drop=flight()
  until(drop,()=>{springDemo.input(drop);return drop.phase==='bed'&&drop.support==='back'})
  assert.equal(drop.canRelease,true)
  drop.press('ArrowLeft')
  until(drop,()=>drop.count===4&&Math.round(drop.t*1000)===200)
  assert.equal(drop.stage,'rise')
  assert.equal(drop.canRelease,false)
  drop.release('ArrowLeft')
  drop.step()
  assert.equal(drop.spin,0)
})

test('delayed keyups across the post-takeoff grace boundary keep the exact physical cutoff',()=>{
  const run=(releaseSimMs,late,speed=springDefaults.speed)=>{
    const g=flight({...maxStats,unload:true,recover:true,progressive:true,speed})
    g.press('Space')
    until(g,()=>g.count===2&&g.stage==='fall')
    g.press('ArrowLeft')
    until(g,()=>g.count===3)
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    const startMs=g.t*1000
    const wall=ms=>(ms-startMs)/speed
    clock.at(0)
    clock.at(wall(50))
    clock.at(wall(90))
    if(late)clock.at(wall(releaseSimMs+45))
    clock.release(g,'ArrowLeft',wall(releaseSimMs))
    clock.at(wall(200))
    return {flipped:g.flipped,spin:g.spin,angle:g.angle,t:g.t}
  }
  for(const [ms,allowed] of [[Math.round(releaseGrace*1000),true],[Math.round(releaseGrace*1000)+5,false]]){
    const direct=run(ms,false)
    assert.equal(direct.flipped,allowed)
    assert.equal(direct.spin>0,allowed)
    assert.deepEqual(run(ms,true),direct)
    assert.deepEqual(run(ms,true,1),direct)
  }
})
