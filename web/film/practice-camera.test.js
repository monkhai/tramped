import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {wideView,frameCamera,frameSpan} from './practice-camera.js'

function draw(camera,view,airY,fall,x=0){
  frameCamera(camera,{x,airY,fall},view)
  camera.updateMatrixWorld()
  return (x,y,z=0)=>new Vector3(x,y,z).project(camera)
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' vs '+b)

test('Wide uses the selected split at the upper guide and stays at rest on landing',()=>{
  assert.deepEqual(wideView,{mode:'edges',height:2.8,distance:9.6,offset:0,bias:0,
    lift:50,tilt:100,top:15,bottom:-50})
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  draw(camera,wideView,1.6)
  const base=camera.position.y
  draw(camera,wideView,.2)
  near(camera.position.y,base)
  near(camera.rotation.x,0)
  const project=draw(camera,wideView,7)
  near((1-project(0,7).y)/2,.15)
  const excess=7-2.8-.35*frameSpan(wideView,camera.aspect,1)
  near(camera.position.y-base,excess/3)
  assert.ok(camera.rotation.x>0)
})

// Exercise manual level framing at two distances independently of the default.
const distant={...wideView,distance:14,height:3.8,top:13,bottom:12,lift:100,tilt:0}
const nearby={...distant,distance:9,height:1.7,top:29,bottom:23}
test('A distant level shot holds the full jump and compressed landing at the default zoom',()=>{
  for(const aspect of [9/16,.8,1,16/9,2.4]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    const project=draw(camera,distant,1.66)
    const pose=camera.matrixWorld.clone(),lens=camera.projectionMatrix.clone()
    for(const sign of [1,-1]){
      for(const point of [[2.6,.12,1.34],[2,-1.15,1.32],[2,7.17+1.25,.2]]){
        const [x,y,z]=point,p=project(sign*x,y,z)
        assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,JSON.stringify({aspect,x,y,z,p}))
      }
    }
    for(const y of [0,1.4,7.17]){
      draw(camera,distant,y)
      assert.deepEqual(camera.matrixWorld,pose)
      assert.deepEqual(camera.projectionMatrix,lens)
    }
  }
})

test('both distances track vertically with a level lens and no overshoot across zoom and resize',()=>{
  for(const aspect of [.58,1.5,2.2])for(const zoom of [.7,1,2]){
    for(const preset of [distant,nearby])for(const mode of ['edges','always']){
      const view={...preset,mode}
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
        const screenY=(1-project(0,y).y)/2
        if(mode==='always')near(screenY,.5)
        else assert.ok(screenY>=view.top/100-1e-10&&screenY<=1-view.bottom/100+1e-10)
        if(mode==='always'||zoom<=1)assert.ok(project(0,y+1.24).y<1&&project(0,y-1.1).y>-1)
        prev=camera.position.y
      }
      const shot=camera.matrixWorld.clone()
      draw(camera,view,4,{x:1.75,y:.3})
      const fall=camera.matrixWorld.clone()
      draw(camera,view,.3,null,1.75)
      assert.deepEqual(camera.matrixWorld,fall)
      draw(camera,view,7.2)
      assert.deepEqual(camera.matrixWorld,shot)
    }
  }
})

test('the two edge margins independently control when the camera leaves its resting height',()=>{
  const camera=new PerspectiveCamera(37,1.6,.1,115)
  const view={...nearby,height:3,top:5,bottom:5}
  const span=frameSpan(view,camera.aspect,1)
  const centre=(y,options={})=>{
    const project=draw(camera,{...view,...options},y)
    return y-project(0,y).y*span/2
  }
  near(centre(3),3)
  near(centre(4.4),3)
  near(centre(1.6),3)
  const edge=span*(.5-.4)
  near(centre(4.4,{top:40}),4.4-edge)
  near(centre(1.6,{top:40}),3)
  near(centre(1.6,{bottom:40}),1.6+edge)
  near(centre(4.4,{bottom:40}),3)
  near(centre(3,{mode:'always',bias:.6}),3.6)
  near(centre(3,{distance:5,top:30,bottom:30}),3)
})

test('a zoomed level shot holds inside the guides, catches both extremes and returns to rest',()=>{
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  camera.zoom=2
  draw(camera,distant,3.8)
  const pose=camera.matrixWorld.clone()
  for(const y of [7.17,.12]){
    const project=draw(camera,distant,y)
    assert.ok((camera.position.y-pose.elements[13])*(y-distant.height)>0)
    near((1-project(0,y).y)/2,y>distant.height?distant.top/100:1-distant.bottom/100)
    draw(camera,distant,3.4)
    assert.deepEqual(camera.matrixWorld,pose)
  }
})

