import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from './session.js'
import {place,bake,unpack} from './clips.js'
import {makeClip} from './motion.js'
import {initial} from '../pose/poses.js'

test('a series of joint changes is a single undo step independent of opposite motion',()=>{
  const s=session(),id=s.current,other='tuck-straight',a=s.clips[id]
  s.times[id]=4
  for(const hip of [30,32,34])s.change(place(s.clips[id],4,{...initial.straight,hip}))
  s.choose(other)
  assert.equal(s.undo[id].length,1)
  assert.equal(s.dirty(other),false)
  s.change(bake(s.clips[other]));s.finish()
  s.choose(id);s.times[id]=9;s.undoEdit()
  assert.equal(s.clips[id],a)
  assert.equal(s.times[id],4)
  assert.equal(s.dirty(id),false)
  assert.ok(s.dirty(other))
  s.redoEdit()
  assert.equal(s.clips[id].keys[4].hip,34)
  assert.equal(s.times[id],9)
  assert.equal(a.keys[4],undefined)
})
test('resolving an earlier save never clears subsequent edits',()=>{
  const s=session(),id=s.current
  s.change(bake(s.clips[id]));s.finish()
  const snapshot=s.clips[id]
  s.change(place(snapshot,0,{...initial.straight,elbow:46}));s.finish()
  s.markSaved(snapshot)
  assert.ok(s.dirty(id))
  assert.deepEqual(snapshot.keys[0],initial.straight)
  s.undoEdit()
  assert.equal(s.dirty(id),false)
})
test('restoring a saved clip keeps it independent from a new starting pose and import can be undone',()=>{
  const id='pike-tuck',saved=bake(makeClip(id))
  const s=session({...initial,pike:{...initial.pike,neck:15}},{[id]:saved})
  assert.equal(s.clips[id].keys[0].neck,initial.pike.neck)
  assert.equal(s.defaults[id].keys[0].neck,15)
  const source=session()
  const set=unpack(JSON.parse(JSON.stringify(source.exportAll())))
  s.importClips(set)
  assert.equal(s.dirty(id),true)
  s.choose(id);s.undoEdit()
  assert.deepEqual(s.clips[id],saved)
  assert.equal(s.dirty(id),false)
})
