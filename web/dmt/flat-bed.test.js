import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {Pass} from './pass.js'
import {frame,replay,replayIndex,stepFrame,example} from './replay.js'
import {stroke,dipReading} from './bed-preview.js'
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
function approach(flatBed='worlds',key,auto=true){
  const g=new Pass({flatBed,auto},meter)
  g.press('Space')
  until(g,g=>g.x>=-3.85)
  g.release('Space')
  until(g,g=>g.phase==='air'&&g.v<0)
  if(key)g.press(key)
  return until(g,g=>g.phase==='bed')
}
const flat=g=>g.phase==='bed'&&g.leg==='Dismount'

test('Current and Deeper keep the original run, incline and first flight tick for tick',()=>{
  const original=replay({},meter)
  for(const flatBed of ['current','deep']){
    const pass=replay({flatBed},meter)
    const start=pass.findIndex(flat)
    assert.equal(start,original.findIndex(flat))
    const end=flatBed==='current'?original.length:start
    assert.deepEqual(pass.slice(0,end),original.slice(0,end))
    assert.equal(pass.at(-1).result.ok,true)
    assert.equal(pass.at(-1).result.zone,'A')
    const {bed,depth,duration,flight}=stroke(pass)
    const bottom=bed.find(s=>s.depth===depth)
    const current=flatBed==='current'
    near(depth,current?.367:.529,.005)
    near(duration,current?.17:.22,.0051)
    near(flight,1.59,.0051)
    near(bottom.t,current?.070:.10,.0051)
    assert.equal(dipReading(bottom).motion,current?'37 cm dip':'53 cm dip')
    if(!current){
      assert.ok(bottom.pose.shoulder>165&&bottom.pose.knee<24)
      assert.ok(bed.filter(s=>s.depth>.30).length*stepFrame>=.10)
      assert.equal(bed.filter((s,i)=>i&&s.v>0&&bed[i-1].v<=0).length,1)
    }
  }
})

test('Worlds keeps the approach and releases both plants on the first unloaded step',()=>{
  const g=new Pass({flatBed:'worlds'},meter),reference=new Pass({},meter)
  until(g,s=>s.phase==='bed',s=>{
    example(s)
    example(reference)
    assert.equal(s.phase,reference.phase)
    for(const k of ['x','airY','vx','v','total'])near(s[k],reference[k])
    near(s.timeScale,1)
    reference.step()
  })
  assert.equal(reference.phase,'bed')
  near(g.plant,reference.plant)
  const speed=g.settings.speed
  near(g.timeScale,speed)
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
    near(g.timeScale,speed)
    near(g.total-start,contact.duration+stepFrame)
    near(contact.duration/speed,leg==='Mount'?.155:.19,.006)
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
  near(depth,.523,.005)
  near(bottom.t,.09,.0051)
  near(duration,.19,.0051)
  near(flight,1.75,.006)
  near(peak,3.55,.02)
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
    const g=new Pass({flatBed:'worlds'},meter)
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
  const frames=replay({flatBed:'worlds'},meter)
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
    const reach=air.find(s=>s.t>=.060)
    assert.ok(reach.pose.hip<10&&reach.pose.knee<10&&reach.pose.shoulder>150)
    const folded=air.find(s=>s.pose.hip>85)
    assert.ok(folded.t>=(turns===3?.21:.14))
    if(leg==='Mount')assert.ok(air.filter(s=>s.twist>0&&s.twist<.5).length*stepFrame>.22)
    else assert.ok(air.every(s=>!s.twist))
    const fastest=Math.max(...air.slice(1).map((s,i)=>(s.roll-air[i].roll)/stepFrame))
    assert.ok(fastest<(turns===3?780:945))
    assert.ok(air.at(-1).pose.knee<15)
  }
})

test('Worlds builds rotation as the hips close and brakes progressively on the final reach',()=>{
  const pass=rotationVersion=>replay({flatBed:'worlds',rotationVersion},meter,undefined,undefined,
    g=>g.phase==='air'?{leg:g.leg,ms:Math.round(g.t*1000),speed:Math.abs(g.spin),hip:g.pose.hip}:null)
  const old=pass(1),now=pass(2)
  for(const leg of ['Mount','Dismount']){
    const sample=(frames,ms)=>frames.find(f=>f?.leg===leg&&f.ms===ms)
    const early=sample(now,100),before=sample(old,100)
    near(early.hip,before.hip)
    assert.ok(early.speed<.95*before.speed&&early.speed>.85*before.speed)
    const closed=sample(now,350).speed,peak=sample(old,350).speed
    assert.ok(closed<peak&&closed>.98*peak)
    const line=sample(now,1400),reach=sample(now,1600)
    assert.ok(line.hip<8&&line.speed<closed&&reach.speed<line.speed)
    const last=now.findLast(f=>f?.leg===leg)
    assert.ok(last.speed<reach.speed&&last.speed>.35*closed&&last.speed<.45*closed)
  }
})

