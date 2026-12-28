import test from 'node:test'
import assert from 'node:assert/strict'
import {previewStats} from '../scripts/preview.mjs'
import {frameWindow,gpuTimer} from './preview-stats.js'

test('only preview deployments and local feature builds get diagnostics',()=>{
  const local=()=> 'feature', detached=()=> ''
  assert.equal(previewStats({},local),true)
  assert.equal(previewStats({},()=> 'main'),false)
  assert.equal(previewStats({},detached),false)
  assert.equal(previewStats({TRAMPED_PREVIEW:'1'},detached),true)
  assert.equal(previewStats({TRAMPED_PREVIEW:'0'},local),false)
  assert.equal(previewStats({VERCEL:'1'},local),false)
  assert.equal(previewStats({VERCEL_ENV:'preview'},detached),true)
  assert.equal(previewStats({VERCEL_ENV:'development'},detached),true)
  for(const env of [
    {VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'feature'},
    {VERCEL_TARGET_ENV:'production',VERCEL_ENV:'preview'},
    {VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'main'},
    {GITHUB_REF_NAME:'main'}
  ])assert.equal(previewStats({...env,TRAMPED_PREVIEW:'1'},local),false)
})

test('FPS counts draws, CPU counts frame work and GPU averages only valid timings',()=>{
  for(const hz of [30,60,120]){
    const record=frameWindow()
    assert.equal(record(2000,100,100),undefined)
    for(let i=1;i<hz/2;i++)assert.equal(record(2000+i*1000/hz,2,i===1?3:undefined),undefined)
    assert.deepEqual(record(2500,2,5),{fps:hz,cpu:2,gpu:4})
    assert.equal(record(2750,3,0),undefined)
    assert.deepEqual(record(3000,1,undefined),{fps:4,cpu:2,gpu:null})
  }
})

test('one asynchronous GPU timer skips pending, disjoint, lost and externally profiled frames',()=>{
  assert.equal(gpuTimer({getExtension:()=>null}),undefined)
  let active=null,ready=false,disjoint=false,lost=false,created=0,deleted=0,reads=0
  const gl={
    CURRENT_QUERY:1,QUERY_RESULT_AVAILABLE:2,QUERY_RESULT:3,
    getExtension:()=>({TIME_ELAPSED_EXT:4,GPU_DISJOINT_EXT:5}),
    isContextLost:()=>lost,
    getQuery:()=>active,
    createQuery:()=>++created,
    deleteQuery:()=>deleted++,
    beginQuery(target,q){assert.equal(target,4);assert.equal(active,null);active=q},
    endQuery(target){assert.equal(target,4);assert.ok(active);active=null},
    getParameter(p){assert.equal(p,5);return disjoint},
    getQueryParameter(q,p){
      assert.equal(q,created)
      if(p===2)return ready
      assert.equal(p,3)
      assert.ok(ready&&!disjoint)
      reads++
      return 3_250_000
    }
  }
  const timer=gpuTimer(gl)
  function draw(time){
    const value=timer.begin(time)
    timer.end()
    return value
  }
  assert.equal(draw(0),undefined)
  assert.equal(draw(50),undefined)
  ready=true
  assert.equal(draw(65),undefined)
  assert.equal(draw(100),3.25)
  assert.equal(created,1)
  disjoint=true
  assert.equal(draw(150),undefined)
  assert.equal(deleted,1)
  disjoint=false
  active='external'
  draw(200)
  assert.equal(active,'external')
  active=null
  lost=true
  draw(250)
  assert.equal(created,1)
  lost=false
  draw(300)
  timer.reset()
  assert.equal(created,2)
  assert.equal(deleted,2)
  assert.equal(reads,1)
})
