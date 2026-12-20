import test from 'node:test'
import assert from 'node:assert/strict'
import {Line3,Vector3} from 'three'
import {initial,limits,valid} from '../pose/poses.js'
import {createAthlete} from '../pose/athlete.js'
import {fps,ids,isTakeoff,makeClip,sample} from './motion.js'

test('all six transitions start and end on exact copies of the saved poses',()=>{
  assert.equal(fps,60)
  const names=Object.keys(initial)
  const pairs=names.flatMap(a=>names.filter(b=>b!==a).map(b=>a+'-'+b))
  const midair=ids.filter(id=>!isTakeoff(id))
  assert.deepEqual(midair.sort(),pairs.sort())
  for(const id of midair){
    const [from,to]=id.split('-')
    const clip=makeClip(id)
    assert.equal(clip.id,id)
    assert.deepEqual(sample(clip,-1),initial[from])
    assert.deepEqual(sample(clip,clip.frames+1),initial[to])
    assert.notEqual(clip.keys[0],initial[from])
    assert.notEqual(clip.keys[clip.frames],initial[to])
    for(const [frame,pose] of Object.entries(clip.keys)){
      assert.ok(valid(pose))
      const sampled=sample(clip,+frame)
      assert.deepEqual(sampled,pose)
      assert.notEqual(sampled,pose)
    }
  }
  assert.throws(()=>makeClip('straight-straight'),RangeError)
})

test('custom starting poses stay intact even with shoulder rotation at its limit',()=>{
  const poses=structuredClone(initial)
  for(const p of Object.values(poses)){
    p.ankle=71.25
    p.spread=170
    p.shoulderTwist=140
  }
  const before=structuredClone(poses)
  const clip=makeClip('tuck-pike',poses)
  assert.deepEqual(clip.keys[0],poses.tuck)
  assert.deepEqual(clip.keys[clip.frames],poses.pike)
  for(const pose of Object.values(clip.keys)){
    assert.ok(valid(pose))
    assert.equal(pose.ankle,71.25)
  }
  assert.deepEqual(poses,before)
})

test('interpolation stays in each local angle range and preserves locked legs',()=>{
  for(const id of ids){
    const clip=makeClip(id)
    const times=Object.keys(clip.keys).map(Number)
    for(let i=1;i<times.length;i++){
      const a=clip.keys[times[i-1]],b=clip.keys[times[i]]
      for(let f=times[i-1];f<times[i];f+=.25){
        const p=sample(clip,f)
        assert.ok(valid(p))
        assert.equal(p.ankle,73)
        if(!id.includes('tuck'))assert.equal(p.knee,0)
        for(const k of Object.keys(limits)){
          assert.ok(p[k]>=Math.min(a[k],b[k])&&p[k]<=Math.max(a[k],b[k]),id+' '+f+' '+k)
        }
      }
    }
  }
})

test('unevenly spaced edits preserve velocity, stop at reversals and hold still',()=>{
  const angles={0:0,1:25,15:60,16:60,23:-20,25:25}
  const keys=Object.fromEntries(Object.entries(angles).map(([f,neck])=>[f,{...initial.straight,neck}]))
  const clip={frames:25,keys}
  const angle=f=>sample(clip,f).neck
  const dt=.000001
  for(const f of Object.keys(keys).map(Number)){
    const left=(angle(f)-angle(f-dt))/dt
    const right=(angle(f+dt)-angle(f))/dt
    assert.ok(Math.abs(left-right)<.001)
    if(f===1)assert.ok(right>0)
    else assert.ok(Math.abs(right)<.001)
  }
  assert.equal(angle(15.5),60)
})

test('the hands clear the shin axes through the middle of each movement',()=>{
  const rig=createAthlete()
  const {position,bindPoint}=rig.root.children.find(o=>o.isMesh&&o.geometry.attributes.bindPoint).geometry.attributes
  const hand=[]
  for(let i=0;i<position.count;i++){
    if(bindPoint.getW(i)>.9&&bindPoint.getZ(i)>0&&bindPoint.getY(i)<-.03)hand.push(i)
  }
  assert.ok(hand.length)
  const p=new Vector3(),closest=new Vector3(),shin=new Line3()
  for(const id of ids){
    const clip=makeClip(id)
    // Sample a mirrored hand on the actual deformed mesh. This is a clearance
    // check during the swing. The end poses intentionally bring the hands in.
    for(let f=Math.ceil(clip.frames/4);f<=clip.frames*.75;f++){
      rig.applyPose(sample(clip,f))
      shin.start.setFromMatrixPosition(rig.joints.knee.matrixWorld)
      shin.end.setFromMatrixPosition(rig.joints.ankle.matrixWorld)
      let gap=Infinity
      for(const i of hand){
        p.fromBufferAttribute(position,i)
        shin.closestPointToPoint(p,true,closest)
        gap=Math.min(gap,p.distanceTo(closest))
      }
      assert.ok(gap>.07,id+' frame '+f+' clearance '+gap+' m')
    }
  }
})
