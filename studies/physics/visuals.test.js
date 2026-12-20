import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Group,Vector3} from 'three'
import {bodyMeter,poses} from './flight.js'
import {seatPose,SpringFlight} from './spring-flight.js'
import {seatDrop} from './spring-demo.js'
import {measure} from './anatomy.js'
import {displayRig} from './visuals/rig.js'
import {seatSupport,seatView} from './visuals/seat.js'
import {stillPose,setStill,angles,names,degrees} from './visuals/stills.js'
import {shadeAthlete,weights} from './visuals/shading.js'
import {createTrampoline} from '../trampoline/model.js'
import files from './visuals/registration.json' with {type:'json'}
import schema from './visuals/shading.json' with {type:'json'}

const near=(a,b,d=.00001)=>assert.ok(Math.abs(a-b)<=d,a+' expected '+b+' ± '+d)
const point=node=>new Vector3().setFromMatrixPosition(node.matrixWorld)
const palm=({s,wrist})=>new Vector3(0,0,-s).transformDirection(wrist.matrixWorld)

test('Seated wrists extend behind the hips with down-facing palms and fingers along the legs',()=>{
  const r=displayRig()
  r.applyPose(seatPose)
  for(const side of r.sides){
    near(palm(side).y,-1)
    const wrist=point(side.wrist),hand=point(side.hand)
    assert.ok(wrist.x<0&&wrist.x>-.10)
    assert.ok(wrist.z*side.s>.174)
    near(hand.y,wrist.y);near(hand.x-wrist.x,.179)
  }
  r.applyPose(poses.takeoff)
  for(const side of r.sides)near(palm(side).x,1,.002)
})

test('The two twist shapes finish at the right shoulder without crossed forearms',()=>{
  const r=displayRig(),g=new Group()
  g.add(r.root)
  for(const name of ['twist','puck']){
    setStill(g,r,name)
    const [a,b]=r.sides
    const right=point(a.wrist),left=point(b.wrist)
    assert.ok(right.z>left.z&&left.z>.045)
    near(right.y,left.y,.015)
    assert.ok(right.distanceTo(left)<.13)
    assert.ok(point(a.elbow).z-point(b.elbow).z>.15)
    assert.ok(Math.abs(point(a.elbow).z-point(a.shoulder).z)<.035)
    assert.ok(point(a.shoulder).distanceTo(right)<.215)
  }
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

test('Every angle is unique and every painted view has valid registration and matching mesh data',async()=>{
  assert.equal(new Set(Array.from({length:360},(_,i)=>degrees(i))).size,360)
  assert.equal(degrees(-1),359)
  assert.equal(degrees(360),0)
  const r=displayRig()
  const data=await readFile(new URL('visuals/shading.bin',import.meta.url))
  shadeAthlete(r,data)
  for(const name in names){
    const p=r.applyPose(stillPose(name),false,Number(name==='puck'))
    const mix=weights(p)
    near(mix.reduce((a,b)=>a+b),1)
    assert.ok(mix[schema.order.indexOf(name)]>.89,name)
    const {size:[w,h],rects}=files[name]
    assert.equal(rects.length,angles.length)
    for(const [x,y,a,b] of rects)assert.ok(x>=0&&y>=0&&a>0&&b>0&&a+x<=w&&b+y<=h)
  }
})

test('Pike to seat drop plants both hands on the moving bed and returns upright to feet',()=>{
  const meter=bodyMeter()
  const g=new SpringFlight(seatDrop.settings,meter)
  const control=new SpringFlight(seatDrop.settings,meter)
  const r=displayRig(),world=new Group(),bed=createTrampoline()
  world.add(r.root)
  const mesh=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position:p,bindPoint:b}=mesh.geometry.attributes
  const v=new Vector3()
  let tested=0,opened=false,feet=false
  seatDrop.warmUp(g);seatDrop.warmUp(control)
  while(g.total<seatDrop.seconds){
    seatDrop.input(g);seatDrop.input(control)
    bed.setSurface(g.surface)
    const pose=seatView(g,bed.heightAt)
    if(g.phase==='bed'&&g.support==='seat'&&g.clearance<=0&&Math.round(g.t*200)%6===0){
      world.position.set(0,0,0);world.rotation.set(0,0,0);r.root.position.set(0,0,0)
      world.updateMatrixWorld(true)
      const f=r.applyPose(pose)
      assert.equal(f.sit,1)
      r.root.position.copy(measure(r).center).negate()
      world.rotation.set(0,-g.yaw,g.angle,'ZYX')
      world.updateMatrixWorld(true)
      const {plant,height}=seatSupport(g,r.joints,bed.heightAt,f.sit,g.airY)
      world.position.set(g.x,height,0)
      world.updateMatrixWorld(true)
      r.plantHands(bed.heightAt,plant)
      const pads=[0,0]
      for(let i=0;i<p.count;i++){
        if(b.getW(i)<.75||b.getY(i)>-.055)continue
        v.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld)
        const delta=v.y-bed.heightAt(v.x,v.z)
        assert.ok(delta>=-.00001,'finger through webbing')
        if(delta<.003)pads[Number(v.z>0)]++
      }
      assert.ok(pads.every(n=>n>90))
      for(const m of r.root.getObjectsByProperty('isMesh',true)){
        if(!m.material.name.startsWith('Rib'))continue
        const a=m.geometry.attributes.position
        for(let i=0;i<a.count;i+=5){
          v.fromBufferAttribute(a,i).applyMatrix4(m.matrixWorld)
          assert.ok(v.y>bed.heightAt(v.x,v.z)-.007,'sock through webbing')
        }
      }
      tested++
    }
    if(g.count===4&&g.phase==='air'&&g.t>.4){
      assert.ok(pose.hip<2)
      opened=true
    }
    if(g.phase==='bed'&&g.count===4&&g.support==='feet')feet=true
    g.step();control.step()
  }
  assert.ok(tested>=8&&opened&&feet)
  for(const k of ['v','airY','x','angle','yaw','spin','peak','count','total','phase','support'])
    assert.equal(g[k],control[k],k)
  assert.deepEqual(g.lastLanding,control.lastLanding)
  bed.dispose()
})
