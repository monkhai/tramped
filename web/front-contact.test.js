import assert from 'node:assert/strict'
import test from 'node:test'
import {Group,Vector3} from 'three'
import {createBed} from '../studies/trampoline/bed.js'
import {TRAMPOLINE} from '../studies/trampoline/model.js'
import {measure,sockSupport} from './anatomy.js'
import {bodyMeter} from './flight.js'
import {createPracticeFlight} from './practice-mode.js'
import {contactSheet,springPlacement,springSupport} from './visuals/contact.js'
import {frontView} from './visuals/front.js'
import {displayRig} from './visuals/rig.js'
import {springFrame} from './visuals/spring-frame.js'

// Measure the skinned abdomen and both forearms, not the collision hull.
function contactProbe(athlete){
  const rig=displayRig(athlete),pivot=new Group(),bed=createBed(TRAMPOLINE)
  const project=contactSheet(bed,TRAMPOLINE.height),support=springSupport(rig,bed)
  const mesh=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {bindPoint:b,position:p}=mesh.geometry.attributes
  const point=new Vector3()
  pivot.add(rig.root)
  return frame=>{
    Object.assign(frame,project(frame))
    pivot.position.set(0,0,0)
    pivot.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    pivot.updateMatrixWorld(true)
    const pose=frontView(frame,bed.heightAt,rig.female)
    rig.applyPose(pose)
    rig.root.position.copy(measure(rig,'center').center).negate()
    pivot.rotation.set(0,-frame.yaw,frame.visualAngle,'ZYX')
    pivot.updateMatrixWorld(true)
    const contact=support(frame,sockSupport(rig).minY)
    const {height}=springPlacement(frame,rig.joints,bed.heightAt,0,contact)
    pivot.position.set(frame.x,height,0)
    pivot.updateMatrixWorld(true)

    const gaps=[Infinity,Infinity,Infinity]
    for(let i=0;i<p.count;i++){
      const h=b.getY(i),arm=b.getW(i)
      point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld)
      const gap=point.y-bed.heightAt(point.x,point.z)
      assert.ok(gap>-.01,'through the sheet by '+(-gap)+' m')
      if(arm<.15&&h>=.135&&h<=.31)gaps[0]=Math.min(gaps[0],gap)
      if(arm>.75&&h>=-.02&&h<=.215){
        const side=b.getZ(i)>0?1:2
        gaps[side]=Math.min(gaps[side],gap)
      }
    }
    assert.ok(gaps[0]<.015&&gaps[1]<.025&&gaps[2]<.025,'contact gaps in metres '+gaps)
    assert.ok(pose.lumbar<0&&pose.middle<0&&pose.chest<0)
  }
}

// The short charge used to balance on the knees. After a half twist,
// a longer charge could instead balance on the fingertips.
for(const [athlete,arrow,charge] of [['male','ArrowRight',60],['female','ArrowLeft',105]]){
  test(athlete+' front drop stays on the sheet through a tilted landing and the next bounce',()=>{
    const g=createPracticeFlight(bodyMeter()),check=contactProbe(athlete)
    const exit=arrow==='ArrowLeft'?'ArrowRight':'ArrowLeft'
    const contacts=new Set()
    g.press('Space')
    for(let tick=0;tick<1900;tick++){
      const ms=Math.round(g.t*1000)
      if(arrow==='ArrowLeft'&&g.count===1&&g.phase==='air'){
        if(ms===100)g.press('ArrowUp')
        if(ms===150)g.release('ArrowUp')
      }
      if(g.count===2&&g.phase==='bed'){
        if(ms===20)g.press(arrow)
        if(ms===20+charge)g.release(arrow)
      }
      if(g.count===4&&g.phase==='bed'){
        if(ms===20)g.press(exit)
        if(ms===100)g.release(exit)
      }
      g.step()
      if(g.count===5){
        if(g.t>.12)break
        if(Math.round(g.t*1000)===50){
          const f=springFrame(g)
          assert.ok(f.frontWeight>.4&&f.frontWeight<.6)
          assert.ok(Math.abs(f.angle-g.startAngle)>.02,'rotation has started')
        }
        continue
      }
      if(g.count<3||g.phase!=='bed'||tick%8)continue
      assert.equal(g.support,'front')
      g.buffer=g.stepSize/2
      const f=springFrame(g)
      g.buffer=0
      if(f.t<.08||f.hullY>-.25)continue
      assert.ok(Math.abs(Math.cos(g.angle))>.3,'expected a tilted physical contact')
      assert.ok(Math.abs(Math.cos(f.visualAngle))<1e-6)
      check(f)
      contacts.add(g.count+' '+Math.sign(f.v))
    }
    assert.deepEqual(contacts,new Set(['3 -1','3 1','4 -1','4 1']))
    assert.equal(g.lastLanding.to,'front')
    assert.equal(g.liftoffSupport,'front')
    assert.equal(g.count,5)
    const flight=springFrame(g)
    assert.equal(flight.frontWeight,0)
    assert.equal(flight.visualAngle,flight.angle)
  })
}

test('a rotation just short of a front drop still looks short before the miss',()=>{
  const g=createPracticeFlight(bodyMeter())
  g.press('Space')
  let approach
  for(let tick=0;tick<1500&&!g.fall;tick++){
    if(g.count===2&&g.phase==='bed'){
      const ms=Math.round(g.t*1000)
      if(ms===20)g.press('ArrowRight')
      if(ms===75)g.release('ArrowRight')
    }
    if(g.count===3)approach=springFrame(g)
    g.step()
  }
  assert.equal(g.phase,'miss')
  assert.equal(g.lastLanding.reason,'Rotation unfinished')
  assert.ok(approach.frontWeight>.9,'arms prepared for impact')
  assert.equal(approach.visualAngle,approach.angle)
})
