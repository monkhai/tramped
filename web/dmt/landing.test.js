import test from 'node:test'
import assert from 'node:assert/strict'
import {createAthlete} from '../../pose/athlete.js'
import {measure} from '../anatomy.js'
import {bodyMeter} from '../flight.js'
import {matHeight,zone} from './course.js'
import {balanceAt,planLanding,soleCenter} from './landing.js'
import {Pass} from './pass.js'
import {example,frame,replay} from './replay.js'
import {impact} from './sound.js'

const close=(x,y,eps=1e-7)=>assert.ok(Math.abs(x-y)<eps,x+' ≠ '+y)
const plan=changes=>planLanding({x:0,support:0,height:1,vx:0,v:-8,spin:0,inertia:.18,facing:1,...changes})
const meter=bodyMeter()

// Start with the quad tuck example. Vary the timing of a late half-out
// on dismount, or use the split-twist pike to face the other way.
function attempt(ms,tuck=true,offset=0){
  const g=new Pass({routine:tuck?'quad':'split'},meter)
  for(let i=0;i<2400&&!g.ended;i++){
    if(g.phase==='air'&&g.leg==='Dismount'){
      const time=Math.round(g.t*1000)
      // Translate the same airborne trial for mat-edge checks only.
      if(time===300)g.x+=offset
      if(time===ms)g.press('ArrowUp')
      if(time===ms+45)g.release(tuck?'KeyS':'KeyD')
      if(time===ms+55)g.release('ArrowUp')
    }else example(g)
    g.step()
  }
  assert.ok(g.ended&&g.landing)
  return g
}

test('a vertical arrival compresses the mat without manufacturing horizontal travel',()=>{
  const soft=plan({v:-4}),hard=plan({v:-9})
  assert.ok(hard.dent>soft.dent&&hard.compression>soft.compression&&hard.low<soft.low)
  for(const p of [soft,hard]){
    close(p.energy,p.dissipated)
    close(p.travel,0)
    assert.equal(p.steps.length,0)
    close(balanceAt(p,p.compression).v,0)
  }
})

test('more horizontal momentum increases step length and eventually requires another foot',()=>{
  let previous=0
  for(const [vx,count] of [[.4,0],[.8,1],[1.25,1],[1.9,2],[2.5,3]]){
    const p=plan({vx})
    assert.ok(!p.lost)
    assert.equal(p.steps.length,count)
    assert.ok(p.travel>=previous)
    previous=p.travel
    close(balanceAt(p,0).v,vx)
    for(const step of p.steps){
      const before=balanceAt(p,step.end-1e-9),after=balanceAt(p,step.end)
      close(before.x,after.x)
      assert.ok(Math.abs(after.v)<Math.abs(before.v))
    }
    close(balanceAt(p,p.duration).x,p.rest.base)
    close(balanceAt(p,p.duration).v,0)
  }
  assert.ok(plan({vx:3}).lost)
})

test('foot placement, descent and residual spin can reverse the catch at the same approach speed',()=>{
  const contact={vx:1.55,support:.26}
  assert.ok(plan({...contact,v:-4}).travel===0)
  assert.ok(plan({...contact,v:-8}).travel<0)
  assert.ok(plan({...contact,v:-8,support:0}).travel>0)
  const step=spin=>plan({vx:1.7,support:.2,spin}).travel
  assert.ok(step(-9)>0&&step(0)===0&&step(9)<0)
})

test('mirrored impacts mirror every support and velocity in world coordinates',()=>{
  const a=plan({vx:2.1,support:.04,spin:-2}),b=plan({vx:-2.1,support:-.04,spin:2,facing:-1})
  assert.equal(a.steps.length,2)
  assert.equal(a.steps.length,b.steps.length)
  close(a.travel,-b.travel)
  for(let t=0;t<a.duration;t+=.005){
    const left=balanceAt(b,t),right=balanceAt(a,t)
    close(left.x,-right.x)
    close(left.v,-right.v)
  }
})

test('earlier and later half-outs give backward steps, a stick, then forward steps',()=>{
  for(const [ms,expected,sign] of [[1355,2,-1],[1365,1,-1],[1380,0,0],[1395,1,1],[1400,2,1]]){
    const g=attempt(ms),p=g.landing
    assert.equal(g.outcome.zone,zone(g.plant))
    assert.equal(g.outcome.count,expected)
    assert.equal(Math.sign(g.outcome.travel),sign)
    close(g.vx,g.impact.vx)
    close(g.v,g.impact.v)
    close(g.spin,g.impact.spin)
    g.advance(3)
    assert.equal(g.footfalls,expected)
    close(g.x,p.rest.base)
    assert.equal(g.vx,0)
    assert.equal(g.v,0)
    assert.equal(g.matDent,0)
  }
})

