import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {Pass} from './pass.js'
import {frame,replay,replayIndex,stepFrame,example} from './replay.js'
import {stroke,dipReading} from './examples.js'
import {flatTension,rollingSole} from './flat-bed.js'
import {MiniBed,displacement} from './rebound.js'
import {drawIn,offsetAt} from './apparatus.js'
import {bed,along,fromBed,bedLength,bedWidth} from './course.js'
import {lesson} from '../../mobile/dmt/coach.mjs'

const meter=bodyMeter()
const near=(n,target,tolerance=1e-7)=>assert.ok(Math.abs(n-target)<=tolerance,`${n} ≠ ${target}`)
const until=(g,stop,act=()=>{})=>{
  for(let i=0;i<2400&&!stop(g);i++){act(g);g.step()}
  assert.ok(stop(g),g.notice||g.phase)
  return g
}
function approach(key){
  const g=new Pass({},meter)
  g.press('Space')
  until(g,g=>g.x>=-3.85)
  g.release('Space')
  until(g,g=>g.phase==='air'&&g.v<0)
  if(key)g.press(key)
  return until(g,g=>g.phase==='bed')
}

test('both plants release on the first unloaded step',()=>{
  const g=new Pass({},meter)
  until(g,s=>s.phase==='bed',example)
  near(g.timeScale,.85)
  for(const leg of ['Mount','Dismount']){
    assert.equal(g.nextLeg,leg)
    const start=g.total
    let extension=0,unloaded=0
    until(g,s=>s.phase==='air',s=>{
      assert.ok(s.extension>=extension)
      extension=s.extension
      example(s)
      if(!s.touching){
        unloaded++
        assert.ok(s.v>7.5)
        assert.equal(s.stage,'rebound')
        near(extension,1)
      }
    })
    assert.equal(unloaded,1)
    const contact=g.contacts.at(-1)
    near(g.timeScale,.85)
    near(g.total-start,contact.duration+stepFrame)
    near(contact.duration,leg==='Mount'?.155:.19,.006)
    assert.ok(contact.launch>7.9)
    until(g,s=>s.ended||s.phase==='bed',example)
  }
  assert.equal(g.outcome.message,'Stuck it')
  assert.equal(g.outcome.zone,'A')
  assert.ok(Math.abs(g.outcome.tilt)<5)
  const frames=replay(g.settings,meter,g.inputs)
  assert.deepEqual(frames.at(-1).steps,g.steps)
  const {bed,depth,duration,flight,peak}=stroke(frames)
  const bottom=bed.find(s=>s.depth===depth)
  near(depth,.526,.005)
  near(bottom.t,.09,.0051)
  near(duration,.19,.0051)
  near(flight,1.74,.006)
  near(peak,3.52,.02)
  assert.equal(dipReading(bottom).motion,'53 cm dip')
  assert.ok(bed[0].pose.lean>30&&bed[0].pose.shoulder>115)
  assert.ok(bottom.pose.shoulder>165&&bottom.pose.knee<24)
  assert.ok(bed.filter(s=>s.depth>.30).length*stepFrame>=.10)
})

test('every green jump timing keeps the flat bed deep and the powered dismount higher than the mount',()=>{
  const run=new Pass({},meter)
  run.press('Space')
  let count=0
  for(let i=0;run.x<=run.window.late;i++,run.step()){
    if(run.x<run.window.early)continue
    const g=new Pass({},meter)
    g.press('Space')
    for(let n=0;n<i;n++)g.step()
    g.release('Space')
    until(g,s=>s.phase==='air')
    let previous=0,rising=false
    until(g,s=>s.ended,s=>{
      if(!s.flatStroke||s.phase!=='bed')return
      if(s.touching){
        near(s.footLevel,displacement(s.surface,along(s.plant),0),.025)
        // Velocity is from the final 600 Hz substep. The lowest 200 Hz
        // sample can straddle that reversal. Require a single trough.
        if(rising)assert.ok(s.footLevel>=previous)
        if(s.footLevel>previous)rising=true
      }
      previous=s.footLevel
    })
    assert.ok(rising)
    assert.equal(g.outcome.zone,'A',String(i))
    const [mount,flat]=g.contacts
    assert.ok(mount.power&&flat.power)
    near(mount.duration,.155,.011)
    near(flat.duration,.185,.011)
    near(flat.depth,.52,.02)
    assert.ok(g.steps[0].peak>3.25&&g.steps[1].peak>g.steps[0].peak+.10)
    count++
  }
  assert.equal(count,33)
})

