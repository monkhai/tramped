import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter,poses} from '../flight.js'
import {springDefaults} from '../spring-flight.js'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {Pass,TrialPass,trialSettings} from './pass.js'
import {between,livePass} from './presentation.js'
import {example,frame,replayIndex,visitPass} from './replay.js'
import {runLog} from './run-log.js'
import {pads} from './pads.js'
import {routines} from './routines.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const worlds={flatBed:'worlds'}
const speed=g=>Math.abs(g.spin)*180/Math.PI
const ms=g=>Math.round(g.t*1000)
function until(g,stop,act=()=>{}){
  for(let i=0;i<2400&&!g.ended&&!stop(g);i++){act(g);g.step()}
  assert.ok(stop(g),g.notice||g.phase)
  return g
}
function launch(leg='Mount',shape='KeyF',release=true,settings={}){
  const g=new TrialPass({legacyPuck:true,...settings},meter,clips)
  until(g,g=>g.phase==='bed'&&g.nextLeg===leg&&ms(g)===60,example)
  if(release)g.release('ArrowRight')
  g.press(shape)
  return until(g,g=>g.phase==='air')
}

test('the optional flight keeps the Worlds run, chest setup, bed timing and unshaped launch',()=>{
  const original=livePass(worlds,meter,clips),trial=livePass(trialSettings,meter,clips)
  assert.equal(original.settings.rotationVersion,2)
  assert.equal(trial.settings.rotationVersion,10)
  assert.equal(original.timeScale,1)
  assert.equal(trial.timeScale,.85)
  for(let i=0;i<900&&trial.phase!=='air';i++){
    for(const g of [original,trial]){
      if(g.phase==='bed'){
        if(ms(g)===60)g.release('ArrowRight')
      }else example(g)
      g.step()
    }
    assert.deepEqual(trial.pose,original.pose)
    for(const key of ['phase','t','x','airY','v','vx','charge','armed','blockAngle','depth','powered'])
      assert.equal(trial[key],original[key],key)
  }
  assert.equal(trial.leg,'Mount')
  assert.deepEqual(trial.contacts,original.contacts)
  assert.ok(Math.abs(trial.spin-original.spin)<1e-5)
  for(const flatBed of ['current','deep'])assert.ok(!livePass({...trialSettings,flatBed},meter,clips).trial)
})

test('live Trial and replay run at 85% while older trials keep their own clock',()=>{
  for(const rotationVersion of [3,4,5,6,7,8,9,trialSettings.rotationVersion]){
    const settings={...trialSettings,rotationVersion,...(rotationVersion===3?{speed:1}:{})}
    const g=livePass(settings,meter,clips)
    assert.ok(g.trial)
    const pace=settings.speed??(rotationVersion===10?.85:springDefaults.speed)
    const review={frames:{length:2000},i:0,speed:1}
    g.press('Space')
    for(let i=0;i<60;i++){
      g.advance(1/60)
      review.i=replayIndex(review,1/60,g.timeScale)
    }
    assert.equal(Math.round(g.total/g.stepSize),Math.floor(pace/g.stepSize))
    assert.equal(Math.floor(review.i),Math.round(g.total/g.stepSize))
  }
})

test('one block factor scales every shape and the base twist rate, with less on the incline',()=>{
  for(const leg of ['Mount','Spotter','Dismount']){
    const factor=leg==='Dismount'?.95:.91
    for(const key of ['KeyF','KeyS','KeyD','KeyA']){
      const rates=[4,10].map(rotationVersion=>{
        const g=launch(leg,key,true,{rotationVersion,spotter:leg==='Spotter'})
        until(g,g=>ms(g)===600)
        assert.equal(g.flightLoad,null)
        return {flip:speed(g),twist:1/g.twistTiming().cruise}
      })
      assert.ok(Math.abs(rates[1].flip/rates[0].flip-factor)<.0001,leg+' '+key)
      assert.ok(Math.abs(rates[1].twist/rates[0].twist-factor)<1e-9)
    }
  }
})

