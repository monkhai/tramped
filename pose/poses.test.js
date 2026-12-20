import {test} from 'node:test'
import assert from 'node:assert/strict'
import {initial,readDraft,names,valid} from './poses.js'
import startingSet from '../design/poses/starting-poses.json' with {type:'json'}

test('the three starting poses are a complete, importable Pose Studio backup',()=>{
  assert.equal(startingSet.version,1)
  assert.equal(startingSet.units,'degrees')
  assert.deepEqual(Object.keys(initial).sort(),Object.keys(names).sort())
  for(const pose of Object.values(initial))assert.ok(valid(pose))
  assert.ok(initial.tuck.knee>90)
  assert.equal(initial.pike.knee,0)
  assert.ok(initial.pike.hip>90)
  assert.equal(initial.straight.hip,0)
  assert.equal(initial.straight.knee,0)
})

test('a draft changes only the requested angles and leaves starting poses alone',()=>{
  const original=structuredClone(initial)
  const result=readDraft('?draft=tuck&lean=-21.6&middle=14.1&hip=121.2&shoulder=55')
  assert.deepEqual(result,{id:'tuck',pose:{...original.tuck,lean:-21.6,middle:14.1,hip:121.2,shoulder:55}})
  assert.deepEqual(initial,original)
})

test('malformed and out-of-range drafts are ignored as a unit',()=>{
  for(const query of ['','draft=tuck','draft=no&lean=1','draft=tuck&hip=180','draft=tuck&hip=',
    'draft=pike&hip=100&hip=109','draft=straight&knee=NaN','draft=tuck&knee=11&arm=1',
    'draft=tuck&__proto__=1','draft=tuck&draft=pike&hip=90']){
    assert.equal(readDraft(query),null)
  }
})
