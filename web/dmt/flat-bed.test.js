import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {Pass} from './pass.js'
import {frame,replay,stepFrame} from './replay.js'
import {stroke,dipReading} from './bed-preview.js'
import {flatTension} from './flat-bed.js'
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
function approach(flatBed='worlds',key,power=true){
  const g=new Pass({flatBed},meter)
  g.press('Space')
  until(g,g=>g.x>=-3.85)
  g.release('Space')
  until(g,g=>g.phase==='air'&&g.v<0)
  if(power)g.press('Space')
  if(key)g.press(key)
  return until(g,g=>g.phase==='bed')
}
const flat=g=>g.phase==='bed'&&g.leg==='Dismount'

test('the three preview settings share the run, incline and first flight tick for tick',()=>{
  const original=replay({},meter)
  for(const flatBed of ['current','deep','worlds']){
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
    near(flight,flatBed==='worlds'?1.39:1.59,.0051)
    near(bottom.t,current?.070:.10,.0051)
    assert.equal(dipReading(bottom).motion,current?'37 cm dip':'53 cm dip')
    if(!current){
      assert.ok(bottom.pose.shoulder>165&&bottom.pose.knee<24)
      assert.ok(bed.filter(s=>s.depth>.30).length*stepFrame>=.10)
      assert.equal(bed.filter((s,i)=>i&&s.v>0&&bed[i-1].v<=0).length,1)
    }
  }
})

test('the loaded socks, webbing and spring seams stay together and the sheet settles',()=>{
  const g=approach()
  for(;g.phase==='bed';g.step()){
    const f=frame(g,false)
    const x=g.plant,u=along(x)
    if(g.touching){
      near(g.x+g.sole.dx,x)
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

test('Lift adds energy and a coasting rebound creates no rotation',()=>{
  for(const mode of ['deep','worlds']){
    const jumps=[false,true].map(power=>until(approach(mode,null,power),s=>s.ended))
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

test('Worlds starts a charged flip on extension, leaving the player in control of the opening',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const sign=arrow==='ArrowLeft'?1:-1
    for(const [key,turns,open] of [[null,1,0],['KeyF',2,sign>0?1.30:1.25],['KeyD',3,1.22],['KeyS',3,1.13]]){
      const g=approach('worlds',arrow)
      until(g,s=>s.t>=.055)
      g.release(arrow)
      if(key)g.press(key)
      until(g,s=>s.v>0)
      assert.ok(Math.abs(g.blockAngle)<1e-4)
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

test('a late arrow event rewinds the flat tension, extension and flight together',()=>{
  const fly=late=>{
    const g=approach('worlds','ArrowLeft')
    const clock=inputClock(t=>g.advance(t),()=>g)
    clock.at(0)
    clock.at(150)
    if(late)clock.at(232)
    clock.release(g,'ArrowLeft',182)
    clock.at(445)
    assert.equal(g.dynamics.grid.springScale,flatTension(g.plant))
    return g
  }
  const a=fly(true),b=fly(false)
  for(const key of ['x','airY','spin','angle','vx','v','total','blockAngle'])near(a[key],b[key])
  assert.deepEqual(a.inputs,b.inputs)
  assert.deepEqual(a.contacts,b.contacts)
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