test('the archived version 9 flip gain keeps the same launch and every twist sample on both beds',()=>{
  function trace(leg,rotationVersion){
    const g=new TrialPass({rotationVersion},meter,clips)
    g.press('Space')
    until(g,g=>g.x>=-3.85)
    g.release('Space')
    // A plain first jump isolates the flat bed from any change in mount tilt.
    if(leg==='Dismount')until(g,g=>g.phase==='air'&&g.v<0)
    g.press('ArrowRight')
    until(g,g=>g.phase==='bed'&&ms(g)===60)
    g.release('ArrowRight')
    g.press('KeyF')
    until(g,g=>g.phase==='air'&&ms(g)===575)
    assert.equal(g.leg,leg)
    const rate=speed(g),yaw=[]
    g.press('ArrowUp')
    g.release('ArrowUp')
    until(g,g=>ms(g)===1050,g=>yaw.push(g.twist))
    assert.equal(g.twist,.5)
    return {rate,yaw,contacts:g.contacts}
  }
  for(const leg of ['Mount','Dismount']){
    const before=trace(leg,7),after=trace(leg,9)
    assert.deepEqual(after.contacts,before.contacts)
    assert.deepEqual(after.yaw,before.yaw)
    assert.ok(Math.abs(after.rate/before.rate-1.0075)<1e-6)
  }
})

test('finishing a held shape before releasing the arrow keeps the gradual loss of power',()=>{
  for(const key of ['KeyF','KeyD','KeyS']){
    const rates=[90,95,100,105].map(at=>{
      const g=launch('Mount',key,false)
      until(g,g=>ms(g)===at)
      g.release('ArrowRight')
      until(g,g=>ms(g)===410)
      assert.equal(g.kicks,1)
      return speed(g)
    })
    for(let i=1;i<rates.length;i++)assert.ok(rates[i]<rates[i-1]&&rates[i]>rates[i-1]*.97,rates.join(' '))
  }
})

test('an early mount pike closes through the flip without snapping the legs backwards',()=>{
  for(const rotationVersion of [4,5,6,7,8,9,trialSettings.rotationVersion])for(const fold of [0,5,45,90,95,100,105,110,175]){
    const g=launch('Mount',fold?'KeyF':'KeyD',true,{rotationVersion})
    let lastSpeed=speed(g),furthest=-Infinity
    until(g,g=>ms(g)>=fold+320,g=>{
      if(ms(g)===fold)g.press('KeyD')
      // Check the leg in world space, including the movement of the hip.
      // A monotone whole-body angle alone missed the backwards sweep.
      const leg=meter.sole(g.pose,g.yaw,g.angle,rig=>{
        const hip=rig.joints.hip.matrixWorld.elements,foot=rig.joints.ankle.matrixWorld.elements
        return Math.atan2(hip[12]-foot[12],hip[13]-foot[13])*180/Math.PI
      })
      if(-g.angle<Math.PI){
        furthest=Math.max(furthest,leg)
        assert.ok(furthest-leg<(rotationVersion===10?.5:3),`${fold} ms pike reversed by ${furthest-leg}°`)
      }
      assert.ok(Math.abs(speed(g)-lastSpeed)<50,`${fold} ms pike at ${ms(g)} ms`)
      lastSpeed=speed(g)
    })
    assert.ok(g.pose.hip>100)
    if(rotationVersion===4){
      assert.ok(speed(g)>774&&speed(g)<854)
      if(fold>=100)assert.ok(speed(g)>850)
    }else if(rotationVersion===10){
      const high=speed(g)
      assert.ok(high>704&&high<748)
      if(fold>=100)assert.ok(high>746)
    }else if(rotationVersion<=6)assert.ok(speed(g)>700&&speed(g)<710)
    else{
      const closing=speed(g)
      until(g,g=>ms(g)>=fold+600)
      assert.ok(closing>700&&closing<speed(g))
      const held=rotationVersion===7?736:741
      assert.ok(Math.abs(speed(g)-held)<1)
    }
  }
})

