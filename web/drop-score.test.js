import test from 'node:test'
import assert from 'node:assert/strict'
import {Score} from './score.js'

function landing(from,to,direction,degrees,extra={}){
  return Object.freeze({jump:1,ok:true,from,to,direction,flip:degrees/360,
    shape:'straight',twist:0,...extra})
}
const award=event=>new Score({storage:null}).land(event)

test('front and back contacts score by rotation since takeoff, rounded to a quarter',()=>{
  for(const [event,label,difficulty] of [
    [landing('feet','front','front',88),'Front drop',1],
    [landing('feet','back','back',93),'Back drop',1],
    [landing('feet','front','back',267),'¾ back to front',3],
    [landing('feet','back','front',273),'¾ front to back',3],
    [landing('front','feet','back',447),'Cody',7],
    [landing('back','feet','back',270),'Back pullover',3],
    [landing('back','feet','front',453),'Ball out',7],
    [landing('back','back','',0),'Back bounce',0],
    [landing('front','back','front',179),'½ front to back',2],
    [landing('feet','back','back',450,{ok:false}),'Missed landing',0]
  ])assert.deepEqual(award(event),{label,difficulty})
})

test('named exits distinguish takeoff surface, direction, twists and additional flips',()=>{
  assert.deepEqual(award(landing('front','feet','back',450,{shape:'tuck'})),
    {label:'Cody (tuck)',difficulty:6})
  assert.deepEqual(award(landing('front','feet','front',270)),
    {label:'¾ front to feet',difficulty:3})
  assert.deepEqual(award(landing('front','feet','back',810)),
    {label:'2¼ back to feet',difficulty:14})
  assert.deepEqual(award(landing('back','feet','back',270,{twist:1})),
    {label:'¾ back to feet + full twist',difficulty:5})
  assert.deepEqual(award(landing('front','feet','back',450,{twist:1})),
    {label:'1¼ back to feet + full twist',difficulty:8})
  assert.deepEqual(award(landing('back','front','',0,{twist:.5})),
    {label:'Back to front + half twist',difficulty:1})
})

test('a drop and each rotating exit add their own difficulty once',()=>{
  for(const [surface,entry,exit,degrees,label,difficulty] of [
    ['front','front','back',450,'Cody',7],['back','back','front',270,'Back pullover',3]
  ]){
    const board=new Score({storage:null})
    const drop=landing('feet',surface,entry,90)
    assert.equal(board.land(drop).difficulty,1)
    assert.equal(board.land(drop),null)
    const trick=landing(surface,'feet','back',degrees,{jump:2})
    assert.deepEqual(board.land(trick),{label,difficulty})
    assert.equal(board.land(trick),null)
    assert.equal(board.chain,2)
    assert.equal(board.land({...drop,jump:3}).difficulty,1)
    assert.deepEqual(board.land(landing(surface,'feet',exit,91,{jump:4})),
      {label:'Return to feet',difficulty:1})
    assert.equal(board.chain,4)
    assert.equal(board.score,difficulty+3)
  }
})
