import assert from 'node:assert/strict'
import test from 'node:test'
import {Vector2,Vector3} from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {bodyMeter,poses} from './flight.js'
import {FastFlight} from './fast-flight.js'
import {triplePikeInput,tripleSettings} from './fast-demo.js'

const rig=createAthlete(),meter=bodyMeter()
const degrees=180/Math.PI

// Use the same yaw and flip order as scene.js. Project the joint pairs
// onto the world XY plane. Both endpoints share the same COM translation,
// so it cancels when taking the direction from the hips.
function sideView(f){
  rig.root.rotation.set(0,f.yaw,f.visualAngle??f.angle,'ZYX')
  rig.applyPose(f.pose,true)
  const point=joint=>new Vector3().setFromMatrixPosition(joint.matrixWorld)
  const hip=point(rig.joints.hip)
  function axis(name){
    const [a,b]=rig.sides.map(side=>point(side[name]))
    const v=a.lerp(b,.5).sub(hip)
    return new Vector2(v.x,v.y)
  }
  return {torso:axis('shoulder'),legs:axis('ankle')}
}

function launch(key,mirrored,preheld){
  const f=new FastFlight({},meter)
  f.press('Space')
  if(mirrored){
    // Face the other way with a real half twist on the first jump.
    f.press('ArrowUp')
    f.release('ArrowUp')
  }
  for(let i=0;i<2000&&f.count<4;i++){
    assert.notEqual(f.phase,'miss',f.notice)
    if(f.count===3&&f.stage==='fall')f.press(key)
    if(f.count===3&&f.phase==='bed'&&f.t>=.1&&f.keys.has(key)){
      assert.equal(f.charge,1)
      if(preheld)f.press('KeyD')
      f.release(key)
    }
    f.step()
  }
  assert.equal(f.count,4)
  assert.equal(f.t,0)
  assert.equal(f.facing,mirrored?'left':'right')
  return f
}

test('the chest opens under high feet and the final part of the triple turns extended',()=>{
  const f=new FastFlight(tripleSettings,meter)
  function until(ms){
    for(let tick=0;tick<1450&&(f.count<4||f.t<ms/1000-1e-8);tick++){
      triplePikeInput(f)
      f.step()
    }
    assert.equal(f.phase,'air')
    assert.equal(Math.round(f.t*1000),ms)
    return sideView(f)
  }
  const begin=until(1160)
  assert.ok(f.pose.hip>90)
  const extended=until(1300)
  const turn=axis=>Math.atan2(begin[axis].cross(extended[axis]),begin[axis].dot(extended[axis]))*degrees
  assert.ok(turn('torso')>120)
  assert.ok(Math.abs(turn('legs'))<20)
  assert.ok(f.pose.hip<20)
  until(1350)
  assert.deepEqual(f.pose,poses.straight)
  assert.ok(f.angle*degrees>1050&&f.angle*degrees<1070)
  assert.ok(f.rotation*degrees>95)
})

for(const mirrored of [false,true])for(const key of ['ArrowLeft','ArrowRight']){
  const sign=key==='ArrowLeft'?1:-1
  const direction=(sign===1)!==mirrored?'back':'front'
  const name='Fast '+direction+' pike facing '+(mirrored?'left':'right')
  // At 100 and 200 ms the usual takeoff shortcut would skip half or
  // all of the lead-in, letting the legs outrun the front somersault.
  for(const delay of [0,100,200])test(name+(delay?' with D at +'+delay+' ms':' with D held on the bed'),()=>{
    const f=launch(key,mirrored,delay===0)
    const waitTicks=delay/5
    let previous=sideView(f)
    const progress={torso:0,legs:0},furthest={...progress}
    // Observe at least 240 ms and continue through the last frame of
    // the fold if the entry spans more than 48 fixed ticks.
    for(let tick=1;tick<=waitTicks+90;tick++){
      if(delay&&tick===waitTicks+1)f.press('KeyD')
      f.step()
      const current=sideView(f)
      for(const part of ['torso','legs']){
        const a=previous[part],b=current[part]
        // A signed increment remains continuous through ±180°. Compare
        // to the furthest orientation so small reversals cannot accumulate.
        progress[part]+=sign*Math.atan2(a.cross(b),a.dot(b))*degrees
        furthest[part]=Math.max(furthest[part],progress[part])
        const loss=furthest[part]-progress[part]
        assert.ok(loss<.5,part+' reversed '+loss.toFixed(2)+'° at '+tick*5+' ms')
      }
      previous=current
      if(tick>=waitTicks+48&&!f.curve)break
    }
    assert.ok(progress.torso>0&&progress.legs>0)
    assert.deepEqual(f.pose,poses.pike)
  })
}