test('a pike already held at a late arrow release picks up speed from that release',()=>{
  for(const at of [45,95,100,105]){
    const g=launch('Mount','KeyD',false)
    until(g,g=>ms(g)===at)
    assert.equal(speed(g),0)
    g.release('ArrowRight')
    let last=0
    until(g,g=>ms(g)>=at+200,g=>{
      assert.ok(speed(g)-last<55)
      last=speed(g)
    })
    assert.equal(g.kicks,1)
    assert.ok(speed(g)>500&&speed(g)<650)
  }
})

test('archived trials keep their layout speeds and full-out landing windows on both beds',()=>{
  function run(leg,version,wrap,open){
    const g=launch(leg,'KeyF',true,{rotationVersion:version})
    until(g,g=>ms(g)===600)
    assert.equal(Math.round(speed(g)),version===3?663:552)
    until(g,g=>g.phase!=='air',g=>{
      const t=ms(g)
      if(t===wrap||t===wrap+100)g.press('ArrowUp')
      if(t===wrap+50||t===wrap+150)g.release('ArrowUp')
      if(t===open)g.release('KeyF')
    })
    const r=g.steps.find(s=>s.leg===leg)??g.lastLanding
    assert.equal(r.twist,1)
    return r
  }
  for(const [leg,wrap,open] of [['Mount',970,1540],['Dismount',1225,1500]]){
    const old=run(leg,3,wrap,open)
    assert.ok(old.ok&&old.shape==='straight'&&Math.abs(old.flip-3)<.02)
    assert.ok(old.halves.every(h=>h.at>=2))
    const trial=run(leg,4,wrap,open)
    assert.ok(!trial.ok&&trial.flip<2.6)
    const double=run(leg,4,1000,1175)
    assert.ok(double.ok&&double.shape==='straight'&&Math.abs(double.flip-2)<.01)
    assert.ok(double.halves.every(h=>h.at>=1))
  }
})

test('a brief fold over F cannot leave a pike boost in the straight position',()=>{
  for(const leg of ['Mount','Dismount'])for(const fold of [95,100,110]){
    const g=launch(leg)
    until(g,g=>ms(g)===fold)
    g.press('KeyD')
    g.step()
    g.release('KeyD')
    until(g,g=>ms(g)===500)
    assert.equal(g.activeShape,'straight')
    assert.ok(speed(g)<=552)
  }
})

test('Trampoline controls the wrap, recovery and 1.25% brake after the scaled block',()=>{
  for(const rotationVersion of [4,10])for(const leg of ['Mount','Dismount'])for(const key of ['KeyD','KeyS','KeyF']){
    const g=launch(leg,'KeyF',true,{rotationVersion})
    let first,done
    const rates=[]
    for(let t=0;t<=1540;t+=5,g.step()){
      assert.equal(g.phase,'air')
      if(t===50&&key!=='KeyF')g.press(key)
      if([600,700,800].includes(t))g.press('ArrowUp')
      if([640,740,840].includes(t))g.release('ArrowUp')
      if(t===840&&key!=='KeyF')g.release(key)
      if(t===600)assert.equal(g.turns[0].shape,'straight')
      if(t===1280)g.release('KeyF')
      if(g.twist>0)first??=t
      if(g.twist===1.5)done??=t
      rates[t]=speed(g)
    }
    assert.equal(first,700)
    const folded=rotationVersion===4?490:leg==='Mount'?525:510
    assert.equal(done-600,key==='KeyF'?710:folded)
    const ratio=t=>rates[t]/rates[600]
    if(key==='KeyF'){
      assert.ok(Math.abs(ratio(800)-1.06)<.001)
      assert.ok(Math.abs(ratio(1100)-1)<.001)
    }else{
      assert.ok(Math.abs(ratio(800)-.8)<.001)
      assert.ok(Math.abs(ratio(1250)-.64)<.001)
    }
    assert.ok(rates[1380]>rates[1450]&&rates[1450]>rates[1530])
    // A fold already slowed to 80% when it entered the straight wrap.
    const wrapped=key==='KeyF'?rates[600]:rates[800]
    assert.ok(Math.abs(rates[1540]/wrapped-.0125)<.0001)
  }
})

