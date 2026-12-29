import test from 'node:test'
import assert from 'node:assert/strict'
import {renderBudget} from './render-budget.js'
import {lens} from '../visuals/lens.js'

test('reduced rendering keeps the aspect ratio and never exceeds a 720p pixel budget',()=>{
  const {scale}=lens()
  for(const [w,h] of [[390,700],[1440,764],[2160,1440],[900,1600]]){
    for(const dpr of [1,2]){
      const factor=scale(w,h,dpr,true)
      assert.ok(factor<=dpr)
      assert.ok(Math.abs(w*h*factor*factor-Math.min(w*h*dpr*dpr,1280*720))<.001)
      assert.ok(scale(w,h,dpr)>=factor)
    }
  }
})

test('the picture limit works at common refresh rates, with immediate redraws and optional storage',()=>{
  for(const hz of [30,60,90,120,144,165,240]){
    let draws=0,refresh=0
    const toggle={checked:false}
    const budget=renderBudget(toggle,()=>refresh++)
    assert.equal(budget.reduced,false)
    toggle.checked=true
    toggle.onchange()
    assert.equal(refresh,1)
    for(let i=0;i<hz*5;i++)if(budget.due(i*1000/hz))draws++
    assert.equal(draws,Math.min(hz,60)*5,hz+' Hz')
    assert.ok(budget.due(6000))
    assert.equal(budget.due(6001),false)
    assert.ok(budget.due(6002,true))
    toggle.checked=false
    toggle.onchange()
    assert.ok(budget.due(6003))
    assert.ok(budget.due(6004))
  }
})
