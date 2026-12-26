import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter,poses} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {pads} from '../dmt/pads.js'
import {feedback,guide,band,position,instructions} from './feedback.js'
import {jumpWindow,roundRunTime} from './entry.js'
import {matHeight,trackHeight} from '../dmt/course.js'
import {soleCenter} from '../dmt/landing.js'
import {geometry} from '../tumbling/motion.js'
import {entries,flightsFor,deck,handMat,rad,backward,tableLength,matLength} from './course.js'
import {Vault,controls} from './pass.js'
import {replay,frame,preview,skill,impact,fromBoard,advanceReplay,instruction} from './replay.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const create=athlete=>new Vault({athlete},meter,clips)
const near=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<=tolerance,a+' should be near '+b)
function tap(g,k='Space'){g.input(k);g.input(k,false)}
function until(g,predicate){
  while(!predicate(g)&&!g.done&&g.tick<2000)g.step()
  assert.ok(predicate(g),'unexpected '+g.phase+' at '+g.tick)
}
function run(g,entry){
  tap(g)
  const target=entries.find(e=>e.id===entry)
  g.input(target.round?'ArrowLeft':'ArrowRight')
  for(let i=0;i<4&&g.entry!==target;i++)tap(g,'ArrowUp')
  assert.equal(g.entry,target)
}
function approach(g,jump=0,release=0,lift=true){
  if(g.approaching&&g.jumpError>=jump-1e-9)tap(g)
  if(g.hand&&g.boardError>=release-1e-9)g.input(g.hand===1?'ArrowLeft':'ArrowRight',false)
  if(lift&&g.phase==='table'&&g.t>=.04-1e-9&&g.canLift)tap(g)
}
function launch({entry='yurchenko',athlete,shape,lift}={},jump=0,release=0){
  const g=create(athlete)
  run(g,entry)
  until(g,()=>{
    approach(g,jump,release,lift)
    if(shape&&g.phase==='board')g.input(shape)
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
    const g=create()
    const initial=frame(g)
    assert.equal(preview(g).support,'table')
    assert.deepEqual(frame(g),initial)
    const [board,hands,off]=turns[e.id].map(q=>q*Math.PI/2)
    const phases=new Set()
    run(g,e.id)
    until(g,()=>{
      approach(g)
      if(g.phase==='board')near(g.yaw,board)
      if(g.phase==='table'&&!phases.has('table'))near(g.yaw,hands)
      phases.add(g.phase)
      return g.phase==='air'
    })
    assert.deepEqual([...phases],['run','hurdle',...(e.round?['roundoff']:[]),'board','preflight','table','air'])
    near(g.yaw,off)
    assert.equal(backward(e),Math.cos(off)<0)
    near(g.twist,0)
    near(g.twistGoal,0)
    if(e.kas){
      assert.equal(guide(frame(g),()=>'↑')[0],'↑ twice for a full twist')
      tap(g,'ArrowUp')
      assert.equal(guide(frame(g),()=>'↑')[0],'↑ again for a full twist')
      tap(g,'ArrowUp')
    }
    tap(g,'ArrowUp')
    assert.ok(finish(g).ok)
    near(g.result.twists,e.kas?1.5:.5)
    near(g.yaw,off+g.result.twists*2*Math.PI)
  }
})

