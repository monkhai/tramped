import test from 'node:test'
import assert from 'node:assert/strict'
import {Score} from './score.js'

function landing(from,to,direction,degrees,extra={}){
  return Object.freeze({jump:1,ok:true,from,to,direction,flip:degrees/360,
    shape:'straight',twist:0,...extra})
}
const award=event=>new Score({storage:null}).land(event)

test('front and back contacts score by rotation since takeoff, rounded to a quarter',()=>{
  for(const [event,label,points] of [
    [landing('feet','front','front',88),'Front drop',25],
    [landing('feet','back','back',93),'Back drop',25],
    [landing('feet','front','back',267),'¾ back to front',75],
    [landing('feet','back','front',273),'¾ front to back',75],
    [landing('front','feet','back',447),'Cody',125],
    [landing('back','feet','back',270),'Back pullover',75],
    [landing('back','feet','front',453),'Ball out',125],
    [landing('back','back','',0),'Back bounce',0],
    [landing('front','back','front',179),'½ front to back',50],
    [landing('feet','back','back',450,{ok:false}),'Missed landing',0]
  ])assert.deepEqual(award(event),{label,points})
})

test('named exits distinguish takeoff surface, direction, twists and additional flips',()=>{
  assert.deepEqual(award(landing('front','feet','back',450,{shape:'tuck'})),
    {label:'Cody (tuck)',points:150})
  assert.deepEqual(award(landing('front','feet','front',270)),
    {label:'¾ front to feet',points:75})
  assert.deepEqual(award(landing('front','feet','back',810)),
    {label:'2¼ back to feet',points:225})
  assert.deepEqual(award(landing('back','feet','back',270,{twist:1})),
    {label:'¾ back to feet + full twist',points:175})
  assert.deepEqual(award(landing('front','feet','back',450,{twist:1})),
    {label:'1¼ back to feet + full twist',points:275})
  assert.deepEqual(award(landing('back','front','',0,{twist:.5})),
    {label:'Back to front + half twist',points:50})
})

test('a drop and its exit link once, while a quarter turn back to feet breaks the chain',()=>{
  for(const [surface,entry,exit,degrees,label,points] of [
    ['front','front','back',450,'Cody',135],['back','back','front',270,'Back pullover',85]
  ]){
    const board=new Score({storage:null})
    const drop=landing('feet',surface,entry,90)
    assert.equal(board.land(drop).points,25)
    assert.equal(board.land(drop),null)
    const trick=landing(surface,'feet','back',degrees,{jump:2})
    assert.deepEqual(board.land(trick),{label,points})
    assert.equal(board.land(trick),null)
    assert.equal(board.chain,2)
    assert.equal(board.land({...drop,jump:3}).points,35)
    assert.deepEqual(board.land(landing(surface,'feet',exit,91,{jump:4})),
      {label:'Return to feet',points:0})
    assert.equal(board.chain,0)
    assert.equal(board.score,25+points+35)
  }
})
