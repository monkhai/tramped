import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,valid} from '../pose/poses.js'
import original from '../design/transitions/starting-transitions.json' with {type:'json'}
import takeoffs from '../design/transitions/starting-takeoffs.json' with {type:'json'}
import {ids,isTakeoff,makeClip,sample} from './motion.js'
import {move,bake,place,retime,validClip,unpack} from './clips.js'
import {holdFrames,holdRange,setHold,setTakeoffAngle} from './takeoff.js'
import {session} from './session.js'
const setLift=(clip,degrees)=>setTakeoffAngle(clip,'shoulder',degrees)

test('all six midair clips match the original file and open to arms by the thighs',()=>{
  assert.deepEqual(unpack(original),original.clips)
  for(const [id,clip] of Object.entries(original.clips)){
    assert.deepEqual(makeClip(id),clip)
    assert.equal(setHold(clip,10),clip)
    assert.equal(setLift(clip,155),clip)
  }
})

test('takeoffs start extended, then lower the arms to the exact saved pose',()=>{
  const starts=ids.filter(isTakeoff)
  assert.deepEqual(starts.sort(),Object.keys(initial).map(k=>'takeoff-'+k).sort())
  assert.deepEqual(unpack(takeoffs),Object.fromEntries(starts.map(id=>[id,makeClip(id)])))
  const poses=structuredClone(initial)
  poses.straight.ankle=64.8
  poses.straight.elbowTwist=30
  const before=structuredClone(poses)
  for(const id of starts){
    const clip=makeClip(id,poses), end=poses[id.split('-')[1]]
    assert.ok(validClip(clip,id))
    assert.equal(holdFrames(clip),6)
    const start=sample(clip,0)
    assert.equal(start.ankle,64.8)
    assert.equal(start.shoulder,180)
    assert.equal(start.elbow,0)
    assert.equal(start.elbowTwist,0)
    assert.deepEqual(sample(clip,clip.frames),end)
    for(let t=0;t<=clip.frames;t++){
      const pose=sample(clip,t)
      assert.ok(valid(pose))
      if(t<=6)assert.deepEqual(pose,start)
      else assert.ok(pose.shoulder<sample(clip,t-1).shoulder)
    }
  }
  assert.deepEqual(before,poses)
})

test('changing the initial lift keeps intermediate edits and the destination intact',()=>{
  const id='takeoff-pike',c=makeClip(id)
  const adjusted=place(c,19,{...sample(c,19),wrist:14,elbow:25})
  const updated=setLift(adjusted,152.5)
  assert.ok(validClip(updated,id))
  assert.equal(holdFrames(updated),6)
  assert.equal(updated.keys[6].shoulder,152.5)
  assert.equal(c.keys[6].shoulder,180)
  for(const [t,p] of Object.entries(adjusted.keys)){
    assert.deepEqual({...updated.keys[t],shoulder:p.shoulder},p)
  }
  assert.deepEqual(updated.keys[c.frames],initial.pike)
  assert.ok(updated.keys[17].shoulder<c.keys[17].shoulder)
  assert.equal(setLift(c,NaN),c)
  assert.equal(setLift(c,226),c)
  assert.ok(validClip(setLift(setLift(c,44),170),id))
})

test('lengthening or removing the hold shifts the whole sweep without resampling',()=>{
  const c=makeClip('takeoff-tuck')
  for(const before of [c,bake(c),move(c,6,10),retime(c,47)]){
    const hold=holdFrames(before)
    const longer=setHold(before,hold+2)
    assert.deepEqual(setHold(longer,hold),before)
    if(before===c)assert.equal(Object.keys(longer.keys).length,Object.keys(c.keys).length)
    const [min,max]=holdRange(before)
    for(const frames of [min,3,11,max]){
      const after=setHold(before,frames)
      assert.equal(holdFrames(after),frames)
      assert.equal(after.frames,before.frames+frames-hold)
      assert.ok(validClip(after,c.id))
      if(before.frames+1===Object.keys(before.keys).length)
        assert.equal(after.frames+1,Object.keys(after.keys).length)
      for(let f=0;f<=before.frames-hold;f+=.5){
        assert.deepEqual(sample(after,frames+f),sample(before,hold+f))
      }
    }
    for(const n of [-1,2.4,max+1])assert.equal(setHold(before,n),before)
  }
})

test('a wide V and upper arm rotation can be tried without disturbing the fold',()=>{
  const c=makeClip('takeoff-tuck')
  const wide=setTakeoffAngle(c,'spread',18)
  const turned=setTakeoffAngle(wide,'shoulderTwist',-12)
  assert.equal(holdFrames(turned),6)
  assert.equal(turned.keys[0].spread,18)
  assert.equal(turned.keys[6].shoulderTwist,-12)
  assert.ok(turned.keys[17].spread>c.keys[17].spread)
  assert.deepEqual(turned.keys[30],initial.tuck)
  for(const [t,p] of Object.entries(c.keys)){
    assert.deepEqual({...turned.keys[t],spread:p.spread,shoulderTwist:p.shoulderTwist},p)
  }
  assert.equal(setTakeoffAngle(c,'hip',35),c)
})

test('takeoff edits undo, export and reload separately from the straight pose',()=>{
  const s=session(),id='takeoff-straight'
  s.choose(id)
  assert.equal(s.times[id],0)
  s.change(setHold(setLift(s.clips[id],154),9),9)
  s.finish()
  const loaded=session(initial,unpack(JSON.parse(JSON.stringify(s.exportAll()))))
  assert.deepEqual(loaded.clips[id],s.clips[id])
  assert.equal(loaded.clips[id].keys[9].shoulder,154)
  assert.equal(loaded.clips['takeoff-tuck'].keys[0].shoulder,180)
  assert.deepEqual(loaded.clips['pike-straight'].keys[22],initial.straight)
  s.undoEdit()
  assert.equal(s.dirty(id),false)
})
