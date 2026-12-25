import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter,poses} from '../flight.js'
import {matHeight,trackHeight} from '../dmt/course.js'
import {soleCenter} from '../dmt/landing.js'
import {geometry} from '../tumbling/motion.js'
import {entries,flightsFor,deck,handMat,rad,backward,tableLength,matLength} from './course.js'
import {Vault} from './pass.js'
import {replay,frame,preview,skill,impact} from './replay.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const create=options=>new Vault(options,meter,clips)
const near=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<=tolerance,a+' should be near '+b)
function tap(g,k='Space'){g.input(k);g.input(k,false)}
function until(g,predicate){
  while(!predicate(g)&&!g.done&&g.tick<2000)g.step()
  assert.ok(predicate(g),'unexpected '+g.phase+' at '+g.tick)
}
function launch(options={},hurdle=0,block=0){
  const g=create(options)
  tap(g)
  until(g,()=>{
    if(g.timing?.error>=(g.phase==='run'?hurdle:block)-1e-9)tap(g)
    return g.phase==='air'
  })
  return g
}
function finish(g){
  until(g,()=>g.done)
  return g.outcome
}

test('all nine entries use the right board direction, hand turn and release direction',()=>{
  // Quarter turns in world coordinates. A side-on hand plant finishes
  // squaring the shoulders on the table, independently of flight twists.
  const turns={
    handspring:[0,0,0],tsukahara:[0,-1,-2],'half-on':[0,2,2],kasamatsu:[0,1,2],'full-on':[0,4,4],
    yurchenko:[2,2,2],'roundoff-half':[2,4,4],'roundoff-three-quarter':[2,5,6],'roundoff-full':[2,6,6]
  }
  assert.deepEqual(entries.map(e=>e.id),Object.keys(turns))
  for(const e of entries){
    const g=create({entry:e.id})
    const initial=frame(g)
    assert.equal(preview(g).support,'table')
    assert.deepEqual(frame(g),initial)
    const [board,hands,off]=turns[e.id].map(q=>q*Math.PI/2)
    const phases=new Set()
    tap(g)
    until(g,()=>{
      if(g.timing?.error>=0)tap(g)
      if(g.phase==='board')near(g.yaw,board)
      if(g.phase==='table'&&!phases.has('table'))near(g.yaw,hands)
      phases.add(g.phase)
      return g.phase==='air'
    })
    assert.deepEqual([...phases],['run','hurdle',...(e.round?['roundoff']:[]),'board','preflight','table','air'])
    near(g.yaw,off)
    assert.equal(backward(e),Math.cos(off)<0)
    near(g.twist,0)
    near(g.twistGoal,e.kas?1:0)
    tap(g,'ArrowUp')
    assert.ok(finish(g).ok)
    near(g.result.twists,e.kas?1.5:.5)
    near(g.yaw,off+g.result.twists*2*Math.PI)
  }
})

test('the runway, round-off, moving springboard and table meet the posed hands and socks',()=>{
  for(const {id} of entries){
    const g=create({entry:id})
    let x=g.x,y=g.airY,depth=0,hands=0,lead=0
    assert.ok(x>=-25&&x<-20)
    tap(g)
    until(g,()=>{
      if(g.timing?.error>=0)tap(g)
      if(g.phase==='run')return false
      if(g.phase==='air')return true
      if(g.phase!=='hurdle'||g.t>0){
        assert.ok(g.x>=x-.0001&&g.x-x<.058,id+' discontinuity at '+g.phase+' '+g.t)
        assert.ok(Math.abs(g.airY-y)<.035,id+' height at '+g.t)
      }
      x=g.x;y=g.airY
      const b=geometry(meter,g.pose,g.yaw,g.angle,g.legs)
      assert.ok(y-b.height>=trackHeight-1e-6,id+' runway')
      if(g.support==='runway'||g.support==='table'){
        const runway=g.support==='runway'
        near(x+b.leadX,runway?g.plan.link.palm:g.plan.hand)
        near(y-Math.max(b.palm,b.finger),runway?handMat:g.tableHeight)
        if(runway){
          hands++
          if(Math.abs(b.leadX-b.handX)>.002)lead++
        }else{
          near(b.palm,b.finger,.002)
          assert.ok(g.pose.wrist<=108)
        }
      }
      if(g.support==='board'){
        const sign=g.entry.round?-1:1
        const tilt=g.angle/rad+(g.entry.round?360:0)
        const p=g.pose,roll=g.profile(p.hip-p.knee-p.ankle+sign*tilt)
        near(x+b.ankle+sign*(soleCenter-roll.dx),g.plan.board)
        near(y-b.height,deck-g.depth)
        depth=Math.max(depth,g.depth)
      }
      if(g.phase==='preflight'){
        assert.ok(y-b.height>=deck-1e-6)
        assert.ok(y-Math.max(b.palm,b.finger)>=g.tableHeight-.005)
      }
      return false
    })
    assert.equal(hands>0,!!g.entry.round)
    if(g.entry.round)assert.ok(lead>=6&&lead<=10&&hands>2*lead)
    assert.ok(depth>.05&&depth<.07)
    near(g.depth,0)
  }
})