test('the runway, round-off, moving springboard and table meet the posed hands and socks',()=>{
  for(const {id} of entries){
    const g=create()
    let x=g.x,y=g.airY,depth=0,hands=0,lead=0
    assert.ok(x>=-25&&x<-20)
    run(g,id)
    until(g,()=>{
      approach(g)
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
    const g=create()
    let before=g.x
    run(g,entry)
    until(g,()=>{
      if(g.phase==='board')return true
      before=g.x
      approach(g)
      return false
    })
    near((g.x-before)/g.stepSize,speed,.18)
    // The study uses the midpoint of the hands, even during a staggered plant.
    until(g,()=>{approach(g);return g.phase==='table'})
    const plantTime=g.total
    const b=geometry(meter,g.pose,g.yaw,g.angle)
    near(Math.atan2(g.airY-g.tableHeight,b.handX)/rad,plant,3)
    until(g,()=>{
      approach(g)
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

test('example inputs produce the advertised shape and rotation on both tables',()=>{
  let cases=0
  for(const e of entries)for(const f of flightsFor(e))for(const athlete of ['male','female']){
    const name=[e.id,f.id,athlete].join(' ')
    const {game:g,frames}=replay(create(athlete),{entry:e,flight:f})
    near(g.tableHeight,athlete==='female'?1.25:1.35)
    assert.equal(g.outcome?.ok,true,name+' '+g.outcome?.message)
    assert.equal(g.result.flips,f.flips,name)
    assert.equal(g.result.shape,f.fold??'layout',name)
    assert.equal(g.result.twists,f.twists??0,name)
    assert.equal(frames.length,g.tick+1)
    assert.ok(frames.at(-1).done)
    assert.ok(frames.some(s=>s.matDent>0),name)
    assert.equal(g.footfalls,g.landing.steps.length)
    near(g.vx,0)
    cases++
  }
  assert.equal(cases,122)
})

test('the double pike leaves time to open even near both sides of the jump and board windows',()=>{
  for(const e of entries.filter(e=>flightsFor(e).some(f=>f.id==='double-pike'))){
    for(const athlete of ['male','female'])for(const error of [-jumpWindow,jumpWindow]){
      const g=launch({entry:e.id,athlete,shape:'KeyD'},error,error)
      until(g,()=>g.opening!=null&&g.opening<=0)
      assert.ok(g.duration-g.t>=.175,[e.id,athlete,error,g.duration-g.t].join(' '))
      g.input('KeyD',false)
      assert.ok(finish(g).ok,g.outcome.message)
      assert.equal(g.result.flips,2)
    }
  }
})

test('an early or missed jump stops the run. Mistiming the board costs power, carrying through gives no flip',()=>{
  const early=create(),late=create()
  tap(early)
  early.advance(.4)
  tap(early)
  assert.equal(finish(early).message,'Early jump')
  tap(late)
  assert.equal(finish(late).message,'Missed the jump')
  assert.equal(late.footfalls,0)
  const good=launch(),weak=launch({},.105,.15),miss=launch({},0,Infinity)
  assert.ok(good.peak>weak.peak&&weak.peak>miss.peak)
  assert.ok(good.vx<weak.vx)
  assert.ok(Math.abs(good.spin)>Math.abs(weak.spin))
  near(miss.charge,0)
  assert.ok(Math.abs(miss.spin)<Math.abs(weak.spin))
  assert.ok(finish(miss).ok)
  assert.equal(miss.result.flips,0)
  assert.match(feedback(miss),/Release Back earlier/)
  assert.deepEqual(frame(replay(miss).game),frame(miss))
})

test('opening early, late or never changes the outcome of a full power double pike',()=>{
  for(const [time,message] of [[.56,'Under-rotated'],[.80,'Over-rotated'],[.9,'Open earlier'],[null,'Open earlier']]){
    const g=launch({shape:'KeyD'})
    if(time){
      until(g,()=>g.t>=time)
      g.input('KeyD',false)
    }
    assert.equal(finish(g).message,message)
    if(message==='Under-rotated')assert.match(feedback(g),/Pike.*longer/)
    assert.equal(g.phase,'miss')
    assert.equal(g.landing,undefined)
  }
  const stepped=launch({entry:'handspring'},.11,.11)
  assert.ok(finish(stepped).ok)
  assert.ok(stepped.footfalls>0)
  const unbalanced=launch({entry:'tsukahara'},.12,.12)
  assert.equal(finish(unbalanced).message,'Lost balance')
  assert.ok(unbalanced.fall)
})

test('opening between one and two flips gives a choice of corrections',()=>{
  const g=launch({athlete:'female',shape:'KeyD'})
  until(g,()=>g.t>=.32)
  g.release('KeyD')
  assert.deepEqual(guide(frame(g),k=>k),['Opening'])
  assert.equal(finish(g).message,'Over-rotated')
  assert.equal(g.result.flips,1)
  assert.match(feedback(g),/Pike longer for two flips.*less charge for one/)
  const retry=fromBoard(g)
  retry.press('KeyD')
  tap(retry)
  until(retry,()=>retry.phase==='air'&&retry.opening<=0)
  retry.release('KeyD')
  assert.ok(finish(retry).ok)
  assert.equal(retry.result.flips,2)
})

test('holding and releasing a shape redistributes a fixed launch impulse',()=>{
  const g=launch()
  const spin=g.spin
  until(g,()=>g.t>.16)
  near(g.rotation,spin)
  g.input('KeyS')
  until(g,()=>g.t>.32)
  const tucked=Math.abs(g.rotation)
  assert.ok(tucked>2*Math.abs(spin))
  g.input('KeyD')
  until(g,()=>g.t>.48)
  assert.equal(g.action,'pike')
  assert.ok(Math.abs(g.rotation)<tucked&&Math.abs(g.rotation)>Math.abs(spin))
  g.input('KeyD',false)
  assert.equal(g.heldShape,'tuck')
  g.input('KeyS',false)
  until(g,()=>g.t>.64)
  near(g.spin,spin)
  assert.ok(Math.abs(g.rotation)<Math.abs(spin),'the open arms brake the rotation')
  assert.equal(g.action,'straight')
})

test('twists have preparation and braking, use shape inertia and reserve time for landing',()=>{
  const g=launch(),straight=launch(),fold=launch({shape:'KeyA'})
  tap(g,'ArrowUp')
  tap(fold,'ArrowUp')
  assert.ok(fold.turns[0].cruise>g.turns[0].cruise)
  const duration=fold.turns[0].end
  until(fold,()=>fold.twisting)
  assert.equal(fold.turns[0].shape,'puck')
  fold.input('KeyA',false)
  until(fold,()=>fold.turns[0].shape==='straight')
  near(fold.turns[0].end,duration)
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
  assert.match(feedback(g),/last twist/)
  tap(straight,'ArrowUp')
  near(straight.twistGoal,0)
  assert.equal(instruction(frame(straight),straight.inputs.at(-2)),'Twist earlier')
})

test('every recorded input replays identically, including after a change of playback cadence',()=>{
  const g=launch({entry:'handspring'})
  for(let i=0;i<3;i++){
    tap(g,'ArrowUp')
    g.advance(.13)
  }
  finish(g)
  const {frames,game,marks}=replay(g)
  assert.deepEqual(marks.map(e=>e.action),['Run','Forward','Jump','Flip','Lift','½ twist','½ twist','½ twist'])
  assert.equal(frames[marks[2].tick].phase,'run')
  assert.equal(frames[marks[3].tick].phase,'board')
  assert.equal(frames[marks[4].tick].phase,'table')
  near(frames[marks[4].tick].t,.04)
  assert.deepEqual(game.inputs,g.inputs)
  assert.deepEqual(frames.at(-1),frame(g))
  assert.equal(skill(g),'Handspring · front layout · 1½ twists')
  for(const hz of [30,60,144]){
    const copy=create()
    let i=0
    for(let n=0;!copy.done&&n<hz*16;n++){
      copy.advance(1/hz,()=>{
        while(g.inputs[i]?.tick===copy.tick){
          const e=g.inputs[i++]
          copy.input(e.key,e.down,e.cancel,e.amount)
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

test('a mid-stride change preserves the sprint. The turn stays live through springboard contact',()=>{
  const g=create(),reference=create()
  tap(g)
  tap(reference)
  const changes=new Map([
    [120,['ArrowLeft','yurchenko']],[200,['ArrowUp','roundoff-half']],
    [250,['ArrowRight','handspring']],[320,['ArrowUp','tsukahara']],
    [375,['ArrowUp','half-on']],[450,['ArrowLeft','yurchenko']]
  ])
  while(g.jumpError<0){
    const change=changes.get(g.tick)
    if(change){
      tap(g,change[0])
      assert.equal(g.entry.id,change[1])
    }
    for(const key of ['x','airY','vx','pose','legs'])assert.deepEqual(g[key],reference[key])
    g.step()
    reference.step()
  }
  g.input('ArrowLeft')
  tap(g)
  assert.equal(g.approaching,false)
  tap(g,'ArrowRight')
  assert.equal(g.entry.id,'yurchenko')
  until(g,()=>g.phase==='board')
  tap(g,'ArrowUp')
  assert.equal(g.entry.id,'roundoff-half')
  until(g,()=>{approach(g);return g.phase==='air'})
  assert.ok(finish(g).ok)
  assert.equal(skill(g),'Round-off ½ on · front layout')
  assert.deepEqual(frame(replay(g).game),frame(g))
})

test('holding through Jump, recharging late and cancelling give distinct impulses',()=>{
  const full=launch({shape:'KeyD'})
  const single=create(),cancel=create()
  for(const g of [single,cancel]){
    tap(g)
    tap(g,'ArrowLeft')
    until(g,()=>g.jumpError>=0)
    tap(g)
    until(g,()=>g.boardError>=-.26-1e-9)
    g.input('ArrowLeft')
    until(g,()=>g.boardError>=-1e-9)
    g.input('ArrowLeft',false,g===cancel)
    if(g===single)g.input('KeyD')
    tap(g)
    until(g,()=>g.phase==='air')
  }
  near(full.charge,1)
  near(single.charge,.52)
  near(cancel.charge,0)
  assert.ok(full.spin<single.spin&&single.spin<cancel.spin)
  assert.ok(finish(cancel).ok)
  assert.equal(cancel.result.flips,0)
  assert.deepEqual(frame(replay(cancel).game),frame(cancel))
  for(const g of [full,single]){
    until(g,()=>g.opening!=null&&g.opening<=0)
    g.input('KeyD',false)
    assert.ok(finish(g).ok)
  }
  assert.equal(skill(full),'Yurchenko · Double back pike')
  assert.equal(skill(single),'Yurchenko · back pike')
})

test('the same block can become a layout, double tuck or double pike in the air',()=>{
  const layout=launch(),tuck=launch(),pike=launch()
  for(const [g,key] of [[tuck,'KeyS'],[pike,'KeyD']]){
    near(g.spin,layout.spin)
    assert.deepEqual(g.origin,layout.origin)
    until(g,()=>g.t>=.02)
    g.input(key)
    until(g,()=>g.opening!=null&&g.opening<=0)
    g.input(key,false)
    assert.equal(g.heldShape,undefined)
    assert.ok(finish(g).ok)
    const {game,frames,marks}=replay(g)
    assert.deepEqual(game.inputs,g.inputs)
    assert.deepEqual(frames.at(-1),frame(g))
    assert.equal(marks.at(-1).down,false)
    assert.equal(marks.at(-1).key,key)
  }
  assert.ok(finish(layout).ok)
  assert.equal(skill(layout),'Yurchenko · back layout')
  assert.equal(skill(tuck),'Yurchenko · Double back tuck')
  assert.equal(skill(pike),'Yurchenko · Double back pike')
})

test('a Double Mini approach transfers at the same wall times and a bare Jump is enough to vault',()=>{
  // Same five edges as Double Mini's first front layout in the browser.
  function play(key,start,stop,lift){
    const g=create('female')
    tap(g)
    let now=0
    const to=ms=>{g.advance((ms-now)/1000);now=ms}
    if(key&&start<3798){to(start);g.press(key)}
    to(3798)
    const stripe=position(g.jumpError)
    assert.ok(stripe>=band[0]&&stripe<=band[1])
    tap(g)
    if(key&&start>=3798){to(start);g.press(key)}
    if(key){to(stop);g.release(key)}
    if(lift){to(5080);tap(g)}
    assert.ok(finish(g).ok,g.outcome.message)
    return g
  }
  const basic=play(),front=play('ArrowRight',3402,4713,true)
  assert.equal(basic.result.flips,0)
  assert.equal(front.outcome.message,'Stuck it')
  assert.equal(skill(front),'Handspring · front layout')
  const after=play('ArrowRight',3868,4713,true)
  assert.deepEqual(after.result,front.result)
  const back=play('ArrowLeft',3868,4970,true)
  assert.equal(skill(back),'Yurchenko · back layout')
  assert.equal(back.outcome.message,'Stuck it')
  const passive=play('ArrowLeft',3402,4970,false)
  assert.ok(passive.footfalls>0)
  assert.ok(back.peak>passive.peak)
  near(back.spin,passive.spin)
  assert.match(feedback(passive),/Lift/)
})

test('the last stride locks the round-off, leaving time for a hand turn and a buffered twist',()=>{
  const g=create()
  tap(g)
  until(g,()=>g.jumpError>=0)
  tap(g)
  until(g,()=>g.t>=roundRunTime)
  assert.equal(g.press('ArrowLeft'),false)
  assert.equal(g.entry.id,'handspring')
  assert.ok(g.press('ArrowRight'))
  until(g,()=>g.phase==='board')
  tap(g,'ArrowUp')
  assert.equal(g.entry.id,'tsukahara')
  until(g,()=>g.boardError>=-1e-9)
  g.release('ArrowRight')
  until(g,()=>g.phase==='preflight')
  tap(g,'ArrowUp')
  tap(g,'ArrowUp')
  assert.equal(g.entry.id,'tsukahara')
  near(g.twistGoal,0)
  near(g.twist,0)
  tap(g)
  until(g,()=>g.phase==='air')
  near(g.twistGoal,1)
  near(g.twist,0)
  assert.ok(finish(g).ok)
  assert.equal(g.result.twists,1)
})

test('release the pike on the visible cue at different frame rates, with no flight selection',()=>{
  for(const fps of [30,60,120]){
    const g=create('female'),queue=new Map(),followed=new Set()
    tap(g)
    g.press('ArrowLeft')
    for(let i=0;i<fps*13&&!g.done;i++){
      const [cue,key]=guide(frame(g),k=>k)
      if(key&&!followed.has(cue)){
        followed.add(cue)
        queue.set(i+Math.round(.2*fps),key)
      }
      const due=queue.get(i)
      if(due==='Space')tap(g)
      if(due==='ArrowLeft'){
        g.release(due)
        g.press('KeyD')
      }
      if(due==='KeyD')g.release(due)
      g.advance(1/fps)
    }
    assert.ok(g.done&&g.outcome.ok,fps+' Hz '+g.outcome?.message)
    assert.equal(skill(g),'Yurchenko · Double back pike')
    assert.equal(g.powered,true)
  }
})

test('two thumbs can jump through a charge and slide between shapes without losing Lift',()=>{
  const g=create('female')
  const pad=pads((key,down)=>g.input(key,down),controls)
  pad.down(1,'Space')
  pad.up(1)
  pad.down(2,'ArrowLeft')
  pad.down(3,'ArrowRight')
  assert.equal(pad.owns(3),false)
  until(g,()=>g.jumpError>=0)
  pad.down(4,'Space')
  pad.up(4)
  until(g,()=>g.boardError>=0)
  assert.equal(g.hand,1)
  pad.up(2)
  near(g.charge,1)
  assert.equal(g.canCharge('ArrowLeft'),false)
  pad.down(5,'KeyA')
  pad.down(6,'Space')
  assert.equal(g.heldShape,'puck')
  assert.ok(g.powered)
  pad.slide(5,'KeyD')
  assert.equal(g.heldShape,'pike')
  assert.ok(g.keys.has('Space'))
  pad.up(6)
  until(g,()=>g.phase==='air'&&g.opening<=0)
  pad.up(5)
  assert.ok(finish(g).ok)
  assert.equal(skill(g),'Yurchenko · Double back pike')
})

test('a delayed key-up opens on the original tick and cannot revise a touchdown',()=>{
  function open(lag){
    const g=launch({shape:'KeyD',athlete:'female'})
    until(g,()=>g.opening<=.02)
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    clock.at(0)
    for(let ms=12;ms<65+lag;ms+=12)clock.at(ms)
    clock.at(65+lag)
    clock.release(g,'KeyD',65)
    clock.at(2000)
    finish(g)
    return g
  }
  const exact=open(0)
  assert.equal(skill(exact),'Yurchenko · Double back pike')
  for(const lag of [35,65,90]){
    const delayed=open(lag)
    assert.deepEqual(delayed.inputs,exact.inputs)
    assert.deepEqual(frame(delayed),frame(exact))
    assert.deepEqual(frame(replay(delayed).game),frame(exact))
  }
  const g=launch({shape:'KeyD'})
  const clock=inputClock(dt=>g.advance(dt),()=>g)
  let time=0
  clock.at(0)
  while(!g.outcome)clock.at(time+=20)
  const {lastLanding,inputs}=g
  clock.release(g,'KeyD',time-80)
  assert.equal(g.lastLanding,lastLanding)
  assert.equal(g.inputs,inputs)
})

test('Puck is an explicit held shape. A twist out of Tuck starts straight',()=>{
  const a=launch({shape:'KeyA'})
  until(a,()=>a.opening<=0)
  a.release('KeyA')
  assert.ok(finish(a).ok)
  assert.equal(a.result.shape,'puck')
  const s=launch({shape:'KeyS'})
  tap(s,'ArrowUp')
  assert.equal(s.turns[0].shape,'straight')
  s.press('KeyA')
  until(s,()=>s.twisting)
  assert.equal(s.turns[0].shape,'puck')
})

test('two quarter taps complete a half twist and one leaves a sideways landing',()=>{
  for(const n of [1,2]){
    const g=launch()
    for(let i=0;i<n;i++){
      g.press('ArrowUp',.25)
      g.release('ArrowUp')
    }
    finish(g)
    near(g.result.twists,.25*n)
    if(n===1)assert.equal(g.outcome.message,'Sideways landing')
    else assert.ok(g.outcome.ok)
    assert.deepEqual(frame(replay(g).game),frame(g))
  }
})

test('From board keeps the actual entry and errors but no Lift, shape or queued twist',()=>{
  const fresh=create('female')
  assert.equal(fromBoard(fresh),null)
  const uncharged=launch({},0,Infinity)
  finish(uncharged)
  assert.equal(fromBoard(uncharged),null)
  for(const error of [-.13,0,.15]){
    const g=create('female')
    run(g,'roundoff-half')
    until(g,()=>g.jumpError>=-.115)
    tap(g)
    tap(g)
    g.press('KeyS')
    until(g,()=>{
      if(g.hand&&g.boardError>=error-1e-9)g.release('ArrowLeft')
      if(g.phase==='preflight'&&!g.pendingTurns.length)tap(g,'ArrowUp')
      return g.phase==='air'
    })
    assert.equal(g.twistGoal,.5)
    assert.equal(g.powered,true)
    finish(g)
    const log=g.inputs
    const retry=fromBoard(g)
    assert.equal(retry.phase,'preflight')
    assert.equal(retry.entry,g.entry)
    near(retry.hurdleQuality,g.hurdleQuality)
    near(retry.boardQuality,g.boardQuality)
    near(retry.charge,g.charge)
    assert.equal(retry.powered,false)
    assert.equal(retry.canLift,true)
    assert.equal(retry.keys.size,0)
    assert.equal(retry.pendingTurns.length,0)
    tap(retry)
    until(retry,()=>retry.phase==='air')
    near(retry.spin,g.spin)
    assert.deepEqual(retry.origin,g.origin)
    near(retry.twistGoal,0)
    finish(retry)
    assert.deepEqual(frame(replay(retry).game),frame(retry))
    assert.equal(g.inputs,log)
    const next=fromBoard(retry)
    near(next.boardQuality,retry.boardQuality)
    assert.equal(next.tick,fromBoard(g).tick)
  }
})

test('the same earned run can go from a missed double pike to a layout or a stuck double',()=>{
  const attempt=launch({shape:'KeyD',athlete:'female'})
  until(attempt,()=>attempt.t>=.55)
  attempt.release('KeyD')
  assert.equal(finish(attempt).message,'Under-rotated')
  const layout=fromBoard(attempt),double=fromBoard(attempt)
  tap(layout)
  assert.ok(finish(layout).ok)
  assert.equal(skill(layout),'Yurchenko · back layout')
  double.press('KeyD')
  tap(double)
  until(double,()=>double.phase==='air'&&double.opening<=0)
  double.release('KeyD')
  assert.equal(finish(double).message,'Stuck it')
  assert.equal(skill(double),'Yurchenko · Double back pike')
  assert.deepEqual(double.origin,attempt.origin)
  assert.deepEqual(layout.origin,attempt.origin)
  assert.deepEqual(frame(replay(double).game),frame(double))
})

test('the single pike example distinguishes choosing Back from charging it later',()=>{
  const entry=entries.find(e=>e.id==='yurchenko')
  const flight=flightsFor(entry).find(f=>f.id==='pike')
  const {route,recipe}=instructions({entry,flight})
  assert.equal(route,'Run → Tap Back → Jump')
  assert.match(recipe,/52%/)
  const {frames,marks}=replay(create(),{entry,flight})
  const arrows=marks.filter(e=>e.key==='ArrowLeft')
  assert.deepEqual(arrows.map(e=>instruction(frames[e.tick],e)),['Tap Back','Hold Back','Release Back'])
  near(frames[arrows.at(-1).tick].charge,.52)
  const pike=marks.find(e=>e.key==='KeyD')
  assert.deepEqual(guide(frames[pike.tick],k=>k),['Hold Pike · tap Lift','Space'])
})

test('1× replay has the same rhythm as live input, including slow folds and faster landings',()=>{
  const entry=entries.find(e=>e.id==='yurchenko')
  const flight=flightsFor(entry).find(f=>f.id==='double-pike')
  const review=replay(create('female'),{entry,flight})
  const {game,frames}=review
  const live=create('female')
  review.index=0
  let seconds=0,elapsed=0
  for(const edge of game.inputs){
    while(live.tick<edge.tick){
      seconds+=live.stepSize/live.timeScale
      live.step()
    }
    review.index=advanceReplay(review,seconds-elapsed,1)
    elapsed=seconds
    near(review.index,edge.tick)
    near(review.times[edge.tick],seconds)
    live.input(edge.key,edge.down,edge.cancel,edge.amount)
  }
  while(!live.done){
    seconds+=live.stepSize/live.timeScale
    live.step()
  }
  assert.deepEqual(frame(live),frames.at(-1))
  for(const speed of ['1','.5','.25','.1','real']){
    const total=speed==='real'?live.total:seconds/Number(speed)
    review.index=0
    for(let t=0;t+1/30<total;t+=1/30)review.index=advanceReplay(review,1/30,speed)
    assert.ok(review.index<frames.length-1)
    assert.equal(advanceReplay(review,1/30,speed),frames.length-1)
    assert.deepEqual(live.result,game.result)
  }
})
