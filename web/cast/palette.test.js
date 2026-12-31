import assert from 'node:assert/strict'
import test from 'node:test'
import {BufferGeometry,Float32BufferAttribute,Matrix4,Quaternion,Uint8BufferAttribute,Uint16BufferAttribute,Vector3} from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {castRig} from '../visuals/rig.js'
import {fitArms,fittedPose} from '../visuals/positions.js'
import {createPalette,skinPalette} from './palette.js'

const rest={spread:36,hipSide:7}
const near=(a,b)=>assert.ok(a.distanceTo(b)<3e-7,a.toArray()+' expected '+b.toArray())
function geometry(indices,weights){
  return new BufferGeometry()
    .setAttribute('position',new Float32BufferAttribute(indices.flatMap(()=>[.125,.375,-.25]),3))
    .setAttribute('castIndex',new Uint8BufferAttribute(indices.flat(),4))
    .setAttribute('castWeight',new Uint16BufferAttribute(weights.flat(),4,true))
}
const all=Array.from({length:17},(_,i)=>[i,0,0,0])
const surface=geometry(all,all.map(()=>[65535,0,0,0]))
const sample=(palette,i)=>palette.point(surface,i,new Vector3())

test('only backward bending is shared up the ribs, with the same total pitch',()=>{
  const channels=p=>[p.lumbar,p.middle,p.chest,p.upperChest??0]
  const original=Object.freeze({lumbar:-12,middle:-5,chest:-9})
  assert.deepEqual(channels(fittedPose(original)),[0,-6,-8,-12])
  for(const source of [{lumbar:42,middle:15,chest:8},{lumbar:1,middle:1,chest:-2},
    {lumbar:0,middle:-6,chest:-8,upperChest:-12}]){
    assert.deepEqual(channels(fittedPose(source)),channels(source))
  }
  for(const chest of [-10,-5.01,-5,-4.99,10]){
    const pose=fittedPose({lumbar:9,middle:-4,chest})
    const total=channels(pose).reduce((sum,a)=>sum+a,0)
    assert.ok(Math.abs(total-(5+chest))<1e-9)
    assert.equal(pose.lumbar,9)
    assert.ok(Math.abs((pose.upperChest??0)-Math.min(0,total)*6/13)<1e-9)
  }
})

for(const athlete of ['male','female']){
  test(athlete+' rib surface follows the new pivot up to the shoulders and resets when scrubbed',()=>{
    const rig=castRig(athlete),palette=createPalette(rig)
    const {chest,upperChest,neck,shoulder}=rig.joints
    const heights=[.375,.45,.53]
    const g=geometry(heights.map(()=>[3,0,0,0]),heights.map(()=>[65535,0,0,0]))
    heights.forEach((height,i)=>g.attributes.position.setY(i,height))
    const position=joint=>new Vector3().setFromMatrixPosition(joint.matrixWorld)
    rig.applyPose(rest,true)
    const origin=position(upperChest),collar=[neck,shoulder].map(position)
    const axis=new Vector3(0,0,1)
    const rotate=(point,angle)=>point.sub(origin).applyAxisAngle(axis,angle*Math.PI/180).add(origin)
    for(const angle of [12,4,0]){
      const pose=rig.applyPose({...rest,upperChest:-angle},true)
      palette.update(null,null,pose)
      near(position(upperChest),origin)
      near(position(chest),new Vector3(0,.37,0))
      for(const [i,joint] of [neck,shoulder].entries())near(position(joint),rotate(collar[i].clone(),angle))
      // A point at the middle of the blend sees a half-angle rotation.
      for(const [i,height] of heights.entries()){
        const expected=rotate(new Vector3(.125,height,-.25),angle*i/2)
        near(palette.point(g,i,new Vector3()),expected)
      }
    }
  })
}

function skeleton(){
  const rig=createAthlete({contactsOnly:true,arms:fitArms})
  const {lumbar,middle,chest,neck}=rig.joints
  const joints=[lumbar.parent,lumbar,middle,chest,neck,
    ...rig.sides.flatMap(s=>[s.shoulder,s.elbow,s.wrist,s.thigh,s.knee,s.ankle])]
  rig.root.position.set(1,4,-3)
  rig.root.rotation.set(.6,1.1,.3)
  function matrices(){
    const inverse=rig.root.matrixWorld.clone().invert()
    return joints.map(j=>inverse.clone().multiply(j.matrixWorld))
  }
  rig.applyPose(rest,true)
  const bind=matrices().map(m=>m.invert())
  return {rig,matrices,bind}
}

