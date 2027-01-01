import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter,poses} from '../flight.js'
import {SpringFlight} from '../spring-flight.js'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {Pass} from './pass.js'
import {between,LivePass} from './presentation.js'
import {example,frame,replayIndex,visitPass} from './replay.js'
import {runLog} from './run-log.js'
import {pads} from './pads.js'
import {routines} from './routines.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const speed=g=>Math.abs(g.spin)*180/Math.PI
const ms=g=>Math.round(g.t*1000)
function until(g,stop,act=()=>{}){
  for(let i=0;i<2400&&!g.ended&&!stop(g);i++){act(g);g.step()}
  assert.ok(stop(g),g.notice||g.phase)
  return g
}
function launch(leg='Mount',shape='KeyF',release=true,settings={}){
  const g=new Pass(settings,meter,clips)
  until(g,g=>g.phase==='bed'&&g.nextLeg===leg&&ms(g)===60,example)
  if(release)g.release('ArrowRight')
  g.press(shape)
  return until(g,g=>g.phase==='air')
}

test('the live and replay clocks always run at 85% with automatic rebound',()=>{
  for(const settings of [{},{speed:1,auto:false,rotationVersion:4,flatBed:'deep'}]){
    const g=new LivePass(settings,meter,clips)
    assert.equal(g.settings.rotationVersion,12)
    assert.equal(g.settings.flatBed,'worlds')
    assert.ok(g.settings.auto)
    assert.equal(g.timeScale,.85)
    const review={frames:{length:2000},i:0,speed:1}
    g.press('Space')
    for(let i=0;i<60;i++){
      g.advance(1/60)
      review.i=replayIndex(review,1/60,g.timeScale)
    }
    assert.equal(Math.round(g.total/g.stepSize),170)
    assert.equal(Math.floor(review.i),170)
  }
})

test('the same block scales takeoff and base twist speed, with less on the incline',()=>{
  for(const leg of ['Mount','Spotter','Dismount']){
    const factor=leg==='Dismount'?.95:.91
    for(const key of ['KeyF','KeyS','KeyD']){
      const g=launch(leg,key,true,{spotter:leg==='Spotter'})
      until(g,g=>ms(g)===600)
      assert.equal(g.bedStrength,factor)
      assert.equal(g.blockDrive,g.blockCharge*factor)
      const base=SpringFlight.prototype.twistTiming.call(g,'straight')
      assert.ok(Math.abs(base.cruise/g.twistTiming('straight').cruise-factor)<1e-9)
    }
  }
})

test('finishing a held shape before releasing the arrow keeps the gradual loss of power within grace',()=>{
  for(const key of ['KeyF','KeyD','KeyS']){
    const rates=[90,95,100].map(at=>{
      const g=launch('Mount',key,false)
      until(g,g=>ms(g)===at)
      g.release('ArrowRight')
      until(g,g=>ms(g)===410)
      assert.equal(g.kicks,1)
      return speed(g)
    })
    for(let i=1;i<rates.length;i++)assert.ok(rates[i]<rates[i-1]&&rates[i]>rates[i-1]*.97,rates.join(' '))
    const late=launch('Mount',key,false)
    until(late,g=>ms(g)===105)
    late.release('ArrowRight')
    until(late,g=>ms(g)===410)
    assert.equal(late.flipped,false)
    assert.equal(speed(late),0)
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
        assert.ok(furthest-leg<.5,`${fold} ms pike reversed by ${furthest-leg}°`)
      }
      assert.ok(Math.abs(speed(g)-lastSpeed)<50,`${fold} ms pike at ${ms(g)} ms`)
      lastSpeed=speed(g)
    })
    assert.ok(g.pose.hip>100)
    const high=speed(g)
    assert.ok(high>704&&high<748)
    if(fold>=100)assert.ok(high>746)
  }
})

