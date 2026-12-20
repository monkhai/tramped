import assert from 'node:assert/strict'
import test from 'node:test'
import {clearControls,chargeFeedback,missFeedback} from './practice-controls.js'
import {assign,standard} from './keys.js'

test('release timing offers a flip on the bed or on the rise and keeps the full charge visible',()=>{
  const game={releaseTiming:true,hand:-1,armed:0,phase:'air',v:-2,spin:0,charge:1}
  assert.equal(chargeFeedback(game).hint,'Keep charging until the bed')
  game.phase='bed'
  const prompt={title:'Full power',hint:'Release now',urgent:true}
  assert.deepEqual(chargeFeedback(game),prompt)
  game.phase='air'
  game.v=4
  assert.deepEqual(chargeFeedback(game),prompt)
  game.heldShape='straight'
  assert.equal(chargeFeedback(game).hint,'Release → · keep F held')
  game.spin=-2
  assert.equal(chargeFeedback(game).hint,'Keep charging until the bed')
  game.v=-2
  assert.equal(chargeFeedback(game).hint,'Keep charging until the bed')
  game.phase='miss'
  assert.equal(chargeFeedback(game).hint,'')
})

test('layout cues distinguish the charged direction from the shape key and flag reduced spin',()=>{
  const game={releaseTiming:true,phase:'bed',hand:1,charge:1,heldShape:'straight'}
  const map=assign(assign(standard,'KeyF','KeyM'),'ArrowLeft','KeyA')
  assert.deepEqual(chargeFeedback(game,map),{title:'Full power',hint:'Release A · keep M held',urgent:true})
  Object.assign(game,{phase:'air',activeShape:'straight',v:2,layoutCarry:1})
  assert.equal(chargeFeedback(game,map).hint,'Release A · keep M held')
  for(const layoutCarry of [.8,0])
    assert.equal(chargeFeedback({...game,layoutCarry},map).hint,'Release A · reduced spin')
})

test('a queued release and partial charges have separate cues',()=>{
  const waiting={releaseTiming:true,phase:'bed',armed:.8,hand:0,charge:0}
  assert.deepEqual(chargeFeedback(waiting),{title:'Flip queued',hint:'Flip starts at takeoff'})
  const next={...waiting,hand:1,charge:.999}
  assert.deepEqual(chargeFeedback(next),{title:'Charge 99%',hint:'Release to flip at takeoff'})
  assert.equal(chargeFeedback({...next,phase:'air',v:1,armed:0}).hint,'Release to flip before the peak')
})

test('the opening prompt follows the held shape, remapped keys, and release timing',()=>{
  const flight={releaseTiming:true,phase:'air',spin:2,openNow:true,hand:0}
  for(const [heldShape,action] of [['straight','KeyF'],['tuck','KeyS'],['pike','KeyD']]){
    const map=assign(standard,action,'KeyM')
    assert.deepEqual(chargeFeedback({...flight,heldShape},map),{
      title:'Flip charge',hint:'Release M to open',urgent:true
    })
    assert.equal(chargeFeedback({...flight,heldShape,openNow:false},map).hint,'')
  }
  assert.equal(chargeFeedback(flight).hint,'')
})

test('a held flip can launch at takeoff or lock partial power on the bed',()=>{
  const game={hand:1,armed:0,phase:'bed',charge:0}
  assert.equal(chargeFeedback(game).title,'Charge 0%')
  game.charge=.5268
  assert.deepEqual(chargeFeedback(game),{
    title:'Charge 53%',hint:'Hold through takeoff or release for less power'
  })
  game.charge=.999
  assert.equal(chargeFeedback(game).title,'Charge 99%')
  game.charge=1
  assert.deepEqual(chargeFeedback(game),{title:'Full power',hint:'Hold through takeoff or release now'})
  game.phase='air'
  assert.deepEqual(chargeFeedback(game),{title:'Charge 100%',hint:'Hold through takeoff or release on the bed'})
  game.phase='bed'
  game.armed=-.8
  assert.deepEqual(chargeFeedback(game),{title:'Flip locked',hint:''})
})

test('a consumed arrow prompts a fresh press until released, including on the next contact',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const game={hand:0,armed:0,phase:'air',charge:0,keys:new Set(['Space',arrow])}
    const prompt={title:'Release arrow',hint:'Release and press again for another flip'}
    assert.deepEqual(chargeFeedback(game),prompt)
    game.phase='bed'
    assert.deepEqual(chargeFeedback(game),prompt)
    game.keys.delete(arrow)
    assert.deepEqual(chargeFeedback(game),{title:'Flip charge',hint:''})
  }
})

test('rotation misses explain the nearest upright flip without hiding other reasons',()=>{
  const miss=angle=>missFeedback({reason:'Rotation unfinished',flip:angle/360})
  assert.equal(miss(321.99),'322° · 38° short of 360°')
  assert.equal(miss(405.1),'405° · 45° past 360°')
  assert.equal(miss(540),'540° · Half a turn from upright')
  assert.equal(miss(672),'672° · 48° short of 720°')
  for(const reason of ['Off center','Twist unfinished','Open earlier'])
    assert.equal(missFeedback({reason,flip:.87}),reason)
})

test('retry keeps every held Jump source, including remapped keys, and drops all other inputs',()=>{
  const physical=new Map([['KeyJ','Space'],['Space','KeyS']])
  const pointers=new Map([[6,'ArrowLeft'],[10,'Space'],[12,'Space']])
  assert.equal(clearControls(physical,pointers,true),true)
  assert.deepEqual([...physical],[['KeyJ','Space']])
  assert.deepEqual([...pointers],[[10,'Space'],[12,'Space']])
  physical.delete('KeyJ')
  pointers.delete(10)
  assert.equal(clearControls(physical,pointers,true),true)
  pointers.delete(12)
  assert.equal(clearControls(physical,pointers,true),false)
})

test('normal clears forget all holds and retries cannot invent a jump',()=>{
  const physical=new Map([['Space','Space']]),pointers=new Map([[3,'Space']])
  assert.equal(clearControls(physical,pointers),false)
  assert.equal(physical.size+pointers.size,0)
  pointers.set(9,'KeyF')
  assert.equal(clearControls(physical,pointers,true),false)
  assert.equal(physical.size+pointers.size,0)
})
