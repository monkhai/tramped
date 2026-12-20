import test from 'node:test'
import assert from 'node:assert/strict'
import {Pass} from './pass.js'
function attempt(x,spotter=false,control=()=>({})){
  const g=new Pass(spotter)
  g.run()
  for(let i=0;i<1500&&g.phase!=='result';i++){
    if(g.phase==='run'&&g.x>=x)g.release()
    g.tick(control(g))
  }
  return g
}
test('early and late hurdles miss the mounting area',()=>{
  assert.equal(attempt(-5.5).message,'Hold Space longer')
  assert.equal(attempt(-2).message,'Release Space earlier')
})
test('the release zone supports a full pass',()=>{
  for(let x=-4.65;x<-2.95;x+=.04)assert.equal(attempt(x).ok,true,String(x))
})
test('link a front flip to a twisting back tuck',()=>{
  const g=attempt(-3.7,false,g=>{
    if(g.phase==='flight'&&g.leg==='Dismount'&&g.t===0)g.tapTwist()
    return g.leg==='Mount'?{ArrowRight:g.t<.4}:{KeyS:true,ArrowLeft:g.t<.3}
  })
  assert.equal(g.ok,true)
  assert.deepEqual(g.completed.map(c=>[c.turns,c.halves]),[[1,0],[1,1]])
})
test('spotter entry stays straight and returns to the flat bed',()=>{
  const g=attempt(-4,true,g=>({ArrowLeft:g.t<.4,KeyD:true}))
  assert.equal(g.ok,true)
  assert.deepEqual(g.completed.map(c=>c.turns),[0,1,1])
})
test('excess rotation can miss a landing',()=>{
  assert.equal(attempt(-4,false,()=>({ArrowRight:true})).ok,false)
})
