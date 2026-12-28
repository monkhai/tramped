import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PerspectiveCamera,Texture,Vector3} from 'three'
import {bodyMeter,poses} from '../flight.js'
import {displayRig} from '../visuals/rig.js'
import {shadeAthlete} from '../visuals/shading.js'
import {stillPose} from '../visuals/stills.js'
import {measure} from '../anatomy.js'
import {matHeight,bedWidth,flatHeight} from './course.js'
import {padThickness} from './dimensions.js'
import {Pass} from './pass.js'
import {example,replay} from './replay.js'
import {stride} from './stride.js'
import {sideMode,view} from './camera.js'

const near=(a,b,d=.00001)=>assert.ok(Math.abs(a-b)<=d,a+' expected '+b+' ± '+d)
const point=node=>new Vector3().setFromMatrixPosition(node.matrixWorld)
const palm=({s,wrist})=>new Vector3(0,0,-s).transformDirection(wrist.matrixWorld)

test('Worlds keeps the full reach in frame through both higher flights and the close-up',()=>{
  const camera=new PerspectiveCamera(),point=new Vector3(),meter=bodyMeter()
  const frames=replay({flatBed:'worlds'},meter,[
    {at:0,key:'Space',down:true},{at:556,key:'Space',down:false},{at:800,key:'Space',down:true}
  ])
  assert.equal(frames.at(-1).result.zone,'A')
  const sizes=[[1180/720,0],[844/390,74/390],[393/472,0]]
  for(const [aspect,inset] of sizes)for(const mode of [0,1,2]){
    camera.aspect=aspect
    for(const detail of [false,true]){
      let last
      for(const f of frames){
        if(!f.flight||detail&&f.leg!=='Dismount')continue
        view(camera,f,mode,f.x,f.airY,detail,inset)
        assert.ok(camera.position.y<9.78,'camera above the rafters')
        camera.updateMatrixWorld()
        // Allow 1.23 m above the centre for outstretched fingertips.
        const top=point.set(f.x,f.airY+1.23,0).project(camera)
        assert.ok(top.y<.98-2*inset&&Math.abs(top.x)<.9,'clipped reach in view '+mode)
        const screen=point.set(f.x,f.airY,0).project(camera).y
        if(last?.leg===f.leg&&Math.abs(f.airY-last.y)>.003)
          assert.ok((screen-last.screen)*(f.airY-last.y)>0,'camera overtook the jump')
        last={leg:f.leg,y:f.airY,screen}
      }
    }
  }
})

test('Watch dip keeps a clear sightline over the near pad to the loaded foot',()=>{
  const camera=new PerspectiveCamera()
  const frames=replay({flatBed:'worlds'},bodyMeter())
  const bottom=frames.filter(f=>f.phase==='bed'&&f.leg==='Dismount')
    .reduce((p,f)=>p.depth>f.depth?p:f)
  const sock=new Vector3(bottom.plant,flatHeight-bottom.depth,.125)
  for(const [aspect,inset] of [[1180/720,0],[844/390,74/390],[393/472,0]])for(const mode of [0,sideMode]){
    camera.aspect=aspect
    view(camera,bottom,mode,bottom.x,bottom.airY,true,inset)
    if(mode===sideMode)near(camera.getWorldDirection(new Vector3()).x,0)
    camera.updateMatrixWorld()
    const eye=camera.position
    const rail=sock.clone().lerp(eye,(bedWidth/2-sock.z)/(eye.z-sock.z))
    assert.ok(rail.y>flatHeight+.021+padThickness)
    const foot=sock.clone().project(camera)
    assert.ok(foot.y>-.65&&Math.abs(foot.x)<.52,'foot obscured by replay controls')
  }
})

test('The packed normal update matches Three.js on every posed upper-body vertex',()=>{
  const r=displayRig()
  const mesh=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  for(const name of ['standing','tuck','pike','twist']){
    r.applyPose(stillPose(name))
    const copy=mesh.geometry.clone()
    copy.computeVertexNormals()
    const equal=Buffer.from(copy.attributes.normal.array.buffer)
      .equals(Buffer.from(mesh.geometry.attributes.normal.array.buffer))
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
