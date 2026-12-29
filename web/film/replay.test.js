import test from 'node:test'
import assert from 'node:assert/strict'
import {savedClips} from '../../transition/saved-clips.mjs'
import {session} from '../../transition/session.js'
import {bodyMeter,poses,standing} from '../flight.js'
import {Pass} from '../dmt/pass.js'
import {example,replay,stepFrame} from '../dmt/replay.js'
import {runSpeed,stepIndex} from '../dmt/approach.js'
import {stride} from '../dmt/stride.js'
import {along,bed,matHeight} from '../dmt/course.js'
import {displacement} from '../dmt/rebound.js'
import {soleCenter} from '../dmt/landing.js'
import {sampleReplay} from './replay.js'
import {halfOut} from './half-out.test-fixture.js'
import {rollingSole} from '../dmt/flat-bed.js'

const rad=Math.PI/180
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+' expected '+b+' ± '+e)
const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const demo=replay({},meter,null,clips)
const game=new Pass({},meter,clips)
for(let i=0;i<2400&&!game.ended;i++){example(game);game.step()}

test('integer steps and incompatible contacts return the original snapshot',()=>{
  assert.equal(sampleReplay([],0),undefined)
  assert.equal(sampleReplay(demo,-.1),demo[0])
  assert.equal(sampleReplay(demo,demo.length+1),demo.at(-1))
  for(let i=0;i<demo.length;i++){
    assert.equal(sampleReplay(demo,i),demo[i])
    const a=demo[i],b=demo[i+1]
    if(!b||a.phase!==b.phase||!!a.stance!==!!b.stance)assert.equal(sampleReplay(demo,i+.9),a)
    else assert.notEqual(sampleReplay(demo,i+.9),a)
  }
  const a=demo.find(f=>f.phase==='bed'&&f.depth>.25)
  for(const change of [{leg:'Dismount'},{plant:a.plant+.1},{t:0},
    {surface:null},{surface:{...a.surface,rows:a.surface.rows+1}}]){
    assert.equal(sampleReplay([a,{...a,...change}],.5),a)
  }
})

test('wrapped whole-body and joint angles take the short arc and events stay on the left tick',()=>{
  const a=Object.freeze({phase:'air',stage:'rise',total:3,keys:new Set(['KeyS']),charge:.5,
    angle:1079*rad,yaw:-179*rad,pose:Object.freeze({hip:15,wristTwist:178})})
  const b=Object.freeze({phase:'air',stage:'fall',total:3.005,keys:new Set(),charge:0,
    angle:rad,yaw:179*rad,pose:Object.freeze({hip:35,wristTwist:-178})})
  const frames=Object.freeze([a,b]),s=sampleReplay(frames,.5)
  near(s.angle,1080*rad)
  near(s.yaw,-180*rad)
  assert.deepEqual(s.pose,{hip:25,wristTwist:180})
  for(const k of ['keys','stage','total','charge'])assert.equal(s[k],a[k])
  sampleReplay(frames,.95)
  sampleReplay(frames,.1)
  assert.deepEqual(sampleReplay(frames,.5),s)
})

test('120 Hz ballistic playback stays inside the 5 ms chord error at every speed',()=>{
  const dt=stepFrame,g=9.81,y=t=>1+7*t-g*t*t/2
  const frames=Array.from({length:201},(_,i)=>{
    const t=i*dt
    return {phase:'air',t,x:4-2*t,airY:y(t),v:7-g*t,angle:-15*t}
  })
  for(const speed of [1,.5,.25]){
    const period=speed*game.timeScale/120
    for(let n=0;n*period<1;n++){
      const t=n*period,s=sampleReplay(frames,t/dt)
      near(s.t,t)
      near(s.x,4-2*t)
      near(s.angle,-15*t)
      near(s.v,7-g*t)
      near(s.airY,y(t),g*dt*dt/8+1e-12)
    }
  }
})

