import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {fixedView,followView,frameCamera,frameSpan} from './practice-camera.js'

function draw(camera,view,airY,fall){
  frameCamera(camera,{x:1.6,airY,fall},view)
  camera.updateMatrixWorld()
  return (x,y,z=0)=>new Vector3(x,y,z).project(camera)
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' vs '+b)

test('Fixed holds the bed, floor and full reach without moving through a jump or fall',()=>{
  for(const aspect of [9/16,.8,1,16/9,2.4]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    const project=draw(camera,fixedView,1.66)
    const pose=camera.matrixWorld.clone(),lens=camera.projectionMatrix.clone()
    for(const sign of [1,-1]){
      for(const point of [[2.6,.12,1.34],[2,-1.15,1.32],[2,7.17+1.25,.2]]){
        const [x,y,z]=point,p=project(sign*x,y,z)
        assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,JSON.stringify({aspect,x,y,z,p}))
      }
    }
    for(const y of [-.8,1.4,7.17,0]){
      draw(camera,fixedView,y,y===0?{x:3,y:-.7}:null)
      assert.deepEqual(camera.matrixWorld,pose)
      assert.deepEqual(camera.projectionMatrix,lens)
    }
  }
})

test('Follow translates vertically with a level lens and no overshoot, including across zoom and resize',()=>{
  for(const aspect of [.58,1.5,2.2])for(const zoom of [.7,1,2]){
    for(const mode of ['edges','always']){
      const view={...followView,mode,offset:-.4}
      const camera=new PerspectiveCamera(37,aspect,.1,115)
      camera.zoom=zoom
      draw(camera,view,0)
      const lens=camera.projectionMatrix.clone()
      let prev=camera.position.y
      for(let i=1;i<=720;i++){
        const y=i/100,project=draw(camera,view,y)
        near(camera.position.x,view.offset)
        near(camera.position.z,view.distance)
        assert.deepEqual(camera.quaternion.toArray(),[0,0,0,1])
        assert.deepEqual(camera.projectionMatrix,lens)
        const dy=camera.position.y-prev
        assert.ok(dy>=-1e-10&&dy<=.01+1e-10)
        if(mode==='always')near(project(0,y).y,0)
        assert.ok(project(0,y+1.24).y<1&&project(0,y-1.1).y>-1)
        prev=camera.position.y
      }
      const shot=camera.matrixWorld.clone()
      draw(camera,view,4,{x:3,y:.3})
      const fall=camera.matrixWorld.clone()
      draw(camera,view,.3)
      assert.deepEqual(camera.matrixWorld,fall)
      draw(camera,view,7.2)
      assert.deepEqual(camera.matrixWorld,shot)
    }
  }
})

test('the two edge margins independently control when the camera leaves its resting height',()=>{
  const camera=new PerspectiveCamera(37,1.6,.1,115)
  const view={...followView,height:3,top:5,bottom:5}
  const span=frameSpan(view,camera.aspect,1)
  const centre=(y,options={})=>{
    const project=draw(camera,{...view,...options},y)
    return y-project(0,y).y*span/2
  }
  near(centre(3),3)
  near(centre(4.4),3)
  near(centre(1.6),3)
  const edge=span*(.5-.25)-1.25
  near(centre(4.4,{top:25}),4.4-edge)
  near(centre(1.6,{top:25}),3)
  near(centre(1.6,{bottom:25}),1.6+edge)
  near(centre(4.4,{bottom:25}),3)
  near(centre(3,{mode:'always',bias:.6}),3.6)
  near(centre(3,{distance:5,top:30,bottom:30}),3)
})
