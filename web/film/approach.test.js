import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Vector3} from 'three'
import {bodyMeter} from '../flight.js'
import {Pass} from '../dmt/pass.js'
import {example,frame,stepFrame} from '../dmt/replay.js'
import {runSpeed,hurdleSpeed} from '../dmt/approach.js'
import {courseView,sideMode} from '../dmt/camera.js'
import {trackHeight} from '../dmt/course.js'
import {stride} from '../dmt/stride.js'
import {entryAnchor} from '../dmt/entry-contact.js'
import {impact} from '../dmt/sound.js'
import {training,championship} from './format.js'
import {sampleReplay} from './replay.js'
import {sampleApproach} from './approach.js'

const meter=bodyMeter()
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+' expected '+b+' ± '+e)
function runner(){
  const game=new Pass({},meter)
  game.press('Space')
  return game
}

test('Side opens on the runner without a camera cut when Run is pressed',()=>{
  const g=new Pass({},meter),ready=frame(g,false)
  g.press('Space')
  const running=frame(g,false)
  for(const room of [training,championship])for(const aspect of [16/9,9/16]){
    const camera=new PerspectiveCamera(32,aspect,.1,115)
    function project(f){
      courseView(camera,f,sideMode,f.x,f.airY,room===championship,room)
      camera.updateMatrixWorld()
      return [trackHeight,trackHeight+1.9].map(y=>new Vector3(f.x,y,0).project(camera))
    }
    const initial=project(ready)
    for(const p of initial)assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1)
    assert.deepEqual(project(running),initial)
  }
})

test('the Side camera carries a runway mark the same distance every draw at 60, 120 and 240 Hz',()=>{
  const camera=new PerspectiveCamera(32,1920/1080,.1,115),mark=new Vector3()
  function pixel(f){
    courseView(camera,f,1,f.x,f.airY,false,training)
    camera.updateMatrixWorld()
    return 960*(1+mark.set(-13,trackHeight,0).project(camera).x)
  }
  for(const [hz,pixels] of [[60,26.053],[120,13.026],[240,6.513]]){
    const g=runner(),rawSteps=new Set()
    let prev,raw,draws=0
    while(g.x< -11.4){
      g.advance(1/hz)
      if(g.vx<runSpeed)continue
      const s=frame(g,false),picture=sampleApproach(s,g)
      if(prev){
        rawSteps.add(Math.round(pixel(raw)-pixel(s)))
        near(pixel(prev)-pixel(picture),pixels,.0005)
        near((picture.total-prev.total)/g.timeScale,1/hz)
        draws++
      }
      prev=picture
      raw=s
    }
    assert.ok(draws>30&&rawSteps.size===2)
  }
})

test('acceleration, the speed cap and irregular frame intervals match the recorded stride',()=>{
  const reference=runner(),frames=[]
  while(reference.x< -3.75){
    frames.push(frame(reference))
    reference.step()
  }
  const g=runner(),initial=frame(g,false)
  assert.equal(sampleApproach(initial,g),initial)
  for(let i=0;g.x< -4.2;i++){
    g.advance([.003,.011,.008,.017][i%4])
    const s=frame(g,false),picture=sampleApproach(s,g)
    const recorded=sampleReplay(frames,(g.total+g.buffer)/stepFrame)
    near(picture.x,recorded.x)
    near(picture.vx,recorded.vx)
    near(picture.t,recorded.t)
    near(stride(picture).near.knee,stride(recorded).near.knee,1e-6)
  }
})

// Compare the hip, since the renderer changes its pivot when the socks
// load the incline. A centre-of-mass comparison alone misses a foot snap.
function hip(f){
  const legs=stride(f)
  return meter.sole(legs.pose,f.yaw,f.angle,(rig,center)=>{
    const anchor=entryAnchor(f,rig,center,legs.placement)
    return {x:anchor.x-center.x,y:anchor.y-center.y}
  },legs.placement.contact?null:legs)
}

test('all 33 in-band releases retain fractional motion through Jump and meet the first supported pose',()=>{
  const reference=runner()
  let count=0
  for(;reference.x<=reference.window.late;reference.step()){
    if(reference.x<reference.window.early)continue
    const g=runner()
    // Draw just before the following tick so the contact handoff is exposed.
    const remainder=.99999*stepFrame,period=g.timeScale/120
    g.advance((reference.total+remainder-period)/g.timeScale)
    const run=sampleApproach(frame(g,false),g)
    g.advance(1/120)
    g.release('Space')
    const jump=sampleApproach(frame(g,false),g)
    near(jump.releaseX,reference.x)
    near(jump.t,remainder)
    near(jump.v,hurdleSpeed-g.gravity*remainder)
    near(jump.total-run.total,period)
    near(jump.x-run.x,(period-remainder)*runSpeed+remainder*g.vx)
    let last=jump
    while(g.phase==='hurdle'){
      last=sampleApproach(frame(g,false),g)
      g.advance(stepFrame/g.timeScale)
    }
    const bed=frame(g,false)
    assert.equal(bed.phase,'bed')
    assert.equal(sampleApproach(bed,g),bed)
    assert.equal(last.phase,'hurdle')
    assert.equal(last.surface,null)
    near(last.x,bed.x,1e-6)
    // The raw arc continues until the plant. The visible hips meet the incline.
    const a=hip(last),b=hip(bed)
    near(a.x,b.x,.002)
    near(a.y,b.y,.002)
    count++
  }
  assert.equal(count,33)
})

test('an early jump stays on its own arc until the recorded miss',()=>{
  const g=runner()
  g.advance(1.403/g.timeScale)
  g.release('Space')
  assert.ok(g.releaseX<g.window.early)
  while(g.phase==='hurdle'){
    const s=frame(g,false),picture=sampleApproach(s,g),u=g.buffer/stepFrame
    g.advance(stepFrame/g.timeScale)
    near(picture.x,s.x+u*(g.x-s.x))
    near(picture.airY,s.airY+u*(g.airY-s.airY))
    assert.equal(picture.fall,null)
  }
  const miss=frame(g,false)
  assert.equal(miss.phase,'miss')
  assert.equal(miss.result.message,'Hurdle too early')
  assert.equal(sampleApproach(miss,g),miss)
})

test('sampling leaves the original pass, input history, impact sounds and verdict unchanged',()=>{
  function pass(draw){
    const g=new Pass({},meter),sounds=[]
    let previous
    for(let i=0;i<2000&&!g.ended;i++){
      g.advance(1/120,example)
      const s=Object.freeze(frame(g,false))
      if(draw){
        const picture=sampleApproach(s,g)
        if(!s.run&&s.phase!=='hurdle')assert.equal(picture,s)
        else{
          near(picture.total,g.total+g.buffer)
          assert.equal(picture.keys,s.keys)
          assert.equal(picture.charge,s.charge)
          assert.equal(picture.armed,s.armed)
          assert.equal(s.x,g.x)
          assert.equal(s.t,g.t)
          assert.equal(s.total,g.total)
        }
      }
      const hit=impact(previous,s)
      if(hit)sounds.push([s.total,...hit])
      previous=s
    }
    assert.ok(g.outcome?.ok)
    const {inputs,contacts,steps,outcome,total,buffer}=g
    return {inputs,contacts,steps,outcome,total,buffer,sounds}
  }
  assert.deepEqual(pass(true),pass(false))
})