test('both distances protect the sides on a narrow screen, including a fall and a manual offset',()=>{
  const camera=new PerspectiveCamera(37,.55,.1,115)
  for(const preset of [distant,nearby]){
    const view={...preset,offset:.5}
    draw(camera,view,2,null,.9)
    near(camera.position.x,.5)
    camera.zoom=2
    for(const x of [-3,3]){
      const project=draw(camera,view,2,{x,y:.3})
      for(const dx of [-1.24,1.24])assert.ok(Math.abs(project(x+dx,.3,.1).x)<1)
      assert.deepEqual(camera.quaternion.toArray(),[0,0,0,1])
    }
    camera.zoom=1
  }
})

test('continuous tracking keeps a full reach visible at maximum zoom regardless of edge settings',()=>{
  for(const aspect of [.45,1.8]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    camera.zoom=2
    for(const bias of [-1,1]){
      const view={...distant,mode:'always',top:0,bottom:-50,bias,distance:5,height:8,offset:-3}
      for(const tilt of [0,50,100])for(const y of [.2,7.17]){
        const project=draw(camera,{...view,tilt,lift:100-tilt},y,null,2)
        for(const h of [-1.2,1.24])for(const z of [-.2,.2]){
          const p=project(2,y+h,z)
          assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,JSON.stringify({aspect,tilt,y,h,z,p}))
        }
      }
    }
  }
})

test('edge percentages measure from the screen to the dot at every distance, zoom and tilt',()=>{
  for(const aspect of [.5,1.8])for(const zoom of [.7,1,2])for(const tilt of [0,60,100]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    camera.zoom=zoom
    for(const distance of [5,9,14]){
      const view={...nearby,distance,height:3,lift:100-tilt,tilt}
      const span=frameSpan(view,aspect,zoom)
      const high=view.height+span,low=view.height-span-1
      for(const top of [0,10,50]){
        const project=draw(camera,{...view,top},high)
        near((1-project(0,high).y)/2,top/100)
      }
      for(const bottom of [-50,-10,0,15,50]){
        const project=draw(camera,{...view,bottom},low)
        near((1+project(0,low).y)/2,bottom/100)
        if(bottom===0)assert.ok(project(0,low-.5).y < -1)
      }
    }
  }
})

test('negative margins allow the dot below the picture even with minimal follow',()=>{
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  camera.zoom=2
  for(const lift of [0,40,100]){
    const view={...nearby,height:4,bottom:-10,lift}
    const project=draw(camera,view,.3)
    near((1+project(0,.3).y)/2,-.10)
    const fall=draw(camera,view,3,{x:0,y:-.7})
    near((1+fall(0,-.7).y)/2,-.10)
  }
})

test('tilt pivots at the base height, lift translates, and mixing preserves the target pixel',()=>{
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  for(const mode of ['edges','always']){
    const view={...nearby,mode,height:3}
    draw(camera,view,3)
    const base=camera.position.y
    for(const y of [.25,6.4]){
      const target=draw(camera,view,y)(0,y).y
      const raised=camera.position.y
      assert.ok(Math.abs(raised-base)>.25)
      for(const [lift,tilt] of [[0,100],[25,75],[50,50],[100,100]]){
        const project=draw(camera,{...view,lift,tilt},y)
        near(camera.position.y,base+(raised-base)*lift/(tilt+lift))
        near(project(0,y).y,target)
        assert.ok(camera.rotation.x*(y-3)>0)
        near(camera.rotation.y,0)
        near(camera.rotation.z,0)
      }
    }
  }
})

test('partial tracking can stay still or move less, with a final safeguard at the edge',()=>{
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  const view={...nearby,mode:'always',height:2,lift:0,tilt:0}
  draw(camera,view,2)
  const base=camera.position.y
  draw(camera,view,3)
  near(camera.position.y,base)
  near(camera.rotation.x,0)
  draw(camera,{...view,lift:30},3)
  near(camera.position.y,base+.3)
  const project=draw(camera,view,7.17)
  assert.ok(camera.position.y>base)
  assert.ok(project(0,7.17+1.25).y<1)
  near(camera.rotation.x,0)
})

test('the target and camera depend on the center of mass, never on the pose or spin',()=>{
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  const view={...nearby,lift:40,tilt:60}
  let reference
  for(const pose of ['straight','pike','tuck']){
    const state={x:.2,airY:5.8,pose,angle:pose==='straight'?0:Math.PI}
    let limits
    frameCamera(camera,state,view,(_,x,y)=>{limits=[x,y]})
    camera.updateMatrixWorld()
    const result=[...camera.matrixWorld.elements,...limits]
    if(reference)assert.deepEqual(result,reference)
    reference=result
    near(limits[0],state.x)
    near(limits[1],state.airY)
  }
})
