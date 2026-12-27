import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Texture,Vector3} from 'three'
import {bodyMeter,poses} from '../flight.js'
import {displayRig} from '../visuals/rig.js'
import {shadeAthlete} from '../visuals/shading.js'
import {stillPose} from '../visuals/stills.js'
import {measure} from '../anatomy.js'
import {matHeight} from './course.js'
import {Pass} from './pass.js'
import {example,replay} from './replay.js'
import {stride} from './stride.js'

const near=(a,b,d=.00001)=>assert.ok(Math.abs(a-b)<=d,a+' expected '+b+' ± '+d)
const point=node=>new Vector3().setFromMatrixPosition(node.matrixWorld)
const palm=({s,wrist})=>new Vector3(0,0,-s).transformDirection(wrist.matrixWorld)

test('The packed normal update matches Three.js on every posed upper-body vertex',()=>{
  const r=displayRig()
  const mesh=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  for(const name of ['standing','tuck','pike','twist']){
    r.applyPose(stillPose(name))
    const copy=mesh.geometry.clone()
    copy.computeVertexNormals()
    const equal=Buffer.copyBytesFrom(copy.attributes.normal.array)
      .equals(Buffer.copyBytesFrom(mesh.geometry.attributes.normal.array))
    assert.ok(equal,name+' normal data changed')
    copy.dispose()
  }
})

test('An arm change reuses both trouser panels while a hip change rebuilds them',()=>{
  const r=displayRig(),pose={hip:130,knee:132,elbow:45}
  const panels=r.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  assert.equal(panels.length,2)
  const versions=()=>panels.map(m=>m.geometry.attributes.position.version)
  r.applyPose(pose)
  const start=versions()
  r.applyPose({...pose,elbow:70})
  assert.deepEqual(versions(),start)
  // Both of these angles are past the last fold-control threshold.
  // The hip rotation itself still changes the shape in pelvis space.
  r.applyPose({...pose,hip:133,elbow:70})
  assert.ok(versions().every((v,i)=>v>start[i]))
})

test('The tighter pike keeps leg lengths, the tuck lowers the chin, scoring poses stay untouched',()=>{
  const r=displayRig(),raw=structuredClone(poses)
  const tuck=r.applyPose(poses.tuck)
  assert.ok(tuck.neck>poses.tuck.neck)
  const pike=r.applyPose(poses.pike)
  assert.equal(pike.knee,0)
  assert.equal(pike.cradle,1)
  for(const side of r.sides){
    near(point(side.knee).distanceTo(point(side.thigh)),Math.hypot(.445,.021))
    near(point(side.ankle).distanceTo(point(side.knee)),Math.hypot(.43,.016))
    const ratio=point(side.hand).sub(point(side.knee)).dot(point(side.ankle).sub(point(side.knee)))/(.43**2)
    assert.ok(ratio>.32&&ratio<.87)
    assert.ok(palm(side).y>.90)
  }
  assert.deepEqual(poses,raw)
})

for(const athlete of ['male','female'])
test(athlete+' — the shaded rig preserves the running stride and exact planted sole through a two-step recovery',async()=>{
  const rig=displayRig(athlete),meter=bodyMeter()
  const file=rig.female?'female-shading.bin':'shading.bin'
  const shading=await readFile(new URL('../visuals/'+file,import.meta.url))
  shadeAthlete(rig,shading,new Texture(),new Texture())
  // Move the example dismount's half-out four ticks later.
  const g=new Pass({},meter)
  for(let i=0;i<2400&&!g.ended;i++){example(g);g.step()}
  const last=g.inputs.findLast(e=>e.key==='ArrowUp'&&e.down)
  const events=g.inputs.map(e=>e.at>=last.at?{...e,at:e.at+4}:e)
  const frames=replay({},meter,events)
  const run=frames.find(f=>f.run&&f.vx>7)
  const leg=stride(run)
  const fitted=rig.applyPose(run.pose,false,0,leg)
  assert.equal(fitted.hold,0)
  for(const side of rig.sides){
    const limb=side.s>0?leg.near:leg.far
    near(side.knee.rotation.z,-limb.knee*Math.PI/180)
  }
  const hit=frames.findIndex(f=>f.ended)
  assert.equal(frames.at(-1).result.count,2)
  rig.applyPose(poses.tuck)
  for(const offset of [1,8,22,34,48,64,78,96,112,145,210,291]){
    const f=frames[hit+offset]
    rig.root.rotation.set(0,f.yaw,f.angle,'ZYX')
    const p=rig.applyPose(f.pose,false,0,stride(f))
    assert.equal(p.grab,0)
    const body=measure(rig)
    near(f.stance.hipY+body.minY,matHeight-f.matDent,.0005)
    near(f.stance.hipX+body.center.x,f.x,.002)
  }
  assert.equal(rig.applyPose(poses.tuck).grab,1)
})