test('all 17 bones match the game rig in root space, even if bound during a fitted tuck',()=>{
  const {rig,matrices,bind}=skeleton()
  const pose=fittedPose({hip:125,knee:146,lean:14,leanTwist:23,leanSide:-7,hipTwist:11,
    lumbar:21,middle:14,chest:13,neck:12,shoulder:15,elbow:39,wrist:21,ankle:44})
  rig.joints.neck.position.y=.22-.025*pose.grab
  rig.applyPose(pose,true)
  const before=matrices()
  const palette=createPalette(rig),data=palette.uniform.value
  assert.equal(data.byteLength,48*8*4)
  assert.match(skinPalette,/uniform vec4 castBones\[96\]/)
  function check(){
    palette.update()
    assert.equal(palette.uniform.value,data)
    matrices().forEach((m,i)=>{
      const transform=m.multiply(bind[i])
      near(sample(palette,i),new Vector3(.125,.375,-.25).applyMatrix4(transform))
      const n=new Vector3(2,1,-3).normalize()
      near(n.clone().applyQuaternion(new Quaternion().fromArray(data,8*i)),n.transformDirection(transform))
    })
  }
  check()
  assert.deepEqual(matrices(),before)
  rig.joints.neck.position.y=.22
  rig.applyPose(fittedPose({shoulder:183,spread:4,shoulderTwist:-12,elbow:9}),true)
  check()
  rig.applyPose(rest,true)
  check()
  data.forEach((v,i)=>assert.ok(Math.abs(v-(i%8===3?1:0))<1e-7))
})

test('a four-weight shoulder blend takes the signed arc past 180 degrees on both sides',()=>{
  const {rig}=skeleton(),palette=createPalette(rig)
  const g=geometry([[3,5,6,7],[3,11,12,13]],[[32767,18000,10000,4768],[32767,18000,10000,4768]])
  for(const angle of [179,181,0,195]){
    rig.applyPose({...rest,shoulder:angle},true)
    palette.update()
    const half=angle*Math.PI/360
    const turn=2*Math.atan2(32768*Math.sin(half),32767+32768*Math.cos(half))
    for(let i=0;i<2;i++){
      const out=new Vector3()
      const a=palette.point(g,i,out).clone()
      g.attributes.position.setX(i,1.125)
      assert.equal(palette.point(g,i,out),out)
      near(out.sub(a),new Vector3(Math.cos(turn),Math.sin(turn),0))
      g.attributes.position.setX(i,.125)
    }
  }
})

test('foot roll corrects each segment once, translates the sock and clears on the next pose',()=>{
  const {rig,matrices}=skeleton()
  rig.applyPose({lean:25,leanSide:11,leanTwist:42,hip:32,knee:64,ankle:20},true)
  const palette=createPalette(rig),original=palette.uniform.value.slice()
  const initial=all.map((_,i)=>sample(palette,i)),frames=matrices()
  const right=[new Matrix4().makeRotationX(.08),new Matrix4().makeRotationZ(-.11).setPosition(.01,-.02,0)]
  const left=[new Matrix4().makeRotationZ(-.06),new Matrix4().makeRotationX(.09).setPosition(-.04,0,.01)]
  for(const rolls of [[right,left],[null,left],[right,null]]){
    palette.update(...rolls)
    for(let i=0;i<17;i++){
      const start=i<11?8:14,pair=rolls[i<11?0:1]
      const expected=initial[i].clone()
      if(pair&&i>=start){
        const m=frames[0].clone().multiply(pair[i===start?0:1]).multiply(frames[0].clone().invert())
        if(i===start+2){
          const ankle=new Vector3().setFromMatrixPosition(frames[i])
          expected.add(ankle.clone().applyMatrix4(m).sub(ankle))
        }else expected.applyMatrix4(m)
      }
      near(sample(palette,i),expected)
    }
  }
  palette.update()
  assert.deepEqual(palette.uniform.value,original)
  assert.deepEqual(matrices(),frames)
})
