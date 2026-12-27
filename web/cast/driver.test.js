import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,ShaderLib,Vector3} from 'three'
import {readFileSync} from 'node:fs'
import {castRig,displayRig} from '../visuals/rig.js'
import {measure} from '../anatomy.js'
import {createTrampoline} from '../../studies/trampoline/model.js'
import {bedShadow} from '../film/bed-shadow.js'
import {castOnCourt} from '../film/transmission.js'
import {createFootRoll} from '../film/foot-roll.js'
import {names,stillPose} from '../visuals/stills.js'
import {createPalette} from './palette.js'
import {unpackAthlete} from './unpack.js'
import {feetBend} from '../spring-flight.js'
import {poses} from '../flight.js'

function socks(rig){
  return rig.sides.map(({ankle})=>ankle.getObjectsByProperty('isMesh',true)
    .find(m=>m.material.name==='Rib knit socks'))
}

const stride={weight:.83,hipY:.896,grip:.34,
  near:{hip:61,knee:83,ankle:2,shoulder:-45,elbow:72},
  far:{hip:-13,knee:77,ankle:15,shoulder:54,elbow:80}}

for(const athlete of ['male','female']){
  test(athlete+' driver preserves the measured body and both complete sock patches',()=>{
    const reference=displayRig(athlete),driver=castRig(athlete)
    const baseline=socks(reference),patches=socks(driver)
    assert.equal(driver.root.getObjectsByProperty('isMesh',true).length,2)
    const a=createPalette(reference),b=createPalette(driver)
    const states=[...Object.keys(names).map(n=>[stillPose(n),false,Number(n==='puck')]),
      [poses.straight,true],[feetBend],[{},false,0,stride],[poses.pike],[poses.takeoff]]
    for(const args of [...states,...states.reverse()]){
      assert.deepEqual(driver.applyPose(...args),reference.applyPose(...args))
      assert.deepEqual(measure(driver),measure(reference))
      a.update()
      b.update()
      assert.deepEqual(a.uniform.value,b.uniform.value)
      for(let i=0;i<2;i++){
        assert.deepEqual(patches[i].matrixWorld.elements,baseline[i].matrixWorld.elements)
        assert.deepEqual(patches[i].geometry.attributes.position.array,baseline[i].geometry.attributes.position.array)
      }
    }
  })

  test(athlete+' bed shadows see the same loaded knee and hand surfaces as the colour pass',t=>{
    const rig=castRig(athlete),trampoline=createTrampoline(),{bed}=trampoline
    const data=readFileSync(new URL(athlete+'.bin',import.meta.url))
    const subject=rig.castSurface=new Mesh(unpackAthlete(data,rig.female))
    rig.root.add(subject)
    t.after(()=>{trampoline.dispose();subject.geometry.dispose();subject.material.dispose()})
    const palette=subject.userData.cast=createPalette(rig)
    const person=new Group().add(rig.root)
    const cast=castOnCourt(bed,new Vector3(1,3,1),new Vector3(-1,4,-1))
    const update=bedShadow(trampoline,rig,{value:0},cast)
    const shader={...ShaderLib.standard,uniforms:{}}
    bed.material.onBeforeCompile(shader)
    const samples=shader.uniforms.bedPoints.value
    const roll=createFootRoll(rig,trampoline)
    for(const pose of [poses.tuck,poses.pike,poses.straight,feetBend]){
      const fitted=rig.applyPose(pose)
      person.updateMatrixWorld(true)
      palette.update()
      update()
      for(const point of samples)assert.ok(point.toArray().every(Number.isFinite)&&point.w>0)
      const before=samples.map(p=>p.clone())
      const props=measure(rig)
      if(pose===feetBend){
        trampoline.setDeflection(.78,0)
        const frame={phase:'bed',surface:true,support:'feet',angle:0,yaw:0,pose,x:0}
        assert.ok(roll.apply(frame,fitted))
        assert.ok(roll.right&&roll.left)
        palette.update(roll.right,roll.left)
        update()
        assert.ok(samples.some((p,i)=>p.w===.065&&Math.abs(p.x-before[i].x)>.004))
        roll.restore()
        assert.deepEqual(measure(rig),props)
      }
    }
  })
}
