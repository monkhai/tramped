import test from 'node:test'
import assert from 'node:assert/strict'
import {ids,makeClip,sample} from './motion.js'
import {place,remove,move,bake,retime,retimeFrame,keyFrames,validClip,unpack} from './clips.js'

test('pin, move and remove a key without mutating the starting clip',()=>{
  const clip=makeClip('straight-tuck')
  const start=structuredClone(clip)
  const pose=sample(clip,2)
  pose.neck=-25
  const keyed=place(clip,2,pose)
  assert.deepEqual(sample(keyed,2),pose)
  const moved=move(keyed,2,3)
  assert.deepEqual(moved.keys[3],pose)
  assert.equal(moved.keys[2],undefined)
  assert.deepEqual(remove(moved,3),clip)
  assert.deepEqual(start,clip)
  assert.equal(move(keyed,2,clip.frames),keyed)
  assert.equal(move(keyed,0,1),keyed)
  assert.equal(remove(keyed,clip.frames),keyed)
})
test('key every frame leaves motion unchanged, then allows a completely isolated edit',()=>{
  for (const id of ids) {
    const clip=makeClip(id), dense=bake(clip)
    const edited=place(dense,3,{...dense.keys[3],neck:64})
    assert.ok(validClip(edited,id))
    for(let f=0;f<=dense.frames;f++){
      assert.deepEqual(sample(clip,f),sample(dense,f))
      if(f!==3)assert.deepEqual(sample(clip,f),sample(edited,f))
    }
  }
})
test('retiming never overwrites keys, even when they are close together',()=>{
  const clip=makeClip('pike-straight')
  const crowded=place(place(clip,1,sample(clip,1)),2,sample(clip,2))
  const n=keyFrames(crowded).length
  for(const length of [n-1,n,39,180]){
    const next=retime(crowded,length)
    assert.ok(validClip(next,next.id))
    assert.equal(next.frames,length)
    assert.deepEqual(Object.values(next.keys),Object.values(crowded.keys))
    assert.deepEqual(keyFrames(crowded).map(f=>retimeFrame(crowded,next,f)),keyFrames(next))
  }
  assert.equal(retime(crowded,n-2),crowded)
})
test('reject malformed imported clips as a whole',()=>{
  const clip=makeClip('tuck-pike'),id=clip.id
  const payload={version:1,fps:60,clips:{[id]:clip}}
  assert.deepEqual(unpack(clip),payload.clips)
  assert.deepEqual(unpack(payload),payload.clips)
  for(const bad of [null,{},[],false,{...clip,frames:1},{...clip,keys:{}},{...clip,keys:{...clip.keys,'01':clip.keys[0]}},
    {...clip,id:'straight-straight'},{...clip,frames:2.4},{...clip,extra:1},
    {...clip,keys:{...clip.keys,2:{...clip.keys[0],neck:NaN}}}]){
    assert.equal(unpack(bad),null)
    assert.equal(unpack({...payload,clips:{[id]:bad}}),null)
  }
})
