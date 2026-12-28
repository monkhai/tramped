import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Group,Matrix4,PerspectiveCamera,Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {session} from '../../transition/session.js'
import {bodyMeter,poses} from '../flight.js'
import {measure} from '../anatomy.js'
import {displayRig} from '../visuals/rig.js'
import {Pass} from '../dmt/pass.js'
import {example,frame,replay} from '../dmt/replay.js'
import {stride} from '../dmt/stride.js'
import {runSpeed} from '../dmt/approach.js'
import {trackHeight} from '../dmt/course.js'
import {courseView,sideMode} from '../dmt/camera.js'
import {sampleReplay} from './replay.js'
import {training,championship} from './format.js'

// Project the fitted mesh, including the knit beyond each toe pivot.
function projectedBounds(person,camera){
  const view=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  const clip=new Matrix4(),point=new Vector3(),box=new Box3()
  person.traverseVisible(mesh=>{
    if(!mesh.isMesh)return
    clip.multiplyMatrices(view,mesh.matrixWorld)
    const p=mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++)box.expandByPoint(point.fromBufferAttribute(p,i).applyMatrix4(clip))
  })
  return box
}

test('Double Mini keeps the run, inverted dismount and two-step recovery in all three shots',async()=>{
  const clips=session(poses,await savedClips()).clips,meter=bodyMeter()
  const game=new Pass({},meter,clips),frames=[]
  for(let i=0;i<2400&&!game.ended;i++){
    example(game)
    frames.push(frame(game))
    game.step()
  }
  assert.ok(game.outcome?.ok)
  const rig=displayRig(),person=new Group().add(rig.root)
  function check(f){
    const legs=stride(f)
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    rig.applyPose(legs?.pose??f.pose,false,f.puckWeight,legs)
    const {center,minY}=measure(rig)
    const y=f.run?trackHeight+Math.max(legs.hipHeight,-minY)+center.y:f.airY
    if(!f.stance)rig.root.position.copy(center).negate()
    person.rotation.set(0,f.yaw,f.angle,'ZYX')
    person.position.set(f.stance?.hipX??(f.run?f.x+center.x:f.x),f.stance?.hipY??y,0)
    person.updateMatrixWorld(true)
    for(const [room,aspect] of [[training,16/9],[championship,16/9],[training,1]])for(const [mode,zoom] of [[0,1],[sideMode,1],[sideMode,2],[2,1]]){
      const camera=new PerspectiveCamera(32,aspect,.1,115)
      camera.zoom=zoom
      courseView(camera,f,mode,f.landingX??f.x,y,room===championship,room)
      camera.updateMatrixWorld()
      const eye=camera.position
      assert.ok(eye.y<room.top-.1&&eye.z<room.near&&Math.abs(eye.x)<room.half)
      const {min,max}=projectedBounds(person,camera)
      const limit=zoom===1?.9:.98
      assert.ok(min.x>-limit&&max.x<limit&&min.y>-limit&&max.y<limit,
        JSON.stringify({phase:f.phase,t:f.t,aspect,mode,zoom,min,max}))
    }
  }
  const sprint=frames.findIndex(f=>f.run&&f.vx===runSpeed)
  const hurdle=frames.findIndex(f=>f.phase==='hurdle')
  const peak=frames.findIndex(f=>f.flight&&f.leg==='Dismount'&&f.v<=0)
  assert.ok(sprint>0&&hurdle>sprint&&peak>hurdle&&frames[peak].airY>4.8)
  for(const i of [0,sprint+.5,hurdle-1])check(sampleReplay(frames,i))
  // The straight legs reach highest just before the centre of mass peaks.
  // Include the fractional picture between the two manual replay steps.
  for(const offset of [-140,-100,-12,-11.5,-11,0,100,145]){
    check(sampleReplay(frames,peak+offset))
  }
  // An early or late half-out produces two steps in opposite directions.
  // The camera stays on the original impact through the salute.
  const turn=game.inputs.findLast(e=>e.key==='ArrowUp'&&e.down)
  for(const delay of [-5,4]){
    const inputs=game.inputs.map(e=>e.at<turn.at?e:{...e,at:e.at+delay})
    const recovery=replay({},meter,inputs,clips)
    assert.equal(recovery.at(-1).result.count,2)
    assert.ok(recovery.at(-1).result.travel*delay>0)
    for(const count of [0,1,2])check(recovery.find(f=>f.stance&&f.footfalls===count))
    check(recovery.at(-1))
  }
})

test('Callers without room bounds retain the original Double Mini camera heights',()=>{
  const camera=new PerspectiveCamera(32,16/9,.1,65)
  for(const [mode,height] of [4.8,3.97,9.76].entries()){
    courseView(camera,{phase:'air'},mode,2,4.9,false)
    assert.ok(Math.abs(camera.position.y-height)<1e-9)
  }
})