// Exercise the same bed releases, overlapping holds and twist taps as a
// player. Negative cases check actual motion before the landing verdict.
function attempt(leg,key,{hurdle,rotationVersion,spotter=false,taps=[],open,fold,change,observe}={}){
  const g=new TrialPass({spotter,rotationVersion,legacyPuck:true},meter,clips)
  if(hurdle){
    g.press('Space')
    for(let i=0;i<hurdle;i++)g.step()
    g.release('Space')
    g.press('ArrowRight')
  }
  until(g,g=>g.phase==='bed'&&g.nextLeg===leg&&ms(g)===60,hurdle?undefined:example)
  g.release('ArrowRight')
  g.press(key)
  const tap=()=>{g.press('ArrowUp');g.release('ArrowUp')}
  until(g,g=>g.phase==='air',g=>{if(taps.includes(-ms(g)))tap()})
  let yaw=0
  until(g,g=>g.phase!=='air',g=>{
    const t=ms(g)
    if(taps.includes(t))tap()
    if(t===change)g.press(fold)
    if(t===open){
      if(fold)g.release(fold)
      g.release(key)
    }
    if(g.usesFlightLoad){
      const {turnLoad,capacity}=g.flightLoad
      const used=Math.abs(g.spin)/capacity+turnLoad*Math.abs(g.twist-yaw)/g.stepSize
      assert.ok(used<=1.00001,`${leg} used ${used} at ${t} ms`)
    }
    yaw=g.twist
    observe?.(g,t)
  })
  return g.steps.find(s=>s.leg===leg)??g.lastLanding
}

// Versions 5–9 have a different turn clock and spend flip speed on yaw.
// Keep the original reachability checks for playback of those runs.
const projectedAttempt=(leg,key,opts)=>attempt(leg,key,{...opts,rotationVersion:opts.rotationVersion??9})

test('archived projection · the incline fits nine half twists in a double layout while the flat bed has a longer turn clock',()=>{
  const times=[]
  for(const leg of ['Mount','Dismount']){
    const result=projectedAttempt(leg,'KeyF',{
      taps:[100,200,300,400,500,600,700,800,900],open:1530,
      observe(g,t){if(t===100)times.push(g.turns[0].cruise)}
    })
    if(leg==='Mount'){
      assert.ok(result.ok&&Math.abs(result.flip-2)<.05)
      assert.equal(result.shape,'straight')
      assert.equal(result.twist,4.5)
    }else assert.ok(result.twist<4.5)
  }
  assert.ok(times[0]<times[1])
})

test('archived projection · a held pike leaves room for a late half-out even after a straight set',()=>{
  const halfOut=(lead,out,rotationVersion=9)=>
    projectedAttempt('Mount',lead?'KeyF':'KeyD',{
      rotationVersion,fold:lead?'KeyD':undefined,change:lead||undefined,
      taps:[out],open:out+(lead?150:45),
      observe(g,t){
        if(lead&&t===out+45)g.release('KeyD')
      }
    })
  for(const lead of [100,150])assert.ok(!halfOut(lead,1350,6).ok)
  assert.ok(halfOut(0,1370,7).ok)
  for(const [lead,early,late] of [[0,1250,1360],[100,1280,1390],[150,1310,1390]]){
    for(let out=early;out<=late;out+=10){
      const step=halfOut(lead,out)
      assert.ok(step.ok&&Math.round(step.flip)===3,lead+' ms lead, tap at '+out)
      assert.equal(step.shape,'pike')
      assert.equal(step.twist,.5)
      assert.ok(step.halves[0].at>=2)
    }
  }
})

// Hold F under the fold and let go of it during the half-out. Only
// the release of D or S moves relative to the fixed tap.
function kickOut(release,{leg='Mount',key='KeyD',rotationVersion}={}){
  const rates=[],yaw=[]
  const result=projectedAttempt(leg,'KeyF',{
    rotationVersion,fold:key,change:100,taps:[1350],open:1500,
    observe(g,t){
      if(t===release)g.release(key)
      if(t>=1350&&t<=1650)yaw.push(g.twist)
      rates[t]=speed(g)
    }
  })
  return {rates,yaw,result}
}