test('full-power approaches, contact and second flight stay in elite measurement ranges',()=>{
  // Means and spreads from table 3 in the 2022 national finals study.
  for(const [entry,speed,plant,contact,release,trajectory,peak] of [
    ['handspring',7.80,27.79,.15,81.76,49.81,3.09],
    ['tsukahara',7.45,39.80,.15,82.17,44.84,2.95],
    ['yurchenko',5.61,41.57,.16,76.82,40.46,2.86]
  ]){
    const g=create({entry})
    let before=g.x
    tap(g)
    until(g,()=>{
      if(g.phase==='board')return true
      before=g.x
      if(g.timing?.error>=0)tap(g)
      return false
    })
    near((g.x-before)/g.stepSize,speed,.18)
    // The study uses the midpoint of the hands, even during a staggered plant.
    until(g,()=>g.phase==='table')
    const plantTime=g.total
    const b=geometry(meter,g.pose,g.yaw,g.angle)
    near(Math.atan2(g.airY-g.tableHeight,b.handX)/rad,plant,3)
    until(g,()=>{
      if(g.timing?.error>=0)tap(g)
      return g.phase==='air'
    })
    near(g.total-plantTime,contact,.02)
    near(Math.atan2(g.airY-g.tableHeight,g.plan.hand-g.x)/rad,release,2)
    near(Math.atan2(g.v,g.vx)/rad,trajectory,2)
    near(g.peak,peak,.09)
    const {origin,vx,spin}=g
    while(!g.outcome){
      g.step()
      if(g.phase==='air'){
        near(g.x,origin.x+vx*g.t)
        near(g.airY,origin.y+origin.v*g.t-4.905*g.t*g.t)
        near(g.spin,spin)
      }
    }
    assert.ok(g.outcome.ok)
    assert.ok(g.result.duration>.9&&g.result.duration<1.05)
    assert.ok(g.landing.support>tableLength&&g.landing.support<tableLength+matLength)
  }
})

test('all selectable examples finish the advertised shape and rotation on both tables',()=>{
  let cases=0
  for(const e of entries)for(const f of flightsFor(e))for(const athlete of ['male','female']){
    const name=[e.id,f.id,athlete].join(' ')
    const {game:g,frames}=replay(create({entry:e.id,flight:f.id,athlete}),true)
    near(g.tableHeight,athlete==='female'?1.25:1.35)
    assert.equal(g.outcome?.ok,true,name+' '+g.outcome?.message)
    assert.equal(g.result.flips,f.flips,name)
    assert.equal(g.result.shape,f.fold??'layout',name)
    assert.equal(g.result.twists,g.twistGoal,name)
    assert.equal(frames.length,g.tick+1)
    assert.ok(frames.at(-1).done)
    assert.ok(frames.some(s=>s.matDent>0),name)
    assert.equal(g.footfalls,g.landing.steps.length)
    near(g.vx,0)
    cases++
  }
  assert.equal(cases,90)
})

test('the double pike leaves time to open even near the edges of both green bands',()=>{
  for(const e of entries.filter(e=>flightsFor(e).some(f=>f.id==='double-pike'))){
    for(const athlete of ['male','female'])for(const error of [-.065,.065]){
      const g=launch({entry:e.id,athlete,flight:'double-pike'},error,error)
      until(g,()=>g.opening!=null&&g.opening<=0)
      assert.ok(g.duration-g.t>=.175,[e.id,athlete,error,g.duration-g.t].join(' '))
      tap(g)
      assert.ok(finish(g).ok,g.outcome.message)
      assert.equal(g.result.flips,2)
    }
  }
})

test('a missed hurdle stops the run and a weak block changes the actual flight',()=>{
  const early=create(),late=create()
  tap(early)
  early.advance(.4)
  tap(early)
  assert.equal(finish(early).message,'Early hurdle')
  tap(late)
  assert.equal(finish(late).message,'Missed the hurdle')
  assert.equal(late.footfalls,0)
  const good=launch(),weak=launch({},.105,.105),miss=launch({},0,Infinity)
  assert.ok(good.peak>weak.peak&&weak.peak>miss.peak)
  assert.ok(good.vx<weak.vx&&weak.vx<miss.vx)
  assert.ok(Math.abs(good.spin)>Math.abs(weak.spin))
  assert.equal(finish(miss).message,'Missed the block')
  assert.ok(miss.fall)
  assert.ok(Number.isFinite(miss.fall.y))
  assert.deepEqual(frame(replay(miss).game),frame(miss))
})