test('Worlds stretches out of both beds and carries the last somersault through the descent',()=>{
  const frames=replay({},meter)
  for(const [leg,turns] of [['Mount',3],['Dismount',4]]){
    const air=frames.filter(s=>s.leg===leg&&s.flight)
    const peak=air.find(s=>s.v<=0)
    // In the side replays the halfway point of the skill is near the
    // top of the arc. Landing upright alone would not catch a rushed flip.
    near(peak.roll,turns*180,45)
    for(let i=0;i<turns;i++){
      const inverted=air.find(s=>s.roll>=180+360*i)
      near(inverted.t/air.at(-1).t,(i+.5)/turns,.075)
    }
    const folded=air.find(s=>s.pose.hip>85)
    if(leg==='Mount'){
      // The layout lead delays the pike while the hips turn into the set.
      assert.ok(air.find(s=>s.t>=.060).pose.hip<10)
      near(folded.t,.33,.01)
      near(air.filter(s=>s.twist>0&&s.twist<.5).length*stepFrame,.14,.01)
    }else{
      near(folded.t,.07,.01)
      assert.ok(air.every(s=>!s.twist))
    }
    const fastest=Math.max(...air.slice(1).map((s,i)=>(s.roll-air[i].roll)/stepFrame))
    assert.ok(fastest<(turns===3?780:945))
    assert.ok(air.at(-1).pose.knee<15)
  }
})

test('a full-charge pike still stretches out of the flat bed in either direction',()=>{
  // Isolate the pike from the example's quad tuck and half-out mount.
  // Take a straight mount and hold the pike uninterrupted through the apex.
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const g=approach(arrow)
    until(g,s=>s.t>=.060-1e-7)
    g.release(arrow)
    g.press('KeyD')
    near(Math.abs(g.armed),1)
    until(g,s=>s.phase==='air')
    let fastest=0,foldedAt,firstInversion
    until(g,s=>s.v<=0,s=>{
      const seconds=s.t
      if(s.pose.hip>85)foldedAt??=seconds
      if(Math.abs(s.angle)>=Math.PI)firstInversion??=seconds
      fastest=Math.max(fastest,Math.abs(s.spin)*180/Math.PI)
    })
    near(foldedAt,.075,.01)
    near(firstInversion,.295,.01)
    near(fastest,736,5)
    near(Math.abs(g.angle)*180/Math.PI,596,10)
  }
})

test('an early shape release cannot rush the fold or apply a second impulse',()=>{
  const flight=()=>{
    const g=approach('ArrowRight')
    g.release('ArrowRight')
    g.press('KeyD')
    return until(g,s=>s.phase==='air'&&s.t>=.06)
  }
  const held=flight(),tap=flight()
  tap.release('KeyD')
  until(tap,g=>g.activeShape==='pike',g=>{
    near(g.angle,held.angle)
    near(g.pose.hip,held.pose.hip)
    held.step()
  })
  near(tap.t,.10)
  until(tap,g=>g.activeShape==='open',g=>{
    assert.equal(g.kicks,1)
    held.step()
  })
  assert.ok(Math.abs(tap.spin)<Math.abs(held.spin))
})

test('the loaded socks, webbing and spring seams stay together and the sheet settles',()=>{
  const g=approach()
  for(;g.phase==='bed';g.step()){
    const f=frame(g,false)
    const x=g.plant,u=along(x)
    if(g.touching){
      near(g.x+rollingSole(g).dx,g.footAnchor)
      near(g.x+g.sole.dx,x,.03)
      const patch={level:g.footLevel,strength:1}
      near(g.airY-g.sole.height,bed(x)+offsetAt(f,u,x,0,patch))
      near(g.footLevel,displacement(f.surface,u,0),.025)
    }
    let prev=-Infinity
    for(let i=-18;i<=18;i++){
      const z=i*bedWidth/36
      const h=offsetAt(f,u,x,z)
      const seam=drawIn(f,z,h)
      assert.ok(seam>prev,'sheet folds over itself')
      prev=seam
    }
  }
  assert.ok(g.ring>0)
  until(g,s=>!s.ring)
  assert.ok(g.surface.heights.every(h=>Math.abs(h)<1e-7))
})

test('the open exit and the join stay clear of the floor on hard returns',()=>{
  // Span the entire valid return area, including the red zones.
  for(const s of [.9,1,1.1,1.29,1.5,1.8,2.0,2.22,2.4,2.56,2.66,2.72,2.8,2.85]){
    const x=fromBed(s)
    const m=new MiniBed()
    m.grid.springScale=flatTension(x)
    m.plant(x,-10.6)
    let rising=false
    for(let j=0;j<65;j++){
      const hit=m.load(stepFrame,rising)
      if(m.athlete.vel[1]>0)rising=true
      m.surface.heights.forEach((delta,i)=>{
        const u=((i%m.surface.columns)+.5)*bedLength/m.surface.columns
        assert.ok(bed(fromBed(u))+delta>.04,'sheet hit floor at '+s)
      })
      if(rising&&!hit)break
    }
    assert.ok(rising)
  }
})

