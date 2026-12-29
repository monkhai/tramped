import assert from 'node:assert/strict'
import test from 'node:test'
import {bodyMeter} from '../flight.js'
import {Pass} from '../dmt/pass.js'
import {frame,stepFrame} from '../dmt/replay.js'
import {launchHeight,runSpeed,strikeX} from '../dmt/approach.js'
import {trackHeight} from '../dmt/course.js'
import {stride} from '../dmt/stride.js'
import {sampleApproach} from './approach.js'
import {sprint} from './sprint.js'

const meter=bodyMeter()
const close=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+' expected '+b+' ± '+e)
function runner(tick=0){
  const g=new Pass({},meter)
  g.press('Space')
  for(let i=0;i<tick;i++)g.step()
  return g
}
function run(x){
  const g={phase:'run',x}
  return sprint(stride(g),g)
}

test('each elbow stays bent behind the hip and follows the shoulder through both reversals',()=>{
  const x=strikeX(4),length=strikeX(6)-x
  const cycle=Array.from({length:201},(_,i)=>run(x+length*i/200))
  for(const key of ['near','far']){
    const arms=cycle.map(s=>s[key])
    for(const direction of [-1,1]){
      const peak=joint=>arms.reduce((best,arm,i)=>
        direction*(arm[joint]-arms[best][joint])>0?i:best,0)
      const shoulder=peak('shoulder'),elbow=peak('elbow')
      const lag=(elbow-shoulder)*length/200/runSpeed
      assert.ok(lag>.018&&lag<.045,'lag '+lag)
      const flex=arms[shoulder].elbow
      assert.ok(direction>0?flex>90&&flex<105:flex>55&&flex<70)
    }
  }
})

test('the last lead stroke keeps moving as the other arm sweeps back',()=>{
  let last=run(-6.7)
  for(let x=-6.68;x< -4.4;x+=.02){
    const next=run(x)
    assert.ok(next.near.shoulder>last.near.shoulder,'lead stalled at '+x)
    last=next
  }
  const {near,far}=run(-5.5)
  assert.ok(near.elbow>55&&far.elbow>50&&near.shoulder-far.shoulder>30)
})

// Reproduce arena's two hip-anchored cases. It recentres all three axes
// even though it adds the centre back in only the first two.
function world(f,legs){
  return meter.sole(legs.pose,f.yaw,f.angle,(rig,center,sole)=>{
    const planted=trackHeight+legs.hipHeight+center.y
    const y=f.run?Math.max(trackHeight+sole.height,planted):planted+f.airY-launchHeight
    const origin=[f.x+center.x-center.x,y-center.y,-center.z]
    const points=[rig.joints.hip,...rig.sides.flatMap(s=>[s.ankle,s.toe])]
    return points.flatMap(j=>origin.map((v,i)=>j.matrixWorld.elements[12+i]+v))
  },legs)
}
function check(f){
  const base=stride(f)
  if(base)for(const obj of [base,base.pose,base.near,base.far])Object.freeze(obj)
  const next=sprint(base,Object.freeze(f))
  if(next===base)return next
  assert.equal(next.weight,1)
  assert.equal(next.placement,undefined)
  assert.equal(next.hipHeight,base.hipHeight)
  assert.equal(next.grip,base.grip)
  assert.ok(Math.abs(next.pose.chestSide-base.pose.chestSide)<3)
  for(const side of ['near','far'])for(const key of ['hip','knee','ankle']){
    assert.equal(next[side][key],base[side][key])
  }
  const original=world(f,base)
  world(f,next).forEach((v,i)=>close(v,original[i]))
  return next
}

test('the measured pelvis and both feet retain their world paths on fractional 120 Hz draws and seeks',()=>{
  const g=runner()
  const pictures=[]
  while(g.x< -4.35){
    const f=sampleApproach(frame(g,false),g)
    pictures.push([f,check(f)])
    g.advance(1/120)
  }
  for(const [f,legs] of pictures.reverse())assert.deepEqual(sprint(stride(f),f),legs)
})

test('run and hurdle meet at every legal release and on misses, then hand back the authored gather and load',()=>{
  const ref=runner()
  let legal=0,early=0,late=0
  for(let tick=0;ref.phase==='run';tick++,ref.step()){
    const before=ref.x<ref.window.early,after=ref.x>ref.window.late
    if((before||after)&&tick%37&&Math.min(Math.abs(ref.x-ref.window.early),
        Math.abs(ref.x-ref.window.late))>.32)continue
    const g=runner(tick)
    let previous=check(frame(g,false))
    g.release('Space')
    assert.equal(g.phase,'hurdle')
    while(g.phase==='hurdle'){
      const f=frame(g,false),raw=stride(f)
      const next=f.t<.07&&before?check(f):sprint(raw,f)
      if(!before||f.t>=.07)assert.equal(next,raw)
      if(previous&&next&&f.t<.12){
        for(const side of ['near','far'])for(const key of ['shoulder','elbow']){
          close(next[side][key],previous[side][key],f.t?7:1e-9)
        }
        if(!f.t)close(next.pose.chestSide,previous.pose.chestSide)
      }
      previous=next
      g.step()
    }
    const hit=frame(g,false),base=stride(hit)
    assert.equal(sprint(base,hit),base)
    if(before)early++
    else if(after)late++
    else{
      assert.equal(g.phase,'bed')
      assert.ok(base.placement.contact)
      legal++
    }
  }
  assert.equal(legal,33)
  assert.ok(early>10&&late>2)
  const stance={hipY:.9}
  assert.equal(sprint(stance,{phase:'landed'}),stance)
  assert.equal(sprint(null,{phase:'air'}),null)
})
