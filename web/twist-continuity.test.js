import test from 'node:test'
import assert from 'node:assert/strict'
import {SpringFlight,maxStats} from './spring-flight.js'
import {poses} from './flight.js'

function advance(g,ticks){
  for(let i=0;i<ticks;i++)g.step()
  assert.equal(g.phase,'air')
}
function setup(phase='air'){
  const g=new SpringFlight({...maxStats,unload:true},()=>1)
  g.press('Space')
  for(let i=0;i<300;i++){
    g.step()
    if(phase==='bed'?g.phase==='bed':g.count===1)return g
  }
  assert.fail('Missing first '+phase+' phase')
}
function tap(g,key='ArrowUp',amount){
  g.press(key,amount)
  g.release(key)
}

test('quarter twists keep the selected arm position, including after a half twist',()=>{
  for(const [key,shape] of [['KeyF','straight'],['KeyD','straight'],['KeyA','puck']]){
    for(const halfTicks of [0,45,48]){
      const g=setup()
      g.press(key)
      advance(g,25)
      if(halfTicks){
        tap(g)
        advance(g,halfTicks)
        assert.ok(g.pose.elbow>100)
      }
      const start=halfTicks?.5:0
      tap(g,'ArrowUp',.25)
      while(g.turns.length){
        const {pose,twist}=g
        advance(g,1)
        assert.ok(Math.abs(g.pose.elbow-pose.elbow)<12)
        if(g.twist>start&&g.twist>twist){
          assert.equal(g.pose.elbow,poses[shape].elbow)
          assert.equal(g.pose.hip,poses[shape].hip)
          assert.equal(g.puckWeight,Number(shape==='puck'))
        }
      }
      assert.equal(g.twist,start+.25)
    }
  }
})

test('a linked half twist keeps the arms wrapped without interrupting yaw',()=>{
  const g=setup()
  advance(g,25)
  tap(g)
  advance(g,45)
  assert.ok(g.pose.elbow>140)
  assert.ok(g.twist>.48&&g.twist<.5)
  tap(g)
  assert.equal(g.twistGoal,1)
  assert.equal(g.preparing,false)
  for(let i=0;i<19;i++){
    const {pose,twist}=g
    g.step()
    assert.ok(Math.abs(g.pose.elbow-pose.elbow)<12)
    assert.ok(Math.abs((g.twist-twist)*360-7)<1e-6)
  }
  assert.ok(g.pose.elbow>140)
  advance(g,8)
  assert.equal(g.twist,1)
  assert.equal(g.turns.length,0)
})

test('a single half twist and a tap midway through opening keep the arms and neck continuous',()=>{
  for(const second of [null,54]){
    const g=setup()
    advance(g,25)
    tap(g)
    for(let i=0;i<128;i++){
      const p=g.pose
      if(i===second)tap(g)
      g.step()
      assert.ok(Math.abs(g.pose.elbow-p.elbow)<12)
      assert.ok(Math.abs(g.pose.neckTwist-p.neckTwist)<2)
      if(i===45)assert.ok(g.pose.elbow>140)
    }
    assert.equal(g.twist,second?1:.5)
    assert.equal(g.pose.elbow,poses.straight.elbow)
  }
})

test('releasing a shape while returning from a twist opens without refolding',()=>{
  for(const key of ['KeyS','KeyD']){
    const g=setup()
    g.press(key)
    advance(g,25)
    tap(g)
    advance(g,50)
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
        advance(g,65)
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
      advance(g,48)
      assert.equal(g.twist,before+.5)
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
