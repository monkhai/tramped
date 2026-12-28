import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {frontAzimuth,track} from './camera.js'
import {courseView,frontMode} from '../dmt/camera.js'
import {mountHeight,start} from '../dmt/course.js'

function inFrame(camera,x,y,z){
  const p=new Vector3(x,y,z).project(camera)
  assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1,
    `(${x}, ${y}, ${z}) projects to ${p.toArray()}`)
  return p
}

test('front trampoline view holds the bed on approach and follows the hands at full height',()=>{
  for(const aspect of [.8,16/9,2.2])for(const x of [-1.5,0,1.5])for(const y of [-.8,.25,1.66,2.4,4,7.17]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    track(camera,{x,airY:y,cameraDrop:y<0?1:0},frontAzimuth,1,false)
    camera.updateMatrixWorld()
    assert.ok(camera.position.x>x)
    assert.equal(camera.position.z,0)
    if(y<=2.4)for(const edge of [-2.6,2.6])for(const side of [-1.525,1.525])inFrame(camera,edge,.1,side)
    inFrame(camera,x,y+1.2,.98)
    // A compressed body drop lies across the bed.
    inFrame(camera,x,y-(y<0?.22:1.15),-.98)
  }
})

test('front Double Mini camera keeps the runner readable and follows the dismount to the mat',()=>{
  for(const aspect of [.8,16/9,2.2]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    for(const [x,y] of [[start,1],[-10,1],[-2,1],[-.4,1.6],[1,1.2],[2.6,4.9],[5,5.6],[5.8,1.3],[8,1.3]]){
      courseView(camera,{phase:x===start?'ready':'run'},frontMode,x,y,true)
      camera.updateMatrixWorld()
      assert.ok(camera.position.x>x)
      assert.equal(camera.position.z,0)
      const head=inFrame(camera,x,y+1.15,.9)
      const foot=inFrame(camera,x,Math.max(0,y-1.15),-.9)
      assert.ok(head.y-foot.y>.65,'full extension takes at least a third of the frame')
      if(x<=-2&&camera.position.x>0){
        const heightAtBed=camera.position.y*(-x)/(camera.position.x-x)
        assert.ok(heightAtBed>mountHeight,'sightline to the runway clears the mount bed')
      }
    }
  }
})