test('zone is measured at touchdown and a catch beyond the mat fails',()=>{
  const inside=attempt(1400,true,.45)
  assert.equal(inside.outcome.zone,'A')
  assert.equal(zone(inside.landing.rest.base),'B')
  const outside=attempt(1400,true,3.1)
  assert.equal(zone(outside.plant),'C')
  assert.equal(zone(outside.landing.rest.base),'')
  assert.equal(outside.outcome.message,'No room to step')
  outside.advance(2)
  assert.equal(outside.phase,'miss')
})

test('back and forward are body-relative while the distance stays signed in screen space',()=>{
  const right=attempt(1395),left=attempt(1420,false)
  assert.equal(right.outcome.message,'1 step forward')
  assert.equal(left.outcome.message,'1 step back')
  assert.ok(right.outcome.travel>0&&left.outcome.travel>0)
  assert.equal(left.landing.facing,-1)
})

test('the mesh tracks its centre of mass and planted sock through compression, stepping and salute',()=>{
  const rig=createAthlete()
  for(const g of [attempt(1355),attempt(1380),attempt(1400),attempt(1425,false),attempt(1430,false)]){
    const p=g.landing
    while(g.t<p.duration){
      const prev=g.stance
      g.step()
      const {stance}=g
      if(prev&&g.t>p.compression)assert.ok(stance.hipY-prev.hipY<.009)
      rig.root.rotation.set(0,g.yaw,g.angle,'ZYX')
      rig.applyPose(g.pose,true,0,stance)
      const {center,minY}=measure(rig)
      close(stance.hipX+center.x,g.x,.003)
      close(stance.hipY+center.y,g.airY)
      close(stance.hipY+minY,matHeight-g.matDent,.001)
      const fixed=g.footfalls%2===0?'far':'near'
      const ankle=rig.sides.find(s=>s.s===(fixed==='near'?1:-1)).ankle.matrixWorld.elements
      const leg=stance[fixed]
      const tilt=g.impact.tilt+(g.angle-g.impact.angle)*180/Math.PI
      const roll=g.profile(leg.hip-leg.knee-leg.ankle+tilt*p.facing)
      const base=stance.hipX+ankle[12]+p.facing*(soleCenter-roll.dx)
      close(base,g.matX,.001)
      for(const limb of [stance.near,stance.far]){
        assert.ok(limb.knee<=150&&limb.knee>=0)
        assert.ok(limb.ankle>=-31&&limb.ankle<78)
      }
    }
  }
})

test('an unreachable landing loads the feet before falling in the direction of lost balance',()=>{
  for(const [ms,sign] of [[1350,-1],[1410,1]]){
    const g=attempt(ms)
    assert.equal(g.outcome.message,'Lost balance')
    assert.equal(g.lastLanding.ok,false)
    const x=g.x
    g.step()
    assert.ok(g.matDent>0&&!g.fall)
    g.advance(2)
    assert.equal(g.phase,'miss')
    assert.ok((g.fall.x-x)*sign>.3)
    assert.ok(g.fall.y<matHeight+.35)
  }
})

test('replay keeps all foot placements and emits one strike per recovery step',()=>{
  const g=attempt(1400),frames=replay(g.settings,meter,g.inputs)
  const i=frames.findIndex(f=>f.ended)
  const strikes=[]
  for(let j=i;j<frames.length;j++){
    const sound=impact(frames[j-1],frames[j])
    if(sound)strikes.push(sound[0])
    const now=frames[j]
    assert.deepEqual(now.stance,frame(g,false).stance)
    close(now.arrival.v,g.impact.v)
    close(now.arrival.vx,g.impact.vx)
    const plant=g.landing.steps[now.footfalls-1]?.to??g.landing.support
    close(now.stepTravel,plant-g.landing.support)
    g.step()
  }
  assert.deepEqual(strikes,['foam','step','step'])
  assert.deepEqual(frames.at(-1).result,g.outcome)
  assert.ok(frames.at(-1).t>g.landing.duration)
})