test('automatic rebound adds energy without initiating rotation',()=>{
  const g=until(approach(),s=>s.ended)
  assert.equal(g.outcome.ok,true)
  near(g.angle,0)
  near(g.spin,0)
  const [mount,exit]=g.contacts
  assert.ok(exit.power&&exit.depth>mount.depth+.1)
  assert.ok(exit.launch>8&&exit.launch>mount.launch)
})

test('both Worlds plants keep a full charge through compression and early rebound, then fade through grace',()=>{
  for(const mount of [true,false]){
    for(const delay of [0,.04,.06,.12,.15]){
      const g=mount?new Pass({},meter):approach('ArrowRight')
      if(mount){
        g.press('Space')
        g.advance(2)
        g.press('ArrowRight')
        g.advance(2.78/g.timeScale-2)
        g.release('Space')
        until(g,s=>s.phase==='bed')
      }
      until(g,s=>s.stage==='rebound',s=>near(frame(s,false).charge,1))
      let last=1
      until(g,s=>s.total-s.turnaround>=delay-1e-8,s=>{
        const {charge}=frame(s,false)
        assert.ok(charge<=last&&last-charge<.012)
        last=charge
      })
      const s=frame(g,false)
      assert.equal(s.canRelease,true)
      const expected=delay<=.06?1:delay===.12?1-.28*(1/3)**2*(3-2/3):.86
      near(s.charge,expected,.005)
      near(g.charge,1)
      g.release('ArrowRight')
      near(s.charge,Math.abs(s.flight?g.blockCharge:g.armed))
      near(g.load,delay<=.06?1:delay===.15?.5:g.load)
      if(delay===.15)near(g.load,.5)
    }
    const late=mount?new Pass({},meter):approach('ArrowRight')
    if(mount){
      late.press('Space')
      late.advance(2)
      late.press('ArrowRight')
      late.advance(2.78/late.timeScale-2)
      late.release('Space')
      until(late,s=>s.phase==='bed')
    }
    until(late,s=>s.phase==='air'&&s.t>=.105-1e-8)
    assert.equal(frame(late,false).canRelease,false)
    late.release('ArrowRight')
    late.step()
    assert.equal(late.flipped,false)
    near(late.spin,0)
  }
})

test('a fresh airborne charge cannot generate rotation out of thin air on mount or dismount',()=>{
  const dismount=approach()
  until(dismount,s=>s.phase==='air')
  assert.equal(dismount.canCharge,false)
  assert.equal(dismount.canRelease,false)
  dismount.press('ArrowLeft')
  assert.equal(dismount.hand,0)
  dismount.advance(.52/dismount.timeScale)
  dismount.release('ArrowLeft')
  dismount.step()
  assert.equal(dismount.flipped,false)
  near(dismount.spin,0)

  const mount=new Pass({},meter)
  mount.press('Space')
  mount.advance(2.78/mount.timeScale)
  mount.release('Space')
  until(mount,s=>s.phase==='air')
  assert.equal(mount.canCharge,true)
  assert.equal(mount.canRelease,false)
  mount.press('ArrowLeft')
  mount.advance(.05/mount.timeScale)
  assert.equal(mount.canRelease,false)
  mount.release('ArrowLeft')
  mount.step()
  assert.equal(mount.flipped,false)
  near(mount.spin,0)
})

test('the legs can reach as a half-out finishes without erasing an overrotation',()=>{
  for(const [tap,lands] of [[1.255,true],[1.325,false]]){
    const g=new Pass({},meter)
    until(g,s=>s.phase==='bed',example)
    g.release('ArrowRight')
    g.press('KeyD')
    until(g,s=>s.phase==='air'&&s.t>=tap-1e-8)
    g.press('ArrowUp')
    g.release('ArrowUp')
    g.advance(.045/g.timeScale)
    g.release('KeyD')
    let previous=0,overlap=false
    until(g,s=>s.phase!=='air',s=>{
      assert.ok(s.prepared>=previous)
      previous=s.prepared
      if(s.prepared&&s.twist<.5)overlap=true
    })
    assert.ok(overlap)
    if(lands){
      assert.equal(g.phase,'bed')
      near(g.steps[0].twist,.5)
    }else assert.equal(g.notice,'Rotation unfinished')
  }
})