test('a pike already held at a late arrow release picks up speed within the grace window',()=>{
  for(const at of [45,95,100]){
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

test('Trampoline controls the wrap, recovery and opening after the scaled block',()=>{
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
    const folded=leg==='Mount'?525:510
    assert.equal(done-600,key==='KeyF'?710:folded)
    const ratio=t=>rates[t]/rates[600]
    if(key==='KeyF'){
      assert.ok(Math.abs(ratio(800)-1.06)<.001)
      assert.ok(Math.abs(ratio(1100)-1)<.001)
    }else{
      assert.ok(Math.abs(ratio(800)-.8)<.001)
      assert.ok(Math.abs(ratio(1250)-.64)<.001)
    }
    // A full layout wrap can still be running when F is released.
    const opened=Math.max(done,1280)+100
    assert.ok(Math.abs(rates[opened]/rates[opened-5]-.2)<.0001)
    assert.ok(Math.abs(rates[1540]/rates[opened]-1)<.0001)
  }
})

// Exercise the same bed releases, overlapping holds and twist taps as a
// player. Negative cases check actual motion before the landing verdict.
function attempt(leg,key,{spotter=false,taps=[],open,fold,change,observe}={}){
  const g=new Pass({spotter},meter,clips)
  until(g,g=>g.phase==='bed'&&g.nextLeg===leg&&ms(g)===60,example)
  g.release('ArrowRight')
  g.press(key)
  const tap=()=>{g.press('ArrowUp');g.release('ArrowUp')}
  until(g,g=>g.phase==='air',g=>{if(taps.includes(-ms(g)))tap()})
  until(g,g=>g.phase!=='air',g=>{
    const t=ms(g)
    if(taps.includes(t))tap()
    if(t===change)g.press(fold)
    if(t===open){
      if(fold)g.release(fold)
      g.release(key)
    }
    observe?.(g,t)
  })
  return g.steps.find(s=>s.leg===leg)??g.lastLanding
}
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
        if(t===1500)twist=g.twist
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
  const g=new Pass({},meter,clips)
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

test('letting go of F during linked twists preserves the flip through the last half turn',()=>{
  for(const leg of ['Mount','Dismount']){
    const held=launch(leg),released=launch(leg)
    let end
    for(let t=0;t<=1450;t+=5){
      for(const g of [held,released]){
        if([350,450,550].includes(t)){g.press('ArrowUp');g.release('ArrowUp')}
        if(g===released&&t===585)g.release('KeyF')
        if(g.twist===1.5)end??=t
      }
      if(!end||t<end+100){
        assert.equal(released.spin,held.spin)
        assert.equal(released.angle,held.angle)
      }else assert.ok(Math.abs(released.spin/held.spin-.2)<.0001)
      assert.equal(released.twist,held.twist)
      held.step()
      released.step()
    }
    assert.ok(end>585&&end<1350)
  }
})

test('a completed opening retains 20% of the current layout speed on both beds',()=>{
  for(const leg of ['Mount','Dismount'])for(const fold of ['KeyD','KeyS',null]){
    const g=launch(leg)
    let entry
    until(g,g=>ms(g)===1550,g=>{
      const t=ms(g)
      if(fold&&t===50)g.press(fold)
      if([350,450,550].includes(t)){g.press('ArrowUp');g.release('ArrowUp')}
      if(fold&&t===590)g.release(fold)
      if(t===1300)g.release('KeyF')
      if(t===1395)entry=speed(g)
      if(t===1400)assert.ok(Math.abs(speed(g)/entry-.2)<.0001)
    })
    assert.equal(g.twist,1.5)
    assert.ok(Math.abs(speed(g)/entry-.2)<.0001)
  }
})


test('early twist taps retain their spacing across the plant and toe-off',()=>{
  for(const [gap,bent] of [[170,true],[175,false]]){
    const g=new Pass({},meter,clips)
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

test('all examples land by input alone, including Rudy out with F under S',()=>{
  for(const routine of [...Object.keys(routines),'rudy','spotter']){
    const g=new LivePass({routine,spotter:routine==='spotter'},meter,clips)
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
    if(!['rudy','quad'].includes(routine))continue
    const [header,...rows]=runLog(g).trim().split('\n').map(JSON.parse)
    assert.equal(header.settings.rotationVersion,12)
    assert.equal(header.settings.speed,.85)
    const inputs=rows.filter(r=>r.type==='input')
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

test('touch players can hold F underneath pike and ignore unsupported shape keys',()=>{
  const keys=new Set()
  const p=pads((key,down)=>{if(down)keys.add(key);else keys.delete(key)})
  p.down(1,'KeyF')
  p.down(2,'KeyD')
  p.down(3,'ArrowUp')
  p.slide(2,'KeyF')
  assert.deepEqual([...keys],['KeyF','KeyD','ArrowUp'])
  p.slide(2)
  assert.deepEqual([...keys],['KeyF','KeyD','ArrowUp'])
  p.up(2);p.up(3)
  assert.deepEqual([...keys],['KeyF'])
  p.down(3)
  assert.deepEqual([...keys],['KeyF'])
})
