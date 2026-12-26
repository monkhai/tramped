import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,DirectionalLight,Group,Mesh,PerspectiveCamera,Vector3} from 'three'
import {samePose} from './visuals/positions.js'
import {flightShadow} from './visuals/window-shadow.js'
import {frameLoop} from './frames.js'

test('one frame per display tick, no callbacks at rest, and wake on a new input',t=>{
  const requests=[],draws=[]
  globalThis.requestAnimationFrame=fn=>requests.push(fn)
  t.after(()=>delete globalThis.requestAnimationFrame)
  const {start,invalidate}=frameLoop()
  invalidate()
  assert.equal(requests.length,0,'do not render before the game is ready')
  start((time,dirty)=>{
    draws.push([time,dirty])
    if(time===30)invalidate()
    return time<20
  })
  invalidate()
  invalidate()
  assert.equal(requests.length,1)
  requests.shift()(10)
  requests.shift()(20)
  assert.equal(requests.length,0)
  invalidate()
  requests.shift()(30)
  requests.shift()(40)
  assert.equal(requests.length,0)
  assert.deepEqual(draws,[[10,true],[20,false],[30,true],[40,true]])
})

test('a copied pose reuses its mesh only while all channels agree',()=>{
  const pose={shoulder:178,hip:0,twistPull:.4}
  assert.ok(samePose(pose,{...pose}))
  assert.ok(!samePose(pose,{...pose,shoulder:177.999999}))
  assert.ok(!samePose(pose,{...pose,seatTouch:0}))
  assert.ok(!samePose(pose,{shoulder:178,hip:0}))
  assert.ok(!samePose(pose,undefined))
})

test('reuse only the isolated, co-moving shadow and redraw on rotation, contact or pose change',()=>{
  const key=new DirectionalLight(),renderer={shadowMap:{}}
  const camera=new PerspectiveCamera(24,1.5,.1,60)
  const frame=new Mesh(new BoxGeometry(5.2,1,3.05))
  const person=new Group()
  person.add(new Mesh(new BoxGeometry(.4,2,.5)))
  const update=flightShadow(key,renderer)
  function draw(y,changed=false){
    person.position.y=y
    person.updateMatrixWorld()
    camera.position.set(0,y,10)
    key.target.position.copy(person.position)
    key.position.set(3.3,y+4.4,2.8)
    update(camera,frame,person,changed)
    return renderer.shadowMap.autoUpdate
  }
  assert.ok(draw(1,true))
  assert.ok(frame.visible)
  assert.ok(draw(6))
  assert.ok(!frame.visible)
  assert.ok(draw(6.2),'a missing map must be populated')
  key.shadow.map={}
  assert.ok(!draw(6.4))
  const point=new Vector3().copy(person.position).applyMatrix4(key.shadow.matrix)
  assert.ok(!draw(5.9))
  assert.ok(point.distanceTo(person.position.clone().applyMatrix4(key.shadow.matrix))<1e-10)
  person.rotation.y+=.01
  assert.ok(draw(5.8))
  assert.ok(draw(5.7,true))
  assert.ok(!draw(5.6))
  camera.fov=85
  camera.updateProjectionMatrix()
  assert.ok(draw(5.6),'wide camera reveals the apparatus')
  assert.ok(frame.visible)
  camera.fov=24
  camera.updateProjectionMatrix()
  assert.ok(draw(5.6),'old map includes the trampoline')
  assert.ok(!draw(5.1))
  assert.ok(draw(2.5))
  assert.ok(frame.visible)
})