test('a full-charge pike still stretches out of the flat bed in either direction',()=>{
  // Isolate the pike from the example's quad tuck and half-out mount.
  // Take a straight mount and hold the pike uninterrupted through the apex.
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const g=approach('worlds',arrow)
    until(g,s=>s.t>=.060-1e-7)
    g.release(arrow)
    g.press('KeyD')
    near(Math.abs(g.armed),1)
    until(g,s=>s.phase==='air')
    let fastest=0,foldedAt,firstInversion
    until(g,s=>s.v<=0,s=>{
      const seconds=s.t/s.timeScale
      if(s.pose.hip>85)foldedAt??=seconds
      if(Math.abs(s.angle)>=Math.PI)firstInversion??=seconds
      fastest=Math.max(fastest,Math.abs(s.spin)*s.timeScale*180/Math.PI)
    })
    near(foldedAt,.22,.01)
    near(firstInversion,.335,.01)
    near(fastest,775,5)
    near(Math.abs(g.angle)*180/Math.PI,588,10)
  }
})

test('an early shape release cannot rush the fold or apply a second impulse',()=>{
  const flight=()=>{
    const g=approach('worlds','ArrowRight')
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
  near(tap.t,.30)
  until(tap,g=>g.activeShape==='open',g=>{
    near(g.momentum,held.momentum)
    held.step()
  })
  assert.ok(Math.abs(tap.spin)<Math.abs(held.spin))
})

test('interrupting a layout opening with a pike keeps rotation with the hips',()=>{
  const g=approach('worlds','ArrowRight')
  g.release('ArrowRight')
  g.press('KeyF')
  until(g,s=>s.phase==='air'&&s.t>=.235)
  g.release('KeyF')
  // Switch one tick before the opening would have finished.
  for(let i=0;i<29;i++)g.step()
  const before=g.gain,start=g.t
  g.press('KeyD')
  g.step()
  near(g.gain,before,.005)
  assert.ok(g.pose.hip<1)
  until(g,s=>s.t-start>=.15-1e-7)
  // Half the hip travel mixes the midpoints in speed and inertia.
  const linear=(before+g.rates.pike)/2
  const reciprocal=2/(1/before+1/g.rates.pike)
  near(g.gain,.75*linear+.25*reciprocal)
  assert.ok(g.pose.hip>45&&g.pose.hip<65)
  until(g,s=>s.activeShape==='pike')
  near(g.t-start,.30)
  near(g.gain,g.rates.pike)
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
  for(const mode of ['deep','worlds'])for(const s of [.9,1,1.1,1.29,1.5,1.8,2.0,2.22,2.4,2.56,2.66,2.72,2.8,2.85]){
    const x=fromBed(s)
    const m=new MiniBed()
    m.grid.springScale=flatTension(x,mode)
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
  for(const mode of ['deep','worlds']){
    const jumps=[false,true].map(auto=>until(approach(mode,null,auto),s=>s.ended))
    for(const g of jumps){
      assert.equal(g.outcome.ok,true)
      near(g.angle,0)
      near(g.spin,0)
    }
    const [coast,lift]=jumps.map(g=>g.contacts.at(-1))
    assert.ok(lift.depth>coast.depth+.04)
    assert.ok(lift.launch>coast.launch+.9)
    near(lift.x,coast.x)
  }
})

test('both Worlds plants keep a full charge through compression and early rebound, then fade across toe-off',()=>{
  for(const mount of [true,false]){
    for(const delay of [0,.04,.06,.15,.24]){
      const g=mount?new Pass({flatBed:'worlds'},meter):approach('worlds','ArrowRight')
      if(mount){
        g.press('Space')
        g.advance(2)
        g.press('ArrowRight')
        g.advance(.78)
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
      near(s.charge,delay<=.06?1:delay===.15?.86:.72)
      near(g.charge,1)
      g.release('ArrowRight')
      near(s.charge,Math.abs(s.flight?g.pendingSpin/g.fullSpin:g.armed))
      near(g.load,delay<=.06?1:delay===.15?.5:0)
    }
  }
})

test('a fresh airborne charge does not inherit the previous bed’s fade or tight fold',()=>{
  const g=approach('worlds')
  until(g,s=>s.phase==='air')
  g.press('ArrowLeft')
  g.advance(.52)
  near(frame(g,false).charge,1)
  g.release('ArrowLeft')
  near(g.pendingSpin,g.fullSpin)
  near(g.load,0)
})

test('the legs can reach as a half-out finishes without erasing an overrotation',()=>{
  for(const [tap,lands] of [[1.16,true],[1.23,false]]){
    const g=new Pass({flatBed:'worlds'},meter)
    until(g,s=>s.phase==='air',example)
    until(g,s=>s.t>=tap-1e-8)
    g.press('ArrowUp')
    g.release('ArrowUp')
    g.advance(.07)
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
    for(const [key,turns,open] of [[null,1,0],['KeyF',2,1.46],['KeyD',3,1.275],['KeyS',4,1.245]]){
      const g=approach('worlds',arrow)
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
  const held=approach('worlds','ArrowRight')
  held.release('ArrowRight')
  held.press('KeyS')
  until(held,s=>s.ended)
  assert.equal(held.outcome.ok,false)
})

test('each shape can be opened by hand for a feet-first dismount',()=>{
  for(const [key,at] of [['KeyF',1.470],['KeyD',1.300],['KeyS',1.225]]){
    const g=approach('worlds','ArrowRight')
    g.release('ArrowRight')
    g.press(key)
    until(g,s=>s.phase==='air'&&s.t>=at-1e-7)
    g.release(key)
    until(g,s=>s.ended)
    assert.equal(g.outcome.zone,'A',key+' '+g.notice)
    assert.ok(Math.abs(g.outcome.tilt)<9)
  }
})

test('a triple tuck half-out can connect to a lighter double pike half-out',()=>{
  const g=new Pass({flatBed:'worlds'},meter)
  g.press('Space')
  until(g,s=>s.x>=-3.85)
  g.release('Space')
  for(const [key,goal] of [['KeyS',3],['KeyD',2]]){
    // A double stays folded across the apex with a lighter charge.
    if(goal===2)until(g,s=>s.t>=1.42-1e-7)
    g.press('ArrowRight')
    until(g,s=>s.phase==='bed')
    g.release('ArrowRight')
    g.press(key)
    // Twisting opens the tuck to straight. Hold the fold a little
    // longer on the triple to finish all three flips before contact.
    const halfOut=goal===3?1.05:1.195
    until(g,s=>s.phase==='air'&&s.t>=halfOut-1e-7)
    g.press('ArrowUp')
    g.release('ArrowUp')
    g.advance(.09)
    g.release(key)
    until(g,s=>s.v<0)
    if(key==='KeyS')g.press('Space')
  }
  until(g,s=>s.ended)
  assert.equal(g.outcome.zone,'A')
  assert.equal(g.outcome.message,'Stuck it')
  assert.deepEqual(g.steps.map(step=>step.shape),['tuck','pike'])
  for(const [i,step] of g.steps.entries()){
    near(step.flip,3-i,.05)
    near(step.twist,.5)
  }
})

test('a late arrow release rewinds across the first plant and flat takeoff',()=>{
  const fly=(mount,late)=>{
    const g=mount?new Pass({flatBed:'worlds'},meter):approach('worlds','ArrowLeft')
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
    assert.equal(g.dynamics.grid.springScale,mount?5.6:flatTension(g.plant,'worlds'))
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
  const demo=until(new Pass({flatBed:'worlds'},meter),g=>g.ended,example)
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

test('touch lesson inputs replay to the same successful mount, with a profile-specific dismount',()=>{
  for(const flatBed of ['current','deep','worlds']){
    const options={flatBed}
    const frames=replay(options,meter,lesson(meter,undefined,options))
    const end=frames.at(-1)
    assert.equal(end.result.ok,true)
    assert.equal(end.result.zone,'A')
    near(end.steps[0].flip,2,.05)
    near(end.steps[0].twist,.5)
    near(end.steps[1].flip,0)
    const s=stroke(frames)
    near(s.depth,flatBed==='current'?.36:.53,.015)
  }
})
