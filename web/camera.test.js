import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {bodyMeter,poses} from './flight.js'
import {seatDrop,strongHeightRun,strongTripleTuck} from './spring-demo.js'
import {panHeight,springCamera} from './visuals/camera.js'
import {PlayableSpring,springFrame} from './visuals/spring-frame.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const jump=()=>new PlayableSpring(strongHeightRun.settings,meter,clips)
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' vs '+b)

test('the regular lens never overtakes a rising gymnast, even at the height cap',()=>{
  const camera=new PerspectiveCamera(37,16/9,.1,60),centre=new Vector3()
  let last,pan,lens
  for(let i=-135;i<=717;i++){
    const y=i/100
    springCamera(camera,{airY:y,x:.5},0,1)
    camera.updateMatrixWorld()
    const screen=centre.set(.5,y,0).project(camera).y
    const target=panHeight(y,5.24)
    near(camera.position.y,target+1.74)
    if(y<=.60)near(target,1.50)
    if(last!==undefined){
      assert.ok(screen>last)
      if(y>=-.2)assert.ok(Math.abs(screen)<1)
      assert.ok(target>=pan&&target-pan<=.0092+1e-12)
      near(camera.fov,lens)
    }
    last=screen
    pan=target
    lens=camera.fov
  }
})

test('the straight bounce keeps one lens and leaves room for the overhead reach',()=>{
  const game=jump(),point=new Vector3()
  const views=[[16/9,1],[16/9,.8],[16/9,1.92],[.63,1,1],[.63,1,2],[2.16,1,2]]
    .map(([aspect,zoom,scale])=>({camera:new PerspectiveCamera(37,aspect,.1,60),zoom,scale}))
  game.press('Space')
  for(let i=0;i<3150;i++){
    game.step()
    const frame=springFrame(game)
    assert.equal(frame.cameraDrop,0)
    for(const view of views){
      const {camera,zoom,scale}=view
      springCamera(camera,frame,0,zoom,scale)
      camera.updateMatrixWorld()
      const y=frame.airY
      const project=dy=>point.set(frame.x,y+dy,0).project(camera).y
      if(i){
        near(view.fov,camera.fov)
        assert.ok((y-view.y)*(project(0)-view.screen)>=-1e-12)
      }
      if(frame.phase==='air'&&y>2){
        assert.ok(project(1.1)<1&&project(-1.16)>-1,'lost headroom at '+i)
      }
      view.fov=camera.fov
      view.y=y
      view.screen=project(0)
    }
  }
  assert.ok(game.count>=7)
})

test('a seat drop and a late pike miss ease through contact without a camera cut',()=>{
  for(const move of ['seat','miss','triple']){
    const game=jump(),camera=new PerspectiveCamera(37,16/9,.1,60)
    let peak=0,previous=0
    const prior=camera.quaternion.clone()
    for(let i=1;i<=1480;i++){
      if(move==='seat')seatDrop.input(game)
      else if(move==='triple')strongTripleTuck.input(game)
      else{
        if(i===1)game.press('Space')
        if(i===900)game.press('ArrowLeft')
        if(i===935)game.release('ArrowLeft')
        if(i===972)game.press('KeyD')
        if(i===1293)game.release('KeyD')
      }
      game.step()
      near(game.cameraDrop,previous)
      const frame=springFrame(game)
      springCamera(camera,frame,0,1)
      if(i>1)assert.ok(camera.quaternion.angleTo(prior)<.01,'tilt jumped at '+move+' '+i)
      prior.copy(camera.quaternion)
      game.buffer=game.stepSize/2
      near(game.cameraDrop,(previous+game.dropView)/2)
      game.buffer=0
      previous=game.dropView
      peak=Math.max(peak,previous)
    }
    assert.equal(!!game.fall,move==='miss')
    if(move==='triple')assert.equal(peak,0)
    else assert.ok(peak>.95)
    game.reset()
    assert.equal(game.cameraDrop,0)
  }
})

test('the same instant has the same camera after skipped, repeated or irregular draws',()=>{
  function replay(intervals){
    const g=jump(),camera=new PerspectiveCamera(37,16/9,.1,60)
    const at=tick=>tick*g.stepSize/g.timeScale
    let i=0,t=0
    const draw=()=>{
      springCamera(camera,springFrame(g),0,1)
      camera.updateMatrixWorld()
    }
    return [880.5,1110,1250.5,1312,1343.75,1400.5,1698.25].map(tick=>{
      const end=at(tick)
      while(t<end){
        const next=Math.min(t+intervals[i++%intervals.length],end)
        g.advance(next-t,seatDrop.input)
        t=next
        draw()
      }
      if(tick===1343.75)assert.ok(g.cameraDrop>.9)
      const matrix=camera.matrixWorld.elements.slice()
      draw()
      assert.deepEqual(camera.matrixWorld.elements,matrix)
      return matrix
    })
  }
  const sparse=replay([10])
  for(const gaps of [[1/60],[1/120],[.008,.017,.066,.013,.032]]){
    replay(gaps).forEach((m,i)=>m.forEach((v,j)=>near(v,sparse[i][j])))
  }
})
