import test from 'node:test'
import assert from 'node:assert/strict'
import {SpringFlight,maxStats} from './spring-flight.js'
import {poses} from './flight.js'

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
  for(const [gap,taps,wrap] of [[55,2,true],[220,2,true],[250,2,true],[330,2,false],[330,4,false],[0,1,false]]){
    const g=setup('air',taps===4?3:1)
    const interval=Math.round(gap*g.timeScale/(1000*g.stepSize))
    advance(g,25)
    tap(g)
    let peakElbow=0,peakRate=0,finish
    for(let i=1;!finish;i++){
      if(interval && i%interval===0 && i/interval<taps)tap(g)
      const {twist,pose}=g
      advance(g,1)
      const rate=(g.twist-twist)/g.stepSize
      assert.ok(rate>=0)
      assert.ok(Math.abs(g.pose.elbow-pose.elbow)<17)
      peakRate=Math.max(peakRate,rate)
      peakElbow=Math.max(peakElbow,g.pose.elbow)
      if(g.twist===taps/2)finish=i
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
