import {test} from 'node:test'
import assert from 'node:assert/strict'
import {noSomersaults,sampleSomersaults,saltoName} from './skills.js'

const tau=2*Math.PI

test('twist is sampled at the somersault boundary in either rotation direction',()=>{
  for(const sign of [-1,1]){
    const first=sampleSomersaults(noSomersaults,sign*.99*tau,sign*1.01*tau,.9,1.1)
    const second=sampleSomersaults(first,sign*1.99*tau,sign*2.01*tau,1.4,1.6)
    assert.ok(Math.abs(first[0]-1)<1e-9)
    assert.ok(Math.abs(second[1]-1.5)<1e-9)
    assert.equal(first.length,1)
    assert.equal(noSomersaults.length,0)
    assert.equal(sampleSomersaults(second,sign*2.01*tau,sign*1.99*tau,1.6,1.6),second)
  }
})

test('named skills use direction, somersault count and actual twist placement',()=>{
  const cases=[
    ['back',2,3,[1],'Miller'],
    ['back',2,3,[2.5],'Miller'],
    ['back',2,4,[2],'Miller plus'],
    ['back',2,2,[.96],'Full full'],
    ['back',2,2,[0],'Double full out'],
    ['back',2,2,[2],'Double full in'],
    ['front',2,.5,[0],'Half out'],
    ['front',2,.5,[.5],'Half in'],
    ['front',2,.5,[.25],''],
    ['front',2,.25,[0],''],
    ['back',2,.5,[0],'Double back half out'],
    ['back',2,1,[.5],'Half in half out'],
    ['front',2,1.5,[1],'Full in half out'],
    ['front',3,.5,[0,.11],'Triff half out'],
    ['front',3,.5,[0,.5],'Triff half middle'],
    ['back',3,1,[1,1],'Full in triple'],
    ['back',3,1,[0,1],'Triff full middle'],
    ['back',3,1,[0,0],'Triff full out'],
    ['back',3,0,[],'Triple back'],
    ['front',4,0,[],'Quad front'],
    ['front',1,.5,[],'Barani'],
    ['front',1,.25,[],''],
    ['back',1,.5,[],''],
    ['front',1,1.5,[],'Rudy'],
    ['front',1,2.5,[],'Randy'],
    ['front',1,3.5,[],'Adolph'],
    ['back',1,3,[],'Triple full'],
    ['back',2,2,[],'']
  ]
  for(const [direction,flip,twist,samples,name] of cases){
    assert.equal(saltoName({direction,flip,twist},samples),name,JSON.stringify({direction,flip,twist,samples}))
  }
  const fullFull={direction:'back',flip:2,twist:2}
  assert.equal(saltoName({...fullFull,ok:false},[1]),'')
  assert.equal(saltoName({...fullFull,from:'back'},[1]),'')
  assert.equal(saltoName({...fullFull,to:'seat'},[1]),'')
})

test('odd half twists change which phases can use forward twist names',()=>{
  const cases=[
    ['back',2,2,[1.5],'Full half Barani out'],
    ['front',2,2,[1.5],'Double front Rudy in half out'],
    ['back',2,2,[.5],'Half in Rudy out'],
    ['back',2,1.5,[0],'Double back full half out'],
    ['front',2,1.5,[0],'Rudy out'],
    ['front',2,2.5,[1],'Full in Rudy out'],
    ['back',3,2.5,[0,0],'Triple back double full half out'],
    ['front',3,2.5,[0,0],'Triff Randy out'],
    ['back',3,4,[.5,.5],'Triff half in Adolph out'],
    ['back',3,4,[.5,1],'Triff half in half middle triple full out'],
    ['back',3,3.5,[0,0],'Triple back triple full half out']
  ]
  for(const [direction,flip,twist,samples,name] of cases){
    assert.equal(saltoName({direction,flip,twist},samples),name,JSON.stringify({direction,flip,twist,samples}))
  }
})