test('archived projection · the half-out starts on the same tick either side of a completed kick-out',()=>{
  // The last 5 ms of hip travel used to replace 95 ms of arm preparation.
  const start=run=>1350+5*run.yaw.findIndex(y=>y>0)
  assert.equal(start(kickOut(1250,{rotationVersion:8})),1455)
  assert.equal(start(kickOut(1255,{rotationVersion:8})),1360)
  for(const leg of ['Mount','Dismount'])for(const key of ['KeyD','KeyS']){
    const held=kickOut(1395,{leg,key})
    assert.equal(start(held),1455)
    for(const release of [1200,1245,1250,1255,1300,1345]){
      const run=kickOut(release,{leg,key})
      assert.deepEqual(run.yaw,held.yaw,leg+' '+key+' at '+release)
    }
  }
})

test('archived projection · an early kick-out into F keeps flip speed through extension and still brakes as the feet come down',()=>{
  const old=kickOut(1200,{rotationVersion:8})
  const early=kickOut(1200),late=kickOut(1350)
  assert.ok(!old.result.ok)
  assert.deepEqual(early.yaw,late.yaw)
  for(const {result} of [early,late]){
    assert.ok(result.ok)
    assert.equal(result.shape,'pike')
    assert.equal(result.skill,'Triff half out')
    assert.equal(result.twist,.5)
  }
  assert.ok(early.rates[1300]>old.rates[1300]+150)
  assert.ok(early.rates[1300]<late.rates[1300])
  assert.ok(early.rates[1650]>late.rates[1650])
  for(let t=1205;t<=1350;t+=5){
    const loss=early.rates[t-5]-early.rates[t]
    assert.ok(loss>=0&&loss<10,'kick-out at '+t+' ms')
  }
})

test('archived projection · fast mount folds spend more drive in a wrap, including a last-second double full out',()=>{
  for(const [hurdle,out] of [[564,1005],[575,1000]]){
    const taps=[out,out+100,out+200,out+300]
    const run=rotationVersion=>projectedAttempt('Mount','KeyS',{hurdle,taps,open:out+300,rotationVersion})
    const old=run(5),now=run(9)
    assert.ok(old.ok&&old.twist>=1.95&&Math.round(old.flip)===3)
    assert.ok(!now.ok&&now.flip*360<1057)
    assert.ok(now.twist>1.95)
  }
})

test('archived projection · a pike cannot reuse the block by adding tuck just before the Rudy',()=>{
  for(const [hurdle,change,out] of [[556,null,1150],[565,660,1155],[566,660,1160],[575,660,1145]]){
    const inputs={hurdle,fold:'KeyS',change,taps:[out,out+100,out+200],open:out+120}
    if(hurdle===565){
      const old=projectedAttempt('Mount','KeyD',{...inputs,rotationVersion:7})
      assert.ok(old.ok&&old.shape==='pike'&&old.skill==='Triff Rudy out')
    }
    const r=projectedAttempt('Mount','KeyD',inputs)
    assert.equal(r.shape,'pike')
    assert.ok(r.twist>1.45)
    assert.ok(r.flip*360<1057)
    assert.equal(r.ok,false)
  }
})

test('archived projection · a full in leaves too little rotation for a triple half out in any mount shape',()=>{
  for(const key of ['KeyF','KeyD','KeyS','KeyA']){
    for(const first of [-115,135]){
      const r=projectedAttempt('Mount',key,{taps:[first,first<0?75:235,1350],open:1395})
      assert.ok(r.twist>=1.45)
      assert.ok(r.flip*360<1057,key+' '+r.flip)
    }
  }
})

test('archived projection · a dismount cannot fit three twists into three flips, even changing shapes or queuing on the flat bed',()=>{
  for(const spotter of [false,true])for(const key of ['KeyF','KeyD','KeyS','KeyA']){
    for(const taps of [[-115,75,175,275,375,475],[90,190,290,390,490,590],[220,320,420,520,620,720]]){
      const r=projectedAttempt('Dismount',key,{spotter,taps,open:1690,
        fold:key==='KeyF'?'KeyS':'KeyA',change:taps[0]<0?undefined:125})
      assert.ok(r.twist<3-15/360||r.flip*360<1057,`${key} ${r.twist} twists in ${r.flip} flips`)
    }
  }
})

