import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {SpringFlight,maxStats} from './spring-flight.js'
import {poses} from './flight.js'
import {displayRig} from './visuals/rig.js'
import {springFrame} from './visuals/spring-frame.js'

function advance(g,ticks){
  for(let i=0;i<ticks;i++)g.step()
  assert.equal(g.phase,'air')
}
function setup(phase='air',jump=1){
  const g=new SpringFlight({...maxStats,unload:true},()=>1)
  g.press('Space')
  for(let i=0;i<2000;i++){
    g.step()
    if(phase==='bed'?g.phase==='bed':g.count===jump)return g
  }
  assert.fail('Missing first '+phase+' phase')
}
function tap(g,key='ArrowUp',amount){
  g.press(key,amount)
  g.release(key)
}
const rig=displayRig()
function armPositions(g){
  const {pose,puckWeight}=springFrame(g)
  const {hold}=rig.applyPose(pose,true,puckWeight)
  const chest=rig.joints.chest.matrixWorld.clone().invert()
  const local=bone=>new Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(chest)
  return rig.sides.map(side=>({wrist:local(side.wrist),elbow:local(side.elbow),hold}))
}

test('relaxed quarter twists keep straight arms from layout, pike and puck',()=>{
  for(const [key,shape] of [['KeyF','straight'],['KeyD','straight'],['KeyA','puck']]){
    const g=setup()
    g.press(key)
    advance(g,25)
    tap(g,'ArrowUp',.25)
    const rates=[]
    while(g.turns.length){
      const {pose,twist}=g
      advance(g,1)
      assert.ok(Math.abs(g.pose.elbow-pose.elbow)<12)
      if(g.twist>twist){
        assert.equal(g.pose.elbow,poses.straight.elbow)
        assert.equal(g.pose.hip,poses[shape].hip)
        assert.equal(g.puckWeight,0)
        rates.push(g.twist-twist)
      }
    }
    const peak=Math.max(...rates)
    assert.ok(rates[0]<peak/10 && rates.at(-1)<peak/10)
    assert.equal(g.twist,.25)
  }
})

test('rapid taps pull in the arms even for a single full twist',()=>{
  for(const [gap,taps,wrap] of [[55,2,true],[150,2,true],[250,2,false],[280,4,false],[0,1,false]]){
    const g=setup('air',taps===4?3:1)
    const interval=Math.round(gap*g.timeScale/(1000*g.stepSize))
    advance(g,25)
    tap(g)
    let peakElbow=0,peakRate=0
    for(let i=0;g.twist<taps/2;i++){
      if(i&&interval&&i%interval===0&&i/interval<taps)tap(g)
      const {twist,pose}=g
      advance(g,1)
      const rate=(g.twist-twist)/g.stepSize
      assert.ok(rate>=0)
      assert.ok(Math.abs(g.pose.elbow-pose.elbow)<8)
      peakRate=Math.max(peakRate,rate)
      peakElbow=Math.max(peakElbow,g.pose.elbow)
    }
    if(wrap){
      assert.ok(peakElbow>130)
      assert.ok(peakRate>3.5)
    }else{
      assert.ok(peakElbow<10)
      assert.ok(peakRate<2.4)
    }
    assert.equal(g.pose.elbow,poses.straight.elbow)
  }
})

test('the arms lower from takeoff without delaying the first quarter turn',()=>{
  const g=setup()
  advance(g,25)
  tap(g,'ArrowUp',.25)
  let previous=armPositions(g)[0].wrist,lowering=0
  while(g.turns.length){
    advance(g,1)
    const {wrist,hold}=armPositions(g)[0]
    assert.equal(hold,0,'the hand must stay open during the downswing')
    assert.ok(wrist.distanceTo(previous)<.075)
    if(g.twist>0){
      assert.ok(wrist.x<.20,'the arms reached forward during yaw')
      if(wrist.y<previous.y)lowering++
    }
    previous=wrist
  }
  assert.ok(lowering>8)
  assert.ok(previous.y<-.38)
  assert.equal(g.twist,.25)
})

test('another rapid tap keeps the hands moving through the pull',()=>{
  const g=setup()
  advance(g,25)
  tap(g)
  advance(g,15)
  tap(g)
  advance(g,14)
  const before=g.pose.elbow
  advance(g,1)
  const atTap=g.pose.elbow
  tap(g)
  advance(g,1)
  const after=g.pose.elbow
  assert.ok(atTap-before>5)
  assert.ok(Math.abs((after-atTap)-(atTap-before))<1)
})