test('Worlds starts a charged flip on extension, leaving the player in control of the opening',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const sign=arrow==='ArrowLeft'?1:-1
    for(const [key,turns,open] of [[null,1,0],['KeyF',2,1.22],['KeyD',3,1.36],['KeyS',4,1.56]]){
      const g=approach(arrow)
      until(g,s=>s.t>=.055)
      g.release(arrow)
      if(key)g.press(key)
      until(g,s=>s.v>0)
      // Scarcely a degree as the load reverses, most of the turn on the rise.
      assert.ok(Math.abs(g.blockAngle)<.025)
      until(g,s=>s.phase==='air')
      assert.ok(sign*g.blockAngle>.20&&sign*g.blockAngle<.36)
      if(key){
        until(g,s=>s.t>=open-1e-7)
        g.release(key)
      }
      until(g,s=>s.ended)
      assert.equal(g.outcome.ok,true,arrow+' '+key+' '+g.notice)
      near(g.angle/(2*Math.PI),turns*sign,.065)
    }
  }
  const held=approach('ArrowRight')
  held.release('ArrowRight')
  held.press('KeyS')
  until(held,s=>s.ended)
  assert.equal(held.outcome.ok,false)
})

test('each shape can be opened by hand for a feet-first dismount',()=>{
  for(const [key,at] of [['KeyF',1.220],['KeyD',1.360],['KeyS',1.560]]){
    const g=approach('ArrowRight')
    g.release('ArrowRight')
    g.press(key)
    until(g,s=>s.phase==='air'&&s.t>=at-1e-7)
    g.release(key)
    until(g,s=>s.ended)
    assert.equal(g.outcome.zone,'A',key+' '+g.notice)
    assert.ok(Math.abs(g.outcome.tilt)<9)
  }
})

test('a late arrow release rewinds across the first plant and flat takeoff',()=>{
  const fly=(mount,late)=>{
    const g=mount?new Pass({},meter):approach('ArrowLeft')
    if(mount){
      g.press('Space')
      until(g,s=>s.x>=-3.85)
      g.release('Space')
      g.press('ArrowLeft')
      until(g,s=>s.x>=.12)
      assert.equal(g.phase,'hurdle')
    }
    const clock=inputClock(t=>g.advance(t),()=>g)
    clock.at(0)
    if(!mount)clock.at(150)
    if(late)clock.at(mount?145:285)
    clock.release(g,'ArrowLeft',mount?70:220)
    clock.at(445)
    assert.equal(g.phase,'air')
    assert.equal(g.dynamics.grid.springScale,mount?5.6:flatTension(g.plant))
    return g
  }
  for(const mount of [true,false]){
    const a=fly(mount,true),b=fly(mount,false)
    for(const key of ['x','airY','spin','angle','vx','v','total','blockAngle'])near(a[key],b[key])
    assert.deepEqual(a.inputs,b.inputs)
    assert.deepEqual(a.contacts,b.contacts)
  }
})

test('Worlds keeps one pace across hurdle, rebound, rotation and replay',()=>{
  const demo=until(new Pass({},meter),g=>g.ended,example)
  const frames=replay(demo.settings,meter,demo.inputs)
  const events=demo.inputs.map(e=>({...e,ms:e.at*stepFrame*1000/demo.settings.speed}))
  for(const hz of [24,60,90,144]){
    const g=new Pass(demo.settings,meter)
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    let event=0
    const review={frames,i:0,speed:1}
    for(let n=0;n<=hz*12&&!g.ended;n++){
      const now=n*1000/hz
      while(event<events.length&&events[event].ms<=now){
        const {ms,key,down}=events[event++]
        if(down)clock.press(g,key,ms)
        else clock.release(g,key,ms)
      }
      clock.at(now)
      near(g.timeScale,g.settings.speed)
      if(n)review.i=replayIndex(review,1/hz,g.settings.speed)
      near(frames[Math.floor(review.i)].total,g.total)
    }
    assert.deepEqual(g.inputs,demo.inputs)
    assert.deepEqual(g.outcome,demo.outcome)
  }
  const dip=frames.slice(stroke(frames).start)
  const bottom=dip.findIndex(f=>f.depth>.5)
  for(const speed of [.25,.5,1]){
    const dt=(dip[bottom].total-dip[0].total)/(demo.settings.speed*speed)
    near(replayIndex({frames:dip,i:0,speed},dt,demo.settings.speed),bottom)
  }
})

test('the touch lesson reaches the same deep flat stroke after a double pike half-out',()=>{
  const frames=replay({},meter,lesson(meter))
  const end=frames.at(-1)
  assert.equal(end.result.ok,true)
  assert.equal(end.result.zone,'A')
  near(end.steps[0].flip,2,.05)
  near(end.steps[0].twist,.5)
  near(end.steps[1].flip,0)
  near(stroke(frames).depth,.53,.015)
})
