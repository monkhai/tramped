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
  const g=new TrialPass(settings,meter,clips)
  until(g,g=>g.phase==='bed'&&g.nextLeg===leg&&ms(g)===60,example)
  if(release)g.release('ArrowRight')
  g.press(shape)
  return until(g,g=>g.phase==='air')
}

test('the optional flight keeps the Worlds run, chest setup, bed timing and unshaped launch',()=>{
  const original=livePass(worlds,meter,clips),trial=livePass(trialSettings,meter,clips)
  assert.equal(original.settings.rotationVersion,2)
  assert.equal(trial.settings.rotationVersion,4)
  assert.equal(original.timeScale,1)
  assert.equal(trial.timeScale,springDefaults.speed)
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

test('live Trial and replay use the Trampoline clock while older saves keep real time',()=>{
  for(const settings of [trialSettings,{...trialSettings,rotationVersion:3,speed:1}]){
    const g=livePass(settings,meter,clips)
    assert.ok(g.trial)
    const pace=settings.speed??springDefaults.speed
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
  for(const fold of [0,5,45,90,95,100,105,110,175]){
    const g=launch('Mount',fold?'KeyF':'KeyD')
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
        assert.ok(furthest-leg<3,`${fold} ms pike reversed by ${furthest-leg}°`)
      }
      assert.ok(Math.abs(speed(g)-lastSpeed)<50,`${fold} ms pike at ${ms(g)} ms`)
      lastSpeed=speed(g)
    })
    assert.ok(g.pose.hip>100)
    assert.ok(speed(g)>774&&speed(g)<854)
    if(fold>=100)assert.ok(speed(g)>850)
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
    assert.ok(speed(g)>550)
  }
})

test('layout matches Trampoline on both beds and archived full-out triples keep their flight',()=>{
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

test('both flights share the Trampoline Rudy clocks, temporary layout boost and 1.25% exit',()=>{
  for(const leg of ['Mount','Dismount'])for(const key of ['KeyD','KeyS','KeyF']){
    const g=launch(leg)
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
    assert.equal(done-600,key==='KeyF'?710:490)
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
    const g=new TrialPass({},meter,clips)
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
  for(const speed of [springDefaults.speed,1])for(const [gap,bent] of [[170,true],[175,false]]){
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

test('all trial examples land by input alone, including Rudy out with F under D',()=>{
  for(const routine of [...Object.keys(routines),'rudy','spotter']){
    const g=livePass({...trialSettings,routine,spotter:routine==='spotter'},meter,clips)
    until(g,g=>g.ended,example)
    assert.deepEqual([g.outcome.zone,g.outcome.message],['A','Stuck it'],routine)
    assert.equal(g.inputs.filter(e=>e.key==='Space').length,2)
    assert.ok(g.contacts.every(c=>c.power))
    if(routine==='rudy'){
      assert.equal(g.steps[0].skill,'Triff Rudy out')
      assert.equal(g.steps[0].shape,'pike')
      assert.equal(g.steps[1].skill,'Quad back')
      assert.equal(g.steps[1].shape,'tuck')
      assert.ok(g.steps[0].halves.every(h=>h.at>=2))
    }
    if(routine!=='puck'&&routine!=='rudy')continue
    const [header,...rows]=runLog(g).trim().split('\n').map(JSON.parse)
    assert.equal(header.settings.rotationVersion,4)
    assert.equal(header.settings.speed,springDefaults.speed)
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

test('trial touch players can hold F underneath pike and puck without stealing another finger',()=>{
  const keys=new Set()
  let trial=true
  const p=pads((key,down)=>{if(down)keys.add(key);else keys.delete(key)},()=>trial)
  p.down(1,'KeyF')
  p.down(2,'KeyD')
  p.down(3,'ArrowUp')
  p.slide(2,'KeyF')
  assert.deepEqual([...keys],['KeyF','KeyD','ArrowUp'])
  p.slide(2,'KeyA')
  assert.deepEqual([...keys],['KeyF','ArrowUp','KeyA'])
  p.up(2);p.up(3)
  assert.deepEqual([...keys],['KeyF'])
  trial=false
  p.down(2,'KeyD')
  p.down(3,'KeyA')
  assert.deepEqual([...keys],['KeyF'])
})