test('archived projection · the flat bed supports a quad tuck but neither quad pike nor triple layout',()=>{
  const quad=projectedAttempt('Dismount','KeyS',{open:1535})
  assert.ok(quad.ok&&quad.shape==='tuck'&&Math.abs(quad.flip-4)<.02)
  for(const spotter of [false,true]){
    for(const taps of [[],[100,200],[1010,1110]]){
      const r=projectedAttempt('Dismount','KeyF',{spotter,taps})
      assert.ok(r.flip*360<1057)
    }
    for(const change of [undefined,900,935]){
      const r=projectedAttempt('Dismount','KeyD',{spotter,change,fold:'KeyS',open:1790})
      assert.ok(r.flip*360<1417)
    }
  }
})

test('a twist that interrupts extension onto F keeps the flip speed reached at the tap',()=>{
  for(const leg of ['Mount','Dismount'])for(const fold of ['KeyD','KeyS']){
    const results=[]
    for(const release of [1045,1050,1100]){
      let tapRate,first,twist
      const r=attempt(leg,'KeyF',{fold,change:100,taps:[1145],open:1295,observe(g,t){
        if(t===release)g.release(fold)
        if(t===1145)tapRate=speed(g)
        if(t>1145&&t<1245)assert.ok(Math.abs(speed(g)-tapRate)<1)
        if(g.twist>0)first??=t
        if(t===1450)twist=g.twist
      }})
      assert.equal(first,1250)
      assert.equal(twist,.5)
      results.push(r.flip*360)
    }
    assert.ok(Math.abs(results[1]-results[0])<15,results.join(' '))
    assert.ok(results[2]>results[1])
  }
})

test('both direct and straight-led pike half-outs connect across nearby release timings',()=>{
  for(const lead of [0,100,150]){
    const middle=lead===0?1255:lead===100?1195:1210
    for(const out of [middle-15,middle,middle+15]){
      const r=attempt('Mount',lead?'KeyF':'KeyD',{
        fold:lead?'KeyD':undefined,change:lead||undefined,taps:[out],open:out+(lead?150:45),
        observe(g,t){if(lead&&t===out+45)g.release('KeyD')}
      })
      assert.ok(r.ok,lead+' ms lead, tap at '+out)
      assert.equal(r.skill,'Triff half out')
      assert.equal(r.shape,'pike')
      assert.equal(r.twist,.5)
    }
  }
})

test('a lighter block and an early wrap can still fit 4½ twists into a double layout mount',()=>{
  const g=new TrialPass({legacyPuck:true},meter,clips)
  g.press('Space')
  until(g,g=>g.x>=-3.85)
  g.release('Space')
  until(g,g=>ms(g)===210)
  g.press('ArrowRight')
  until(g,g=>g.phase==='bed'&&ms(g)===60)
  assert.equal(Math.round(g.charge*100),91)
  g.release('ArrowRight')
  g.press('KeyF')
  until(g,g=>g.phase==='air')
  until(g,g=>g.phase!=='air',g=>{
    const t=ms(g)
    if(t<=810&&t%100===10)g.press('ArrowUp')
    if(t<=865&&t%100===65)g.release('ArrowUp')
    if(t===1530)g.release('KeyF')
  })
  assert.equal(g.phase,'bed')
  const [mount]=g.steps
  assert.equal(mount.shape,'straight')
  assert.equal(mount.twist,4.5)
  assert.ok(Math.abs(mount.flip-2)<.01)
})

