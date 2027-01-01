import test from 'node:test'
import assert from 'node:assert/strict'
import {Pass} from './pass.js'
import {bodyMeter,standing} from '../flight.js'
import {impulseRate} from '../timed-flight.js'
import {springDefaults} from '../spring-flight.js'
import {inputClock} from '../input-clock.js'
import {along,fromBed,barHeight,bed,bedWidth,bedLength,mat,flatHeight,hinge,corner,zone,mountArea,returnArea} from './course.js'
import {MiniBed,block,transfer,displacement,contactPlane} from './rebound.js'
import {example,frame,replay,stepFrame} from './replay.js'
import {passSkills} from './skills.js'
import {impact,sample as soundSample} from './sound.js'
import {stride} from './stride.js'
import {createAthlete} from '../../pose/athlete.js'
import {measure} from '../anatomy.js'

const meter=bodyMeter()
const make=(options={})=>new Pass(options,meter)
const near=(v,target,eps=1e-6)=>assert.ok(Math.abs(v-target)<eps,v+' ≠ '+target)
function until(g,check,input=()=>{}){
  for(let i=0;i<3200;i++){
    if(check(g))return g
    input(g)
    g.step()
  }
  assert.fail(g.phase+' '+g.notice+' at '+g.total)
}
function hurdle(x=-3.85,options={}){
  const g=make(options)
  g.press('Space')
  until(g,s=>s.x>=x||s.ended)
  g.release('Space')
  return g
}
const bedContact=g=>until(g,s=>s.phase==='bed')
const complete=g=>until(g,s=>s.ended)
const power=g=>{g.press('Space');return g}
const rad=Math.PI/180