test('the recorded run has uniform travel at 120 Hz, including draws sharing one tick',()=>{
  const start=demo.findIndex(f=>f.vx===runSpeed),end=demo.findIndex(f=>!f.run)-1
  for(const speed of [1,.5,.25]){
    const step=game.timeScale*speed/(120*stepFrame),distance=runSpeed*stepFrame*step
    let raw=0,count=0
    for(let i=start;i+step<end;i+=step){
      near(sampleReplay(demo,i+step).x-sampleReplay(demo,i).x,distance)
      const delta=demo[Math.floor(i+step)].x-demo[Math.floor(i)].x
      raw+=(delta/distance-1)**2
      count++
    }
    assert.ok(count>200&&Math.sqrt(raw/count)>.25)
  }
})

test('the stride solver keeps each support foot fixed through fractional steps and gathers on the incline',()=>{
  const plants=[]
  for(let i=0;demo[i+1].run;i++){
    const f=sampleReplay(demo,i+.5),legs=stride(f),j=stepIndex(f.x)
    const limb=j%2?legs.far:legs.near
    const roll=game.profile(limb.hip-limb.knee-limb.ankle)
    meter.sole(legs.pose,0,0,rig=>{
      const m=rig.sides[j%2].ankle.matrixWorld.elements
      if(Math.abs(legs.hipHeight+m[13]-roll.h)<1e-7)(plants[j]??=[]).push(f.x+m[12]-roll.dx)
    },legs)
  }
  assert.equal(plants.length,10)
  for(const p of plants){
    assert.ok(p.length>=20)
    near(Math.max(...p),Math.min(...p))
  }
  const launch=demo.findIndex(f=>f.phase==='hurdle')
  for(let i=launch;demo[i+1].phase==='hurdle';i++){
    const a=demo[i],b=demo[i+1],s=sampleReplay(demo,i+.5)
    near(s.t,a.t+stepFrame/2)
    near(s.v,(a.v+b.v)/2)
    const legs=stride(s)
    assert.ok(Number.isFinite(legs.placement.y)&&Number.isFinite(legs.near.hip))
  }
})

test('bed, body and final ring fade sample together without reusing a writable grid',()=>{
  let loaded=0,fades=0
  for(let i=0;i<demo.length-1;i++){
    const a=demo[i],b=demo[i+1]
    if(!a.surface||a.phase!==b.phase)continue
    const before=a.surface.heights.slice(),s=sampleReplay(demo,i+.5)
    near(s.hullY,(a.hullY+b.hullY)/2)
    near(s.depth,(a.depth+b.depth)/2)
    near(s.ring,(a.ring+b.ring)/2)
    const grid=s.surface.heights
    assert.notEqual(grid,a.surface.heights)
    if(!b.surface){
      assert.ok(s.ring>0)
      assert.deepEqual(grid,before)
      fades++
      continue
    }
    assert.notEqual(grid,b.surface.heights)
    for(let j=0;j<grid.length;j++)near(grid[j],(before[j]+b.surface.heights[j])/2)
    if(a.depth&&b.depth){
      const sole=f=>f.flatStroke?rollingSole({...f,inertia:meter,profile:game.profile}):meter.sole(f.pose,f.yaw,f.angle)
      const foot=sole(s)
      near(s.plant,a.plant)
      // The Worlds flat bed anchors a rolling sole. On the incline the
      // first upward push follows the hull as it leaves the spring nodes.
      if(a.flatStroke){
        near(s.x+foot.dx,a.x+sole(a).dx,.001)
        near(s.footLevel,(a.footLevel+b.footLevel)/2)
        near(s.airY-foot.height,bed(s.plant)+s.footLevel,.002)
      }else{
        near(s.x+foot.dx,s.plant,.001)
        // The stage records the support used during integration, before
        // the resulting velocity can trigger a change on the next tick.
        const y=f=>f.stage==='rebound'?f.hullY:displacement(f.surface,along(f.plant),0)
        near(s.airY-foot.height,bed(s.plant)+(y(a)+y(b))/2,.002)
      }
      loaded++
    }
    const expected=grid.slice()
    grid[0]+=1
    assert.deepEqual(a.surface.heights,before)
    assert.deepEqual(sampleReplay(demo,i+.5).surface.heights,expected)
  }
  assert.ok(loaded>50)
  assert.equal(fades,2)
})

