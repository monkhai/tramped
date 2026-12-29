import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {session} from '../../transition/session.js'
import {bodyMeter,poses} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {Pass} from '../dmt/pass.js'
import {example,frame,stepFrame as h} from '../dmt/replay.js'
import {stride} from '../dmt/stride.js'
import {entryAnchor} from '../dmt/entry-contact.js'
import {courseView} from '../dmt/camera.js'
import {impact} from '../dmt/sound.js'
import {training} from './format.js'
import {liveSample} from './live-sample.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const pass=()=>new Pass({},meter,clips)
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+' expected '+b+' ± '+e)
const reference=pass()
for(let i=0;i<2000&&!reference.ended;i++){
  example(reference)
  reference.step()
}
const inputs=reference.inputs

// Deliver real button edges between draws. A frame can contain no ticks,
// several ticks, or two advances split by a release.
function play(events,periods,observe){
  const g=pass(),live=observe&&liveSample(),states=[],sounds=[]
  let left,previous,index=0,time=0
  const before=live&&(game=>{left=frame(game);live.beforeStep(game)})
  const clock=inputClock(dt=>g.advance(Math.min(.5,dt),before),()=>g)
  clock.at(0)
  for(let i=0;i<4000;i++){
    time+=1000/periods[i%periods.length]
    while(index<events.length){
      const {at,key,down}=events[index]
      const stamp=(at+.35)*h*1000/g.timeScale
      if(stamp>time)break
      if(!down)clock.release(g,key,stamp)
      else if(key==='ArrowUp')clock.twist(g,stamp)
      else{clock.at(stamp,true);clock.press(g,key)}
      index++
    }
    clock.at(time)
    const s=Object.freeze(frame(g,false))
    const sound=impact(previous,s)
    if(sound)sounds.push([s.total,...sound])
    if(live){
      const p=live.sample(s,g)
      if(left){
        const u=g.buffer/h
        near(p.total,g.total-h+g.buffer)
        near(p.x,left.x+(s.x-left.x)*u)
        // The last hurdle interval still follows the incoming velocity.
        // The corrected height at contact belongs to the next tick.
        const strike=left.phase==='hurdle'&&s.phase==='bed'
        const dy=strike?(left.v-g.gravity*h)*h:s.airY-left.airY
        near(p.airY,left.airY+dy*u)
        for(const k of ['angle','yaw']){
          const d=s[k]-left[k],expected=left[k]+u*Math.atan2(Math.sin(d),Math.cos(d))
          near(Math.atan2(Math.sin(p[k]-expected),Math.cos(p[k]-expected)),0)
        }
        observe(p,s,left,g)
      }
    }
    states.push(frame(g))
    previous=s
    if(g.landing&&g.t>=g.landing.duration)break
  }
  assert.equal(index,events.length)
  assert.ok(g.outcome?.ok)
  return {states,sounds,inputs:g.inputs,contacts:g.contacts,steps:g.steps,
    landing:g.landing,last:g.lastLanding,result:g.outcome,total:g.total,buffer:g.buffer}
}

test('120 Hz live tracking follows the airborne mount without tick judder or gameplay changes',()=>{
  const camera=new PerspectiveCamera(32,1920/1080,.1,115),mark=new Vector3()
  function pixel(f){
    courseView(camera,f,0,f.x,f.airY,false,training)
    camera.updateMatrixWorld()
    return 540*(1-mark.set(1.7,.7,0).project(camera).y)
  }
  const raw=[],drawn=[]
  let time,landing=false
  const result=play(inputs,[120],(p,s,a,g)=>{
    if(time!==undefined)near(p.total-time,g.timeScale/120)
    time=p.total
    if(p.phase==='air'&&p.leg==='Mount'&&p.t>.1&&p.t<.4){
      raw.push(pixel(s))
      drawn.push(pixel(p))
    }
    if(a.phase==='landed'&&!a.stance&&s.stance){
      assert.ok(p.stance)
      assert.ok(p.stance.hipY<g.landing.hipY&&p.stance.hipY>s.stance.hipY)
      landing=true
    }
  })
  assert.deepEqual(result,play(inputs,[120]))
  assert.ok(landing&&drawn.length>40)
  // Largest change in apparent pan speed, in pixels per draw.
  const peak=v=>Math.max(...v.slice(2).map((p,i)=>Math.abs(p-2*v[i+1]+v[i])))
  assert.ok(peak(raw)>20*peak(drawn))
  assert.ok(peak(drawn)<.2)
})