test('the scaled flat block still supports quad tuck while layout and pike fall short of the next flip',()=>{
  const quad=attempt('Dismount','KeyS',{open:1560})
  assert.ok(quad.ok&&quad.shape==='tuck'&&Math.abs(quad.flip-4)<.02)
  for(const spotter of [false,true]){
    for(const taps of [[],[100,200],[1010,1110]]){
      const r=attempt('Dismount','KeyF',{spotter,taps})
      assert.ok(r.flip*360<1057)
    }
    for(const change of [0,95,150]){
      const r=attempt('Dismount',change?'KeyF':'KeyD',{spotter,change,fold:'KeyD',open:1790})
      assert.ok(r.flip*360<1417)
    }
  }
})

test('the 150 ms brake keeps 1.25% of the wrapped speed after a held layout, tuck or pike wrap',()=>{
  for(const leg of ['Mount','Dismount'])for(const fold of ['KeyD','KeyS',null]){
    const g=launch(leg)
    let entry,wrapped
    until(g,g=>ms(g)===1550,g=>{
      const t=ms(g)
      if(fold&&t===50)g.press(fold)
      if([350,450,550].includes(t)){g.press('ArrowUp');g.release('ArrowUp')}
      if(fold&&t===590)g.release(fold)
      if(t===1300)g.release('KeyF')
      // Pike and tuck have already slowed once more on returning to F.
      if(t===(fold?650:1200))wrapped=speed(g)
      if(t===1395)entry=speed(g)
      if(t===1450)assert.ok(speed(g)>entry*.1&&speed(g)<entry*.5)
    })
    assert.equal(g.twist,1.5)
    assert.ok(Math.abs(speed(g)/wrapped-.0125)<.0001)
  }
})

test('puck is explicit, live during a turn and straight-armed for a quarter',()=>{
  const g=launch()
  until(g,g=>ms(g)>=300)
  g.press('KeyA')
  g.press('ArrowUp',.25)
  g.release('ArrowUp')
  until(g,g=>g.twisting)
  assert.equal(g.twistShape,'puck')
  assert.equal(g.armFold,0)
  until(g,g=>!g.turns.length)
  assert.equal(g.twist,.25)
  until(g,g=>ms(g)>=650)
  g.press('ArrowUp')
  g.release('ArrowUp')
  until(g,g=>g.twisting)
  assert.equal(g.twistShape,'puck')
  assert.ok(frame(g,false).pose.elbow>115)
  g.release('KeyA')
  g.step()
  assert.equal(g.heldShape,'straight')
  assert.equal(g.turns[0].shape,'straight')
  until(g,g=>!g.turns.length)
  assert.equal(g.twist,.75)
})

test('changing puck during an early twist preserves the chest set across taps and lift-off',()=>{
  for(const amount of [.25,.5])for(const queued of [false,true])for(const puck of [false,true]){
    const g=new TrialPass({legacyPuck:true},meter,clips)
    g.press('Space')
    g.press('ArrowLeft')
    for(let i=0;i<555;i++)g.step()
    g.release('Space')
    g.press(puck?'KeyA':'KeyD')
    until(g,g=>g.phase==='bed'&&ms(g)===65)
    g.release('ArrowLeft')
    if(queued)g.press('ArrowUp',amount)
    let previous=frame(g,false).pose
    until(g,g=>g.phase==='air'&&ms(g)>=180,g=>{
      if(g.phase==='air'&&ms(g)===20&&!queued){
        const before=frame(g,false).pose
        g.press('ArrowUp',amount)
        assert.equal(frame(g,false).pose.lean,before.lean)
      }
      if(g.phase==='air'&&ms(g)===25){
        if(puck)g.release('KeyA')
        else g.press('KeyA')
      }
      const {pose}=frame(g,false)
      for(const key of ['lean','lumbar','middle','neck'])
        assert.ok(Math.abs(pose[key]-previous[key])<1.5,key+' snapped at '+ms(g)+' ms')
      previous=pose
    })
    assert.equal(g.twistGoal,amount)
  }
})

