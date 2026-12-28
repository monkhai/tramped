import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {track} from './camera.js'
import {lens} from '../visuals/lens.js'
import {courseView,sideMode} from '../dmt/camera.js'
import {training,championship} from './format.js'

function square(camera){
  camera.updateMatrixWorld()
  const project=(x,y,z)=>new Vector3(x,y,z).project(camera)
  const direction=camera.getWorldDirection(new Vector3())
  assert.ok(Math.abs(direction.x)<1e-12&&direction.z<0)
  for(const z of [-1.3,1.3]){
    const left=project(-2.6,.1,z),right=project(2.6,.1,z)
    assert.ok(left.x<right.x)
    assert.ok(Math.abs(left.y-right.y)<1e-12,'long rail must be level')
    assert.ok(Math.abs(left.z-right.z)<1e-12,'long rail must be parallel to the image plane')
  }
  return project
}

test('Side and Wide stay square to the trampoline through drift, flight and falls',()=>{
  const view=lens()
  for(const event of [false,true])for(const aspect of [9/16,4/3,16/9,2.2]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    for(let step=7;step<=20;step++){
      camera.zoom=step/10
      for(const x of [-2,0,2])for(const y of [.18,1.66,2.25,5.6,7.17]){
        track(camera,{airY:y,x},0,1,event)
        const project=square(camera)
        assert.equal(camera.position.x,0)
        if(step===20)assert.ok(Math.abs(project(x,y,0).x)<1e-10,'centre the athlete at 2×')
        for(const h of [-1.07,1.24]){
          const p=project(x,y+h,.13)
          assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,JSON.stringify({event,aspect,step,x,y,h,p}))
        }
      }
      track(camera,{airY:4,x:1,fall:{x:-1.2,y:.14}},0,1,event)
      square(camera)
      view.wide(camera,event)
      square(camera)
      assert.equal(camera.filmOffset,0)
      assert.equal(camera.zoom,step/10)
    }
  }
})

test('Side stays parallel to the Double Mini runway at every zoom level',()=>{
  for(const room of [training,championship])for(const worlds of [false,true]){
    const camera=new PerspectiveCamera(32,16/9,.1,115)
    for(let step=7;step<=20;step++){
      camera.zoom=step/10
      for(const [x,y] of [[-19.65,1],[-9,1],[.3,1.4],[2,2.7],[5,5.6],[6,1.3]]){
        courseView(camera,{worlds,phase:x===-19.65?'ready':'run'},sideMode,x,y,room===championship,room)
        const project=square(camera)
        for(const h of [-1,1]){
          const p=project(x,y+h,0)
          assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,JSON.stringify({worlds,step,x,y,h,p}))
        }
      }
    }
  }
})