test('open-ended course dimensions use length along the inclined webbing',()=>{
  near(Math.hypot(corner,flatHeight-bed(0)),hinge)
  near(along(fromBed(bedLength)),2.85)
  near(bedWidth,.92)
  near(bed(0),.45)
  near(bed(corner),.70)
  for(const s of [.15,.90,1.1,1.29,2,2.85])near(along(fromBed(s)),s)
  assert.ok(mountArea(fromBed(1.08))&&returnArea(fromBed(1.08)))
  assert.ok(!mountArea(2)&&!returnArea(.5))
  assert.deepEqual([-.1,.1,.71,3.19,3.25,4.1,6.1].map(d=>zone(mat+d)),['','B','A','A','B','C',''])
})
test('full approach accelerates and the release window marks reachable white webbing',()=>{
  const g=make()
  assert.ok(g.x<-19)
  g.press('Space')
  g.advance(.8)
  assert.ok(g.vx>2&&g.vx<5)
  assert.equal(g.phase,'run')
  for(const x of [g.window.early,-4,-3.8,-3.5,g.window.late]){
    const h=hurdle(x)
    assert.ok(h.total/h.timeScale>3.15&&h.total/h.timeScale<3.4)
    assert.equal(h.phase,'hurdle')
    assert.ok(h.v>0&&h.vx>6)
    complete(h)
    assert.ok(h.outcome.ok)
    assert.ok(along(h.contacts[0].x)>.13&&along(h.contacts[0].x)<.90)
  }
})
test('an early, late or absent release is a physical miss and the athlete settles',()=>{
  for(const [x,reason] of [[-8,'Hurdle too early'],[-5,'Hurdle too early'],[-2,'Hurdle too late'],[-.7,'Hurdle too late'],[0,'Runway ended']]){
    const g=complete(hurdle(x))
    assert.equal(g.outcome.message,reason)
    assert.equal(g.contacts.length,0)
    g.advance(3)
    assert.ok(Number.isFinite(g.fall.y)&&g.fall.y>0)
    assert.ok(Math.abs(g.fall.angle)>.45)
  }
})
test('hurdle, flat bed and landing use distinct contacts with no horizontal target snap',()=>{
  const a=complete(power(hurdle(-4.36))),b=complete(power(hurdle(-3.22)))
  for(const g of [a,b]){
    assert.deepEqual(g.contacts.map(c=>c.leg),['Mount','Dismount'])
    near(g.contacts[1].x,g.steps[0].x)
    assert.equal(g.outcome.zone,'A')
    assert.ok(g.contacts.every(c=>c.duration>=.12&&c.duration<.23&&c.depth>.28&&c.depth<.55))
    assert.ok(g.steps[0].peak>3.25&&g.steps[0].peak<3.5)
  }
  assert.ok(b.contacts[0].x-a.contacts[0].x>.5)
  assert.ok(b.contacts[1].x-a.contacts[1].x>.25)
  assert.ok(b.plant-a.plant>.08)
})
test('late setup and flat-bed taps queue the correct amounts for the next takeoff',()=>{
  const g=hurdle()
  until(g,s=>s.leg==='Mount'&&s.phase==='air'&&s.duration-s.t<=.075)
  g.press('ArrowUp',.25)
  g.release('ArrowUp')
  bedContact(g)
  assert.equal(g.steps[0].twist,0)
  assert.equal(g.twistQueued,1)
  g.press('ArrowUp')
  g.release('ArrowUp')
  assert.equal(g.twistQueued,2)
  assert.equal(g.twistGoal,0)
  until(g,s=>s.phase==='air')
  assert.equal(g.twistGoal,.75)
  complete(g)
  assert.equal(g.outcome.ok,true)
  assert.equal(g.lastLanding.twist,.75)
  assert.equal(g.twistQueued,0)
})
test('the actual spring graph drives both stroke and release and remains above the floor',()=>{
  const g=bedContact(hurdle())
  assert.ok(g.dynamics instanceof MiniBed)
  assert.equal(g.dynamics.athlete.mass,70)
  assert.equal(g.surface.heights.length,40)
  assert.ok(g.dynamics.grid.springs.length>100)
  let n=0,max=0
  while(g.phase==='bed'&&n++<70){
    g.step()
    if(g.phase!=='bed')break
    const sheet=displacement(g.surface,along(g.plant),0)
    const bottom=g.airY-g.sole.height
    const support=g.status==='rebound'?g.bodyHeight-contactPlane:sheet
    near(bottom,bed(g.plant)+support)
    near(g.x+g.sole.dx,g.plant)
    near(g.depth,Math.max(0,-sheet))
    max=Math.max(max,g.depth)
    assert.ok(g.airY-g.sole.height>.1)
  }
  assert.equal(g.phase,'air')
  near(g.contacts[0].depth,max)
  assert.ok(max>.25&&max<.4)
})
test('the first punch lifts both arms, braces the knees and moves through separation without pausing',()=>{
  const g=bedContact(hurdle())
  assert.ok(g.pose.shoulder>95&&g.pose.shoulder<125)
  const up=[]
  let highestBend=0
  until(g,s=>s.phase==='air',s=>{
    highestBend=Math.max(highestBend,s.pose.knee)
    if(s.stage==='rebound'&&s.depth<.05)up.push(s.airY)
    assert.ok(s.pose.shoulder>=s.touch.shoulder)
  })
  assert.ok(highestBend>=25&&highestBend<35)
  assert.ok(up.length>=4)
  up.push(g.airY)
  for(let i=1;i<up.length;i++)assert.ok(up[i]>up[i-1]+.005)
  near(g.pose.knee,0)
  near(g.pose.shoulder,180)
  assert.ok(g.duration>1.6&&g.duration<1.7)
})
test('Run and Jump stay manual, then every bed supplies exactly one powered rebound',()=>{
  const idle=make()
  idle.advance(.5)
  assert.equal(idle.phase,'ready')
  for(const spotter of [false,true]){
    const options={spotter}
    const automatic=complete(hurdle(-3.85,options))
    assert.equal(automatic.outcome.ok,true)
    assert.deepEqual(automatic.inputs.map(e=>[e.key,e.down]),[['Space',true],['Space',false]])
    assert.equal(automatic.contacts.length,spotter?3:2)
    assert.ok(automatic.contacts.every(c=>c.power))
    const tapped=hurdle(-3.85,options)
    until(tapped,g=>g.phase==='air')
    complete(power(tapped))
    assert.deepEqual(tapped.contacts,automatic.contacts)
    assert.deepEqual(tapped.steps,automatic.steps)
    assert.deepEqual(tapped.outcome,automatic.outcome)
  }
  assert.ok(Math.abs(block(7,-2))>Math.abs(block(5,-2)))
})
test('travel responds to lean, remaining approach speed and foot sweep',()=>{
  const v=(tilt,vx,spin,leg='Dismount')=>transfer(leg,2,vx,tilt,spin,6.8,springDefaults.strictness).vx
  assert.ok(v(-10,1,0)>v(0,1,0)&&v(0,1,0)>v(10,1,0))
  assert.ok(v(0,1,3)>v(0,1,-3))
  assert.ok(v(0,1.4,0)>v(0,.7,0))
  assert.ok(Math.abs(v(0,1,0,'Spotter'))<.1)
})
test('holding through takeoff costs no charge, releasing too early never spins automatically',()=>{
  const g=hurdle()
  g.press('ArrowRight')
  until(g,h=>h.phase==='air'&&h.t>=.07)
  near(g.charge,1)
  near(g.angle,0)
  g.release('ArrowRight')
  g.step()
  assert.ok(g.blockCharge>.72&&g.blockCharge<1)
  near(g.spin,impulseRate({spin:0,pendingSpin:-g.blockCharge*g.fullSpin*g.rates.neutral}),.00001)
  const early=hurdle()
  early.press('ArrowLeft')
  for(let i=0;i<50;i++)early.step()
  early.release('ArrowLeft')
  until(early,h=>h.count===1)
  near(early.armed,0)
  near(early.spin,0)
})
test('run position and directional charge advance independently through the hurdle',()=>{
  for(const key of ['ArrowLeft','ArrowRight']){
    const g=make()
    g.press('Space')
    until(g,s=>s.x>=-6.1)
    g.press(key)
    until(g,s=>s.x>=-3.85)
    const run=frame(g)
    assert.ok(run.run&&run.charge>.5&&run.charge<.7)
    assert.equal(run.hand,key==='ArrowLeft'?1:-1)
    assert.equal(run.canRelease,false)
    g.release('Space')
    near(frame(g).charge,run.charge)
    bedContact(g)
    near(frame(g).charge,1)
    assert.ok(frame(g).canRelease)
    g.release(key)
    near(frame(g).armed,run.hand)
    assert.equal(frame(g).canRelease,false)
    complete(g)
    near(g.steps[0].flip,1,.03)
    assert.equal(g.steps[0].direction,key==='ArrowLeft'?'back':'front')
  }
  const entry=frame(bedContact(hurdle(-3.85,{spotter:true})))
  assert.equal(entry.canRelease,false)
})