test('a stick and two-step recoveries keep each loaded sock on the mat in both directions',()=>{
  for(const frames of [demo,halfOut(1355,meter,clips),halfOut(1400,meter,clips)]){
    const hit=frames.findIndex(f=>f.phase==='landed')
    assert.ok(hit>0)
    const count=frames===demo?0:2
    assert.equal(frames.at(-1).result.count,count)
    let changes=0
    for(let i=hit+1;i<frames.length-1;i++){
      const a=frames[i],b=frames[i+1],s=sampleReplay(frames,i+.5)
      assert.equal(s.arrival,a.arrival)
      assert.equal(s.matX,a.matX)
      assert.equal(s.footfalls,a.footfalls)
      if(a.matX!==b.matX){
        assert.equal(s,a)
        changes++
        continue
      }
      near(s.matDent,(a.matDent+b.matDent)/2)
      const {stance,arrival}=s,side=Math.cos(s.yaw)>0?1:-1
      const support=s.footfalls%2?'near':'far',leg=stance[support]
      const tilt=arrival.tilt+(s.angle-arrival.angle)/rad
      const roll=game.profile(leg.hip-leg.knee-leg.ankle+side*tilt)
      meter.sole(s.pose,s.yaw,s.angle,(rig,center,sole)=>{
        const ankle=rig.sides[support==='near'?0:1].ankle.matrixWorld.elements
        near(stance.hipX+ankle[12]+side*(soleCenter-roll.dx),s.matX,.00025)
        near(stance.hipY+center.y-sole.height,matHeight-s.matDent,.0003)
        near(stance.hipX+center.x,s.x,.002)
      },stance)
    }
    assert.equal(changes,count)
  }
})

test('the projected support ankle follows its world path through a quarter-turn landing',()=>{
  function frame(yaw,angle,hipX,hipY,hip,knee,footfalls){
    const leg={hip,knee,ankle:-9,shoulder:30,elbow:12}
    return {phase:'landed',pose:standing,yaw,angle,footfalls,
      stance:{hipX,hipY,weight:1,near:leg,far:leg}}
  }
  function point(f){
    return meter.sole(f.pose,f.yaw,f.angle,rig=>{
      const m=rig.sides[f.footfalls?0:1].ankle.matrixWorld.elements
      return [f.stance.hipX+m[12],f.stance.hipY+m[13]]
    },f.stance)
  }
  for(const yaw of [Math.PI/2,-Math.PI/2])for(const count of [0,1]){
    const a=frame(yaw,.14,4.2,1.14,26,47,count)
    const b=frame(yaw,.13,4.21,1.12,29,53,count)
    const from=point(a),to=point(b)
    for(const u of [.1,.5,.85]){
      const sample=point(sampleReplay([a,b],u))
      for(const j of [0,1])near(sample[j],from[j]+u*(to[j]-from[j]))
    }
  }
})

test('a missed rotation samples the articulated fall and its own terrain displacement',()=>{
  const frames=replay({},meter,game.inputs.filter(e=>e.key!=='ArrowUp'),clips)
  const hit=frames.findIndex(f=>f.fall)
  assert.ok(hit>0)
  assert.equal(sampleReplay(frames,hit-.2),frames[hit-1])
  let loaded=false
  for(let i=hit;i<frames.length-1;i++){
    const a=frames[i].fall,b=frames[i+1].fall,s=sampleReplay(frames,i+.5).fall
    assert.equal(s.terrain,a.terrain)
    for(const k of ['x','y','angle','yaw','depth'])near(s[k],(a[k]+b[k])/2)
    near(s.pose.knee,(a.pose.knee+b.pose.knee)/2)
    if(s.depth>.1)loaded=true
  }
  assert.ok(loaded)
})