test('the flight preset cannot rescue a bad opening or a non-foot landing',()=>{
  for(const [time,message] of [[.18,'Under-rotated'],[.72,'Over-rotated'],[null,'Open earlier']]){
    const g=launch({flight:'tuck'})
    if(time){
      until(g,()=>g.t>=time)
      tap(g)
    }
    assert.equal(finish(g).message,message)
    assert.equal(g.phase,'miss')
    assert.equal(g.landing,undefined)
  }
  const stepped=launch({entry:'handspring'},.09,.09)
  assert.ok(finish(stepped).ok)
  assert.ok(stepped.footfalls>0)
  const unbalanced=launch({entry:'tsukahara'},.10,.10)
  assert.equal(finish(unbalanced).message,'Lost balance')
  assert.ok(unbalanced.fall)
})

test('holding and releasing a shape redistributes a fixed launch impulse',()=>{
  const g=launch()
  const spin=g.spin
  until(g,()=>g.t>.16)
  near(g.rotation,spin)
  g.input('KeyS')
  until(g,()=>g.t>.32)
  assert.ok(Math.abs(g.rotation)>1.9*Math.abs(spin))
  g.input('KeyD')
  until(g,()=>g.t>.48)
  assert.equal(g.action,'pike')
  assert.ok(Math.abs(g.rotation)<1.9*Math.abs(spin))
  g.input('KeyD',false)
  assert.equal(g.heldShape,'tuck')
  g.input('KeyS',false)
  until(g,()=>g.t>.64)
  near(g.spin,spin)
  near(g.rotation,spin)
  assert.equal(g.action,'straight')
})

test('twists have preparation and braking, use shape inertia and reserve time for landing',()=>{
  const g=launch(),straight=launch(),fold=launch({flight:'tuck'})
  tap(g,'ArrowUp')
  tap(fold,'ArrowUp')
  assert.ok(fold.turns[0].cruise>g.turns[0].cruise)
  // Opening early must not switch an already committed puck twist
  // to the faster straight turn used by a layout.
  tap(fold)
  until(fold,()=>fold.twisting)
  assert.equal(fold.turns[0].shape,'puck')
  until(fold,()=>!fold.turns.length)
  near(fold.twist,.5)
  until(g,()=>!g.preparing)
  near(g.twist,0)
  const yaw=g.startYaw
  for(let i=0;i<20;i++)tap(g,'ArrowUp')
  assert.equal(g.twistGoal,3)
  assert.equal(g.notice,'Twist earlier')
  let previous=0
  until(g,()=>{
    if(g.phase!=='air')return true
    const speed=(g.twist-previous)/g.stepSize
    assert.ok(speed>=0&&speed<=4.25)
    previous=g.twist
    near(g.yaw,yaw+2*Math.PI*g.twist)
    until(straight,()=>straight.tick===g.tick)
    near(g.airY,straight.airY)
    near(g.x,straight.x)
    return g.t>=g.twistDeadline
  })
  near(g.twist,3)
  tap(g,'ArrowUp')
  assert.equal(g.turns.length,0)
  assert.ok(finish(g).ok)
  assert.equal(skill(g),'Yurchenko · back layout · 3 twists')
})

test('every recorded input replays identically, including after a change of playback cadence',()=>{
  const g=launch({entry:'handspring'})
  for(let i=0;i<3;i++){
    tap(g,'ArrowUp')
    g.advance(.13)
  }
  finish(g)
  const {frames,game,marks}=replay(g)
  assert.deepEqual(marks.map(e=>e.action),['Run','Hurdle','Block','½ twist','½ twist','½ twist'])
  assert.equal(frames[marks[1].tick].phase,'run')
  assert.equal(frames[marks[2].tick].phase,'table')
  near(frames[marks[2].tick].t,.04)
  assert.deepEqual(game.inputs,g.inputs)
  assert.deepEqual(frames.at(-1),frame(g))
  assert.equal(skill(g),'Handspring · front layout · 1½ twists')
  for(const hz of [30,60,144]){
    const copy=create({entry:'handspring'})
    let i=0
    for(let n=0;!copy.done&&n<hz*16;n++){
      copy.advance(1/hz,()=>{
        while(g.inputs[i]?.tick===copy.tick){
          const e=g.inputs[i++]
          copy.input(e.key,e.down)
        }
      })
    }
    assert.deepEqual(frame(copy),frame(g))
  }
  const sounds=frames.map((s,i)=>impact(frames[i-1],s)?.[0]).filter(Boolean)
  for(const s of ['step','plant','spring','foam'])assert.ok(sounds.includes(s))
  assert.equal(impact(frames[900],frames[680]),undefined)
  assert.equal(impact(frames[0],frames[700]),undefined)
})