function hip(f){
  const legs=stride(f)
  return meter.sole(legs.pose,f.yaw,f.angle,(rig,center)=>{
    const anchor=entryAnchor(f,rig,center,legs.placement)
    return {x:anchor.x-center.x,y:anchor.y-center.y}
  },legs.placement.contact?null:legs)
}

test('every legal hurdle reaches the first supported hips without a held interval or a clock change',()=>{
  const runner=pass()
  runner.press('Space')
  let count=0
  for(;runner.x<=runner.window.late;runner.step()){
    if(runner.x<runner.window.early)continue
    const g=pass(),live=liveSample()
    const advance=dt=>g.advance(dt/g.timeScale,live.beforeStep)
    const draw=()=>live.sample(frame(g,false),g)
    g.press('Space')
    advance(runner.total)
    g.release('Space')
    while(g.phase==='hurdle')advance(h)
    const hit=frame(g),a=draw()
    assert.equal(hit.phase,'bed')
    assert.equal(a.phase,'hurdle')
    advance(.5*h)
    const mid=draw()
    near(mid.x,(a.x+hit.x)/2)
    const incoming=a.airY+(a.v-g.gravity*h)*h
    near(mid.airY,(a.airY+incoming)/2)
    advance(.499999*h)
    const end=draw()
    near(end.x,hit.x,1e-7)
    near(end.airY,incoming,1e-7)
    advance(.000001*h)
    const plant=draw()
    assert.equal(plant.phase,'bed')
    near(plant.total,hit.total)
    near(plant.total-a.total,h)
    const heights=plant.surface.heights.slice()
    heights.forEach((y,i)=>near(y,hit.surface.heights[i]))
    const from=hip(end),to=hip(plant)
    near(from.x,to.x,.002)
    near(from.y,to.y,.002)
    advance(.5*h)
    const bed=draw()
    near(bed.t,.5*h)
    assert.ok(bed.depth>0)
    assert.notEqual(bed.surface.heights,g.surface.heights)
    assert.deepEqual(plant.surface.heights,heights)
    count++
  }
  assert.equal(count,33)
})

test('irregular draws and recovery steps keep the correct plant and the original scored pass',()=>{
  const turn=inputs.findLast(e=>e.key==='ArrowUp'&&e.down).at
  const events=inputs.map(e=>e.at<turn?e:{...e,at:e.at+4})
  const periods=[240,240,165,240,200]
  const strikes=new Set()
  const result=play(events,periods,(p,s,a)=>{
    if(a.footfalls===s.footfalls)return
    assert.equal(p.matX,a.matX)
    assert.equal(p.footfalls,a.footfalls)
    assert.equal(p.matDent,0)
    assert.ok(p.t>a.t&&p.t<s.t)
    strikes.add(s.footfalls)
  })
  assert.equal(result.result.count,2)
  assert.equal(strikes.size,2)
  assert.deepEqual(result,play(events,periods))
})

test('a delayed release across takeoff preserves display time until the next step',()=>{
  const g=pass(),live=liveSample()
  while(g.phase!=='bed'){example(g);g.step()}
  g.press('KeyD')
  const clock=inputClock(dt=>g.advance(dt,live.beforeStep),()=>g)
  const draw=()=>live.sample(frame(g,false),g)
  clock.at(0)
  clock.at(180)
  clock.at(255)
  const before=draw(),bed=g.dynamics
  clock.release(g,'ArrowRight',215)
  assert.notEqual(g.dynamics,bed)
  const after=draw()
  near(after.total,before.total)
  near(after.x,before.x)
  near(after.airY,before.airY)
  clock.at(255+1000/240)
  const next=draw()
  near(next.total-after.total,g.timeScale/240)
  assert.ok(next.x>after.x)
  g.reset()
  const ready=frame(g,false)
  assert.equal(live.sample(ready,g),ready)
})