function mount(key,{x=-3.85,arrow='ArrowRight',late=0}={}){
  const g=hurdle(x)
  g.press(arrow)
  bedContact(g)
  g.press(key)
  if(late)until(g,s=>s.phase==='air'&&s.t>=late)
  g.release(arrow)
  return until(g,s=>s.phase==='air'&&s.t>=.25)
}
test('early and late releases inside grace each spend one impulse, with the same rate in either direction',()=>{
  for(const key of ['KeyF','KeyD','KeyS']){
    const early=mount(key),late=mount(key,{late:.09}),other=mount(key,{arrow:'ArrowLeft'})
    near(early.spin,-other.spin,.0001)
    assert.equal(early.kicks,1)
    assert.equal(late.kicks,1)
    assert.ok(Math.abs(early.angle)>Math.abs(late.angle))
    assert.ok(Math.abs(early.spin)>Math.abs(late.spin))
    const peak=Math.abs(early.spin)
    early.release(key)
    until(early,g=>g.t>=.40)
    assert.ok(Math.abs(early.spin)<peak/4)
    early.press(key)
    until(early,g=>g.t>=.55)
    assert.ok(Math.abs(early.spin)<peak)
  }
})
test('a double Arabian pike still lands on the flat bed after a late fold',()=>{
  const g=hurdle()
  g.press('ArrowLeft')
  bedContact(g)
  g.release('ArrowLeft')
  until(g,s=>s.phase==='air'&&s.t>=.04)
  g.press('KeyF')
  for(let i=0;i<23;i++)g.step()
  g.press('ArrowUp')
  g.release('ArrowUp')
  until(g,s=>s.twist===.5)
  g.release('KeyF')
  for(let i=0;i<19;i++)g.step()
  g.press('KeyD')
  for(let i=0;i<100;i++)g.step()
  g.release('KeyD')
  bedContact(g)
  const [mount]=g.steps
  assert.equal(mount.to,'feet')
  assert.equal(mount.shape,'pike')
  assert.equal(mount.direction,'back')
  near(mount.twist,.5)
  near(mount.flip*360,720,20)
})
test('releasing an arrow past the post-takeoff grace window generates no rotation',()=>{
  const g=hurdle()
  g.press('ArrowRight')
  bedContact(g)
  g.press('KeyD')
  until(g,s=>s.phase==='air'&&s.t>=.13)
  assert.equal(g.canRelease,false)
  g.release('KeyD')
  until(g,s=>s.t>=.25)
  near(g.spin,0)
  g.release('ArrowRight')
  g.step()
  assert.equal(g.flipped,false)
  near(g.spin,0)
  assert.equal(g.kicks,0)
})
test('one or two linked half turns use one temporary layout boost',()=>{
  const one=mount('KeyF'),two=mount('KeyF')
  const speed=Math.abs(one.spin)
  for(const g of [one,two]){
    g.press('ArrowUp')
    g.release('ArrowUp')
    until(g,s=>s.t>=.38)
    near(Math.abs(g.spin),speed*1.06,.002)
  }
  two.press('ArrowUp')
  two.release('ArrowUp')
  until(two,s=>s.t>=.49)
  near(Math.abs(two.spin),speed*1.06,.002)
  for(const g of [one,two]){
    until(g,s=>s.t>=1.2)
    near(Math.abs(g.spin),speed,.01)
  }
  near(one.twist,.5)
  near(two.twist,1)
})

