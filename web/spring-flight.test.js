import test from 'node:test'
import assert from 'node:assert/strict'
import {SpringFlight,pushSpeed,landingSurface,springDefaults,maxStats,recoverLaunch,trampolineSettings} from './spring-flight.js'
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

function exitFlight(key,{powered=true,onRise=false,arrow='ArrowLeft'}={}){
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

test('releasing a flip arrow on the bed or on the rise does not hold Exit or spend a shape boost',()=>{
  for(const onRise of [false,true])for(const arrow of ['ArrowLeft','ArrowRight']){
    const g=exitFlight(null,{onRise,arrow})
    for(let i=0;i<45;i++){
      g.step()
      assert.ok(g.flipped&&g.rotation!==0)
      assert.equal(g.exitHeld,false)
      assert.equal(g.kicks,0)
      assert.equal(g.spinBlend.nextShape,'open')
    }
  }
})

test('the exit hold gets 105% of the total layout rate on passive and powered flips',()=>{
  for(const powered of [false,true])for(const onRise of [false,true])for(const arrow of ['ArrowLeft','ArrowRight']){
    const options={powered,onRise,arrow}
    const exit=exitFlight('Shift',options),layout=exitFlight('KeyF',options)
    for(let i=0;i<45;i++){
      exit.step()
      layout.step()
      assert.equal(exit.powered,powered)
      assert.ok(exit.flipped&&exit.exitHeld)
      near(exit.rotation,1.05*layout.rotation,2e-6)
      near(exit.angle-exit.startAngle,1.05*(layout.angle-layout.startAngle),2e-6)
      assert.equal(exit.kicks,layout.kicks)
    }
    assert.equal(exit.kicks,1)
    assert.equal(exit.spinBlend.nextShape,'straight')
    assert.equal(exit.nextShape,'open')
    assert.equal(exit.motionShape,undefined)
    assert.equal(exit.action,'takeoff')
  }
  const normal=flight(trampolineSettings)
  normal.press('Shift')
  assert.equal(normal.keys.has('Shift'),false)
  assert.equal(normal.exitHeld,false)
})

test('Exit can stay down across the bed without requiring a shape release',()=>{
  for(const arrow of [null,'ArrowLeft','ArrowRight']){
    const g=flight({...trampolineSettings,controlledTravel:true,entryLimit:25})
    g.press('Space')
    // A 360 ms charge in simulation time lands a double with Exit held.
    until(g,()=>g.total>=.18)
    if(arrow)g.press(arrow)
    until(g,()=>g.total>=.54)
    if(arrow)g.release(arrow)
    g.press('Shift')
    until(g,()=>g.count===2)
    assert.equal(g.lastLanding.ok,true)
    assert.equal(g.lastLanding.to,'feet')
    if(arrow)near(g.lastLanding.flip,2,.03)
    assert.equal(g.exitHeld,true)
    assert.equal(g.heldShape,undefined)
  }
})

test('holding Exit does not excuse an over-rotation or another selected shape',()=>{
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
    if(!key)assert.ok(g.lastLanding.flip>2.4)
  }
})

test('switching between exit and layout holds shares one kick and releases into other shapes',()=>{
  const exit=exitFlight('Shift'),layout=exitFlight('KeyF')
  for(let i=0;i<24;i++){exit.step();layout.step()}
  exit.press('KeyF')
  for(let i=0;i<24;i++){exit.step();layout.step()}
  assert.equal(exit.exitHeld,false)
  near(exit.rotation,layout.rotation,2e-6)
  assert.equal(exit.kicks,1)
  exit.release('KeyF')
  exit.step()
  layout.step()
  assert.equal(exit.exitHeld,true)
  near(exit.rotation,1.05*layout.rotation,2e-6)
  assert.equal(exit.kicks,1)
  exit.press('KeyD')
  layout.press('KeyD')
  exit.release('Shift')
  for(let i=0;i<24;i++){exit.step();layout.step()}
  assert.equal(exit.nextShape,'pike')
  assert.equal(exit.action,'pike')
  assert.equal(exit.kicks,layout.kicks)
  near(exit.rotation,layout.rotation,2e-6)
  exit.release('KeyD')
  for(let i=0;i<24;i++)exit.step()
  assert.equal(exit.activeShape,'open')
  assert.equal(exit.exitHeld,false)

  const released=exitFlight('Shift')
  for(let i=0;i<24;i++)released.step()
  const heldRate=Math.abs(released.rotation)
  released.release('Shift')
  for(let i=0;i<24;i++){
    released.step()
    assert.ok(Math.abs(released.rotation)<=heldRate)
  }
  assert.equal(released.activeShape,'open')
  assert.equal(released.kicks,1)
})

test('Shift keeps the overhead set and mixed layout/exit taps complete the same full twist',()=>{
  const exit=exitFlight('Shift'),layout=exitFlight('KeyF')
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

test('a half twist carries the first Exit into a tuck or pike across the 100 ms boundary',()=>{
  function run(tap,shape,arrow){
    const g=exitFlight('Shift',{arrow})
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

test('a late exit hold rewinds its edges on the same clock as the flight',()=>{
  function timed(late){
    const g=exitFlight()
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
