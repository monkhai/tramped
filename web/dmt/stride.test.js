import test from 'node:test'
import assert from 'node:assert/strict'
import {createAthlete} from '../../pose/athlete.js'
import {bodyMeter} from '../flight.js'
import {displayRig} from '../visuals/rig.js'
import {measure} from '../anatomy.js'
import {Pass} from './pass.js'
import {replay,stepFrame} from './replay.js'
import {impact} from './sound.js'
import {footProfile} from './landing-motion.js'
import {stepIndex,strikeX,runPhase} from './approach.js'
import {stride} from './stride.js'

const meter=bodyMeter(),profile=footProfile(meter)
const near=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,a+' ≠ '+b)
const deg=180/Math.PI

test('a planted foot changes sides on the same tick as the existing step sound',()=>{
  for(let i=1;i<=12;i++){
    const x=strikeX(i)
    near(2*(runPhase(x)+.005),i)
    assert.equal(stepIndex(x-.000001),i-1)
    assert.equal(stepIndex(x+.000001),i)
    const state={phase:'run',run:true,vx:7}
    const event=impact({...state,total:0,x:x-.000001},{...state,total:stepFrame,x:x+.000001})
    assert.equal(event[0],'step')
  }
})

test('the fitted runner rolls through support with under 5 mm of slip and no knee pop',()=>{
  const rig=displayRig(),plants=[]
  let previous
  for(const f of replay({},meter)){
    if(!f.run)break
    const legs=stride(f)
    rig.applyPose(legs.pose,false,0,legs)
    const y=Math.max(legs.hipHeight,-measure(rig).minY)
    near(y,legs.hipHeight,.0005)
    const knees=rig.sides.map(side=>-side.knee.rotation.z*deg)
    if(previous)knees.forEach((a,i)=>near(a,previous[i],7))
    previous=knees
    // Measure the fitted ankle in world space. Subtract the distance
    // travelled by rolling over the curved sock, which is not slippage.
    const i=stepIndex(f.x),side=rig.sides[i%2],m=side.ankle.matrixWorld.elements
    const pitch=(side.thigh.rotation.z+side.knee.rotation.z+side.ankle.rotation.z)*deg-legs.pose.lean
    const sole=profile(pitch)
    if(Math.abs(m[13]+y-sole.h)<.006)(plants[i]??=[]).push(f.x+m[12]-sole.dx)
  }
  assert.equal(plants.length,10)
  for(const samples of plants){
    assert.ok(samples.length>=20)
    assert.ok(Math.max(...samples)-Math.min(...samples)<.005)
  }
})

test('every release in the takeoff window starts at the live pose and gathers without a cut',()=>{
  const rig=createAthlete({contactsOnly:true})
  const runner=new Pass({},meter)
  runner.press('Space')
  let count=0
  for(let tick=0;runner.phase==='run'&&runner.x<=runner.window.late;tick++,runner.step()){
    if(runner.x<runner.window.early)continue
    const g=new Pass({},meter)
    g.press('Space')
    for(let j=0;j<tick;j++)g.step()
    const running=stride(g)
    g.release('Space')
    const release=stride(g)
    near(running.hipHeight,release.hipHeight)
    for(const part of ['near','far','pose']){
      for(const key in running[part])near(running[part][key],release[part][key])
    }
    let previous
    for(let frame=0;frame<=62;frame++,g.step()){
      const legs=stride(g)
      if(frame>=59)assert.equal(legs,null)
      rig.applyPose(legs?.pose??g.pose,true,0,legs)
      const angles=rig.sides.flatMap(side=>
        ['thigh','knee','ankle','shoulder','elbow'].map(j=>side[j].rotation.z*deg))
      if(previous)angles.forEach((a,i)=>near(a,previous[i],7))
      previous=angles
    }
    count++
  }
  assert.equal(count,33)
})

test('the running grip opens during the hurdle and cannot leak into the next pose on a seek',()=>{
  const rig=displayRig(),frames=replay({},meter)
  const mesh=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  function surface(pose,legs){
    rig.applyPose(pose,false,0,legs)
    return mesh.geometry.attributes.position.array.slice()
  }
  const bed=frames.find(f=>f.phase==='bed')
  const entry=surface(bed.pose,null)
  const arms=stride(frames.find(f=>f.run&&f.vx>7))
  const open=surface(arms.pose,{...arms,grip:0})
  const curled=surface(arms.pose,arms)
  assert.ok(curled.some((v,i)=>Math.abs(v-open[i])>.025))
  assert.deepEqual(surface(bed.pose,null),entry)
  const launch=frames.findIndex(f=>f.phase==='hurdle')
  let last=arms.grip
  for(const f of frames.slice(launch,launch+26)){
    const legs=stride(f)
    assert.ok(legs.grip>=0&&legs.grip<=last)
    last=legs.grip
  }
  assert.equal(last,0)
})