test('the spotter pass adds a straight entry before two half-outs',()=>{
  const g=until(make({spotter:true}),s=>s.ended,example)
  assert.deepEqual(g.contacts.map(c=>c.leg),['Entry','Spotter','Dismount'])
  const [entry,first,second]=g.steps
  near(entry.flip,0)
  assert.ok(Math.abs(first.x-entry.x)<.2)
  assert.deepEqual([first.skill,second.skill],['Half out','Triple back half out'])
  assert.deepEqual([first.shape,second.shape],['pike','tuck'])
  assert.deepEqual([first.direction,second.direction],['front','back'])
  for(const [skill,turns] of [[first,2],[second,3]]){
    near(skill.flip,turns,.02)
    near(skill.twist,.5)
    assert.equal(skill.twistShape,'straight')
  }
  assert.ok(g.steps.every(s=>s.peak>3.25&&s.peak<4))
  assert.equal(g.outcome.zone,'A')
  assert.equal(g.outcome.message,'Stuck it')
})
test('open timing changes the real landing angle, and holding tuck through contact misses',()=>{
  const attempt=ms=>{
    const g=hurdle()
    g.press('ArrowRight')
    bedContact(g)
    g.release('ArrowRight')
    g.press('KeyS')
    until(g,s=>s.ended||s.steps.length>0,s=>{
      if(s.phase==='air'&&Math.round(s.t*1000)===ms)s.release('KeyS')
    })
    return g
  }
  const a=attempt(785),b=attempt(815)
  assert.ok(a.steps[0].tilt>0&&b.steps[0].tilt<0)
  assert.ok(a.plant>b.plant+.20)
  const closed=attempt(-1)
  assert.equal(closed.phase,'miss')
  assert.ok(Math.abs(signedDegrees(closed.angle))>10||closed.notice.includes('shape'))
  closed.advance(2)
  assert.ok(closed.fall.y>0)
})
function signedDegrees(a){return Math.atan2(Math.sin(a),Math.cos(a))/rad}
test('a stale arrow keyup can rewind over launch on the same mini bed',()=>{
  const delayed=late=>{
    const g=hurdle()
    g.press('ArrowLeft')
    bedContact(g)
    g.press('KeyD')
    const clock=inputClock(t=>g.advance(t),()=>g)
    clock.at(0)
    clock.at(180)
    if(late)clock.at(255)
    clock.release(g,'ArrowLeft',215)
    clock.at(445)
    assert.ok(g.dynamics instanceof MiniBed)
    return g
  }
  const a=delayed(true),b=delayed(false)
  for(const k of ['x','airY','spin','angle','vx','v','total'])near(a[k],b[k])
  assert.deepEqual(a.inputs,b.inputs)
})
test('the recorded keys reproduce the same landing, including on a retry after a crash',()=>{
  const g=complete(hurdle(-6))
  g.reset()
  const done=until(g,s=>s.ended,example)
  const play=replay(g.settings,meter,done.inputs)
  assert.deepEqual(play.at(-1).result,done.outcome)
  assert.deepEqual(play.at(-1).steps,done.steps)
  assert.ok(play.some(f=>f.phase==='bed'&&f.depth>.23))
  assert.ok(play.every(f=>Number.isFinite(f.airY)&&Number.isFinite(f.x)))
})
test('replay preserves the quarter twist amount from a recorded tap',()=>{
  const g=until(hurdle(),s=>s.leg==='Mount'&&s.phase==='air')
  g.press('ArrowUp',.25)
  g.release('ArrowUp')
  complete(g)
  assert.ok(g.outcome.ok)
  assert.equal(g.steps[0].twist,.25)
  assert.match(passSkills(g.steps),/^¼ twist\s+\//)
  const frames=replay(g.settings,meter,g.inputs)
  assert.deepEqual(frames.at(-1).steps,g.steps)
  assert.deepEqual(frames.at(-1).result,g.outcome)
})
test('the running rig alternates planted feet and airborne strides',()=>{
  const g=make(),rig=createAthlete()
  let contact=false,plants=0,highest=0
  g.press('Space')
  for(let i=0;i<545;i++){
    g.step()
    if(i<160)continue
    const legs=stride(g)
    rig.applyPose(g.pose,true,0,legs)
    const gap=Math.max(0,legs.hipHeight+measure(rig).minY)
    if(!contact&&gap<.005)plants++
    contact=gap<.005
    highest=Math.max(gap,highest)
  }
  assert.ok(plants>=6)
  assert.ok(highest>.08&&highest<.28)
  rig.applyPose(standing,true)
  assert.ok(measure(rig).center.y>0)
})

test('the open ends have only corner ties and the unloaded sheet sleeps without stored velocity',()=>{
  const g=bedContact(hurdle())
  const {grid}=g.dynamics
  const fixed=grid.springs.filter(s=>s.kind==='out')
  assert.ok(fixed.length>20)
  assert.ok(fixed.every(s=>Math.abs(s.anchor[2])>bedWidth*.5))
  assert.ok(fixed.every(s=>s.A.j===0||s.A.j===grid.nZ-1))
  until(g,h=>h.phase==='air'&&h.ring>0)
  assert.ok(g.surface.heights.some(y=>y!==0))
  until(g,h=>!h.ring)
  assert.ok(g.surface.heights.every(y=>y===0))
  assert.ok(grid.nodes.every(n=>n.vel.every(v=>v===0)&&n.omega.every(v=>v===0)))
})

test('input timestamps produce the same launch and landing at different display rates',()=>{
  function play(rate){
    const g=make()
    const clock=inputClock(t=>g.advance(t),()=>g)
    const changes=[[0,'Space',true],[3271,'Space',false],[3290,'ArrowRight',true],
      [4059,'ArrowRight',false]]
    let i=0
    for(let n=0;n<12*rate&&!g.ended;n++){
      const now=n*1000/rate
      while(i<changes.length&&changes[i][0]<=now){
        const [stamp,key,down]=changes[i++]
        if(down){clock.at(stamp,true);g.press(key)}
        else clock.release(g,key,stamp)
      }
      clock.at(now)
    }
    assert.equal(g.outcome?.zone,'A')
    assert.ok(Math.abs(g.steps[0].flip-1)<.04)
    return {steps:g.steps,contacts:g.contacts,inputs:g.inputs}
  }
  const reference=play(60)
  for(const hz of [24,30,90,120,144])assert.deepEqual(play(hz),reference)
})

test('focus loss cancels a held arrow on replay without manufacturing a flip',()=>{
  const g=hurdle()
  g.press('ArrowRight')
  bedContact(g)
  g.clearKeys()
  complete(g)
  assert.equal(g.steps[0].flip,0)
  assert.ok(g.inputs.at(-1).cancel)
  const frames=replay(g.settings,meter,g.inputs)
  assert.deepEqual(frames.at(-1).steps,g.steps)
  assert.deepEqual(frames.at(-1).result,g.outcome)
  assert.ok(frames.some(s=>s.keys.has('ArrowRight')))
  assert.ok(!frames.at(-1).keys.has('ArrowRight'))
})

test('the leading edge cannot sink through the floor pad on a very short hurdle',()=>{
  for(const x of [-4.84,-4.78,-4.65,-4.54,-4.4]){
    const g=bedContact(hurdle(x))
    let low=Infinity
    while(g.phase==='bed'){
      low=Math.min(low,bed(0)+displacement(g.surface,0,0))
      g.step()
    }
    assert.ok(low>barHeight,low+' m at '+x)
    assert.equal(g.phase,'air')
    assert.ok(g.contacts[0].duration<.25)
  }
})

test('replay preserves every 5 ms tick and the sounds follow real contacts',()=>{
  const samples=replay({},meter)
  const effects=[]
  near(stepFrame,.005)
  for(let i=1;i<samples.length;i++){
    const a=samples[i-1],b=samples[i]
    near(b.total-a.total,stepFrame)
    const e=impact(a,b)
    if(e)effects.push(e[0])
  }
  assert.deepEqual(effects.filter(name=>name!=='step'),['plant','spring','plant','spring','foam'])
  assert.equal(impact(samples[700],samples[200]),undefined)
  assert.equal(impact(samples[207],samples[700]),undefined)
  for(const name of ['step','plant','spring','foam','fall']){
    const audio=soundSample(name,44100)
    assert.ok(audio.every(value=>Number.isFinite(value)&&Math.abs(value)<1))
    assert.ok(audio.some(value=>value>.1))
  }
})
