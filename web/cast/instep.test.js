import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {poses} from '../flight.js'
import {castRig} from '../visuals/rig.js'
import {unpackAthlete} from './unpack.js'
import {createPalette} from './palette.js'
import {pointAmount} from './instep.js'

test('the point follows ankle extension and is fully released before contact',()=>{
  const straight=poses.straight
  assert.equal(pointAmount(straight,{}),1)
  assert.equal(pointAmount(straight,{phase:'ready',clearance:.65}),1)
  assert.equal(pointAmount(straight,{phase:'air',airY:3}),1)
  assert.ok(Math.abs(pointAmount(straight,{phase:'air',clearance:.3075})-.5)<1e-6)
  for(const state of [{phase:'run'},{phase:'bed'},{phase:'landed'},{phase:'air',airY:1.84},
    {phase:'air',clearance:.05},{phase:'air',planted:true},{stance:{}},{fall:{}},null]){
    assert.equal(pointAmount(straight,state),0)
  }
  assert.equal(pointAmount({ankle:30},{}),0)
})

for(const who of ['male','female'])test(who+' dressed socks taper towards the midline with the ankle extended',()=>{
  const rig=castRig(who),palette=createPalette(rig)
  const g=unpackAthlete(readFileSync(new URL(who+'.bin',import.meta.url)),rig.female)
  const pose=rig.applyPose(poses.straight)
  rig.root.updateMatrixWorld(true)
  const {position,cut}=g.attributes
  function measure(side){
    const ankle=rig.sides.find(l=>l.s===side).ankle.getWorldPosition(new Vector3())
    const p=new Vector3()
    let reach=0,width=0,arch=0,heel=0,inner=Infinity
    for(let i=0;i<position.count;i++){
      if(cut.getY(i)<=0||side*position.getZ(i)<=0)continue
      palette.point(g,i,p).sub(ankle)
      reach=Math.max(reach,-p.y)
      if(p.y<-.18)width=Math.max(width,p.z*side)
      if(p.y<-.095&&p.y>-.115)arch=Math.max(arch,p.x)
      if(p.y>0&&p.y<.05)heel=Math.min(heel,p.x)
      inner=Math.min(inner,(p.z+ankle.z)*side)
    }
    return {reach,width,arch,heel,inner}
  }
  for(const side of [-1,1]){
    palette.update(null,null,pose,{phase:'bed'})
    const original=measure(side)
    palette.update(null,null,pose,{phase:'air',clearance:1})
    const pointed=measure(side)
    assert.ok(pointed.width<original.width-.024)
    assert.ok(pointed.inner>0,'socks cross the midline')
    assert.ok(pointed.heel>-.05,'heel projects behind the cuff')
    assert.ok(pointed.arch>original.arch+.03)
    assert.ok(Math.abs(pointed.reach-original.reach)<.001,'big toe reach changed')
    palette.update(null,null,pose,{phase:'bed'})
    assert.deepEqual(measure(side),original)
  }
  g.dispose()
})