test('early twist taps retain their spacing across the plant and toe-off',()=>{
  // The arm choice depends on real button spacing, including in earlier 1× saves.
  for(const speed of [springDefaults.speed,.85,1])for(const [gap,bent] of [[170,true],[175,false]]){
    const g=new TrialPass({speed},meter,clips)
    until(g,g=>g.settingUp,example)
    g.press('ArrowUp')
    g.release('ArrowUp')
    const second=g.total+gap/1000*g.timeScale
    until(g,g=>g.total+1e-9>=second)
    g.press('ArrowUp')
    g.release('ArrowUp')
    until(g,g=>g.phase==='air')
    assert.equal(g.twistGoal,1)
    assert.equal(g.turns[0].cadenceFold,Number(bent))
    until(g,g=>ms(g)>=280)
    assert.equal(frame(g,false).pose.elbow>110,bent)
  }
})

test('all trial examples land by input alone, including Rudy out with F under S',()=>{
  for(const routine of [...Object.keys(routines),'rudy','spotter']){
    const g=livePass({...trialSettings,routine,spotter:routine==='spotter'},meter,clips)
    until(g,g=>g.ended,example)
    assert.deepEqual([g.outcome.zone,g.outcome.message],['A','Stuck it'],routine)
    assert.equal(g.inputs.filter(e=>e.key==='Space').length,2)
    assert.ok(g.contacts.every(c=>c.power))
    if(routine==='rudy'){
      assert.equal(g.steps[0].skill,'Triff Rudy out')
      assert.equal(g.steps[0].shape,'tuck')
      assert.equal(g.steps[1].skill,'Quad back')
      assert.equal(g.steps[1].shape,'tuck')
      assert.ok(g.steps[0].halves.every(h=>h.at>=2))
    }
    if(routine==='quad'){
      assert.deepEqual(g.steps.map(s=>[s.skill,s.shape]),[
        ['Triff half out','pike'],['Quad back','tuck']
      ])
    }
    if(!['puck','rudy','quad'].includes(routine))continue
    const [header,...rows]=runLog(g).trim().split('\n').map(JSON.parse)
    assert.equal(header.settings.rotationVersion,10)
    assert.equal(header.settings.speed,.85)
    const inputs=rows.filter(r=>r.type==='input')
    if(routine==='puck')assert.ok(inputs.some(r=>r.key==='KeyA'&&r.control==='Puck'))
    let previous
    visitPass(header.settings,meter,inputs,clips,pass=>{
      const s=frame(pass,false)
      if(previous&&s.flight)assert.ok(Object.values(between(previous,s,.5).pose).every(Number.isFinite))
      previous=s
      if(s.ended)return false
    })
    assert.deepEqual(previous.steps,g.steps)
    assert.deepEqual(previous.result,g.outcome)
  }
})

test('a version 4 pike Rudy still plays from its saved inputs after the Trial update',()=>{
  const g=new TrialPass({rotationVersion:4,routine:'rudy'},meter,clips)
  until(g,g=>g.ended,example)
  assert.equal(g.steps[0].skill,'Triff Rudy out')
  assert.equal(g.steps[0].shape,'pike')
  const [header,...rows]=runLog(g).trim().split('\n').map(JSON.parse)
  assert.equal(header.settings.rotationVersion,4)
  let saved
  visitPass(header.settings,meter,rows.filter(r=>r.type==='input'),clips,pass=>{
    saved=pass
    return !pass.ended
  })
  assert.deepEqual(saved.steps,g.steps)
  assert.deepEqual(saved.outcome,g.outcome)
})

test('trial touch players can hold F underneath pike and cannot select puck',()=>{
  const keys=new Set()
  let trial=true
  const p=pads((key,down)=>{if(down)keys.add(key);else keys.delete(key)},()=>trial)
  p.down(1,'KeyF')
  p.down(2,'KeyD')
  p.down(3,'ArrowUp')
  p.slide(2,'KeyF')
  assert.deepEqual([...keys],['KeyF','KeyD','ArrowUp'])
  p.slide(2,'KeyA')
  assert.deepEqual([...keys],['KeyF','KeyD','ArrowUp'])
  p.up(2);p.up(3)
  assert.deepEqual([...keys],['KeyF'])
  trial=false
  p.down(2,'KeyD')
  p.down(3,'KeyA')
  assert.deepEqual([...keys],['KeyF'])
})