test('wrists rise gradually, pass from waist to chest over 10 ms of tap spacing, then ease up to the shoulder',()=>{
  for(const key of ['KeyF','KeyA']){
    for(const [gap,minY,maxY] of [
      [275,-.41,-.36], // down
      [215,-.36,-.32],
      [200,-.20,-.15], // waist
      [195,-.09,-.04],
      [190,-.03,.01], // chest
      [170,.04,.08],
      [150,.09,.12] // shoulder
    ]){
      const g=setup()
      g.press(key)
      advance(g,25)
      tap(g)
      g.advance(gap/1000)
      tap(g)
      const previous=[]
      let peak=-Infinity
      while(g.turns.length){
        advance(g,1)
        for(const [i,{wrist,elbow}] of armPositions(g).entries()){
          peak=Math.max(peak,wrist.y)
          assert.ok(wrist.x<.20,'wrist reached too far forward')
          if(key==='KeyF')assert.ok(Math.abs(elbow.z)<.21)
          if(key==='KeyA'&&wrist.y<-.26)assert.ok(Math.abs(wrist.z)>.19,'wrist inside thigh')
          if(previous[i]){
            const limit=gap>=200?.025:.065
            assert.ok(wrist.distanceTo(previous[i])<limit,'wrist jumped in one tick')
          }
          previous[i]=wrist
        }
      }
      assert.ok(peak>minY&&peak<maxY,`${key} at ${gap} ms reached ${peak}`)
      assert.equal(g.twist,1)
    }
  }
})

test('mixed taps carry yaw speed through a retap during braking',()=>{
  for(const [first,second] of [[.25,.5],[.5,.25]]){
    const g=setup()
    advance(g,25)
    tap(g,'ArrowUp',first)
    while(g.turns[0].end-g.t>.045)advance(g,1)
    const {twist,twistRate}=g
    assert.ok(twistRate>0 && twist<first)
    tap(g,'ArrowUp',second)
    assert.equal(g.preparing,false)
    assert.equal(g.twist,twist)
    assert.equal(g.turns[0].fromRate,twistRate)
    advance(g,1)
    assert.ok(Math.abs((g.twist-twist)/g.stepSize-twistRate)<.05)
    while(g.turns.length){
      const before=g.twist
      advance(g,1)
      assert.ok(g.twist>before)
    }
    assert.equal(g.twist,.75)
  }
})

test('releasing a shape while returning from a twist opens without refolding',()=>{
  for(const key of ['KeyS','KeyD']){
    const g=setup()
    g.press(key)
    advance(g,25)
    tap(g)
    while(g.turns.length)advance(g,1)
    assert.equal(g.twist,.5)
    g.release(key)
    for(let i=0;i<20;i++){
      const hip=g.pose.hip
      g.step()
      assert.ok(g.pose.hip<=hip+.01)
    }
    assert.equal(g.activeShape,'open')
    assert.equal(g.pose.hip,poses.straight.hip)
  }
})

test('reversing an unfinished fold takes time, both on entry and between half twists',()=>{
  for(const [key,shape,goal] of [['KeyD','pike','straight'],['KeyS','tuck','straight']]){
    for(const retap of [false,true]){
      const g=setup()
      g.press(key)
      if(retap){
        advance(g,25)
        tap(g)
        while(g.turns.length)advance(g,1)
        advance(g,4)
        assert.equal(g.twist,.5)
        assert.equal(g.activeShape,'twist')
      }else advance(g,19)
      assert.equal(g.nextShape,shape)
      const before=g.twist
      tap(g)
      assert.equal(g.preparing,true)
      for(let i=0;i<21&&g.preparing;i++){
        const p=g.pose
        assert.equal(g.twist,before)
        g.step()
        for(const joint of ['hip','knee','wristTwist'])
          assert.ok(Math.abs(g.pose[joint]-p[joint])<12,shape+' '+joint+' moved too far in one step')
      }
      assert.equal(g.twisting,true)
      assert.equal(g.activeShape,'twist')
      assert.equal(g.pose.hip,poses[goal].hip)
      assert.equal(g.pose.knee,poses[goal].knee)
      while(g.turns.length)advance(g,1)
      assert.equal(g.twist,before+.5)
      while(g.activeShape==='twist')advance(g,1)
      assert.equal(g.activeShape,shape)
    }
  }
})

test('a zero-charge release cannot arm a flip on a straight twist',()=>{
  for(const phase of ['air','bed']){
    const g=setup(phase)
    tap(g,'ArrowLeft')
    for(let i=0;i<200&&!g.count;i++)g.step()
    tap(g)
    advance(g,33)
    assert.equal(g.activeShape,'twist')
    assert.ok(g.twist>0)
    assert.equal(g.flipped,false)
    assert.equal(g.kicks,0)
    assert.equal(g.spin,0)
  }
})
