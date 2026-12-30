import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,DirectionalLight,Group,Mesh,PerspectiveCamera,Vector3} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {rigidBox} from './visuals/box.js'
import {samePose} from './visuals/positions.js'
import {flightShadow,prepareRenderer} from './visuals/window-shadow.js'
import {contactLight} from './visuals/contact-light.js'
import {createBed} from '../studies/trampoline/bed.js'
import {TRAMPOLINE} from '../studies/trampoline/dimensions.js'
import {frameLoop} from './frames.js'
import {attr,flipCharge} from './hud.js'

test('indexed gym and equipment boxes preserve every triangle corner and UV seam',()=>{
  for(const segments of [1,2]){
    for(const [w,h,d,r] of [[1.3,.014,.9,0],[1.2,.046,.072,.006],[.32,.014,.92,.009]]){
      const source=r?new RoundedBoxGeometry(w,h,d,segments,r):new BoxGeometry(w,h,d).toNonIndexed()
      const compact=rigidBox(w,h,d,segments,r)
      assert.ok(compact.attributes.position.count<source.attributes.position.count)
      const expanded=compact.toNonIndexed()
      for(const name of ['position','normal','uv']){
        assert.deepEqual(expanded.attributes[name].array,source.attributes[name].array,name)
      }
    }
  }
})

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

test('a scale change wakes a still view once and active frames catch silent changes',t=>{
  const requests=[],draws=[],queries=[],screen=new EventTarget()
  globalThis.requestAnimationFrame=fn=>requests.push(fn)
  globalThis.devicePixelRatio=1
  globalThis.addEventListener=screen.addEventListener.bind(screen)
  globalThis.matchMedia=media=>{
    const query=Object.assign(new EventTarget(),{media})
    queries.push(query)
    return query
  }
  t.after(()=>{
    for(const key of ['requestAnimationFrame','devicePixelRatio','addEventListener','matchMedia'])delete globalThis[key]
  })
  const canvas=new EventTarget()
  const {start}=frameLoop(canvas)
  start((time,dirty)=>{draws.push(dirty);return time===1||time===2},0)
  assert.equal(requests.length,0)
  globalThis.devicePixelRatio=1.25
  queries[0].dispatchEvent(new Event('change'))
  assert.equal(queries[1].media,'(resolution: 1.25dppx)')
  screen.dispatchEvent(new Event('resize'))
  assert.equal(requests.length,1)
  requests.shift()(1)
  globalThis.devicePixelRatio=1.5
  requests.shift()(2)
  requests.shift()(3)
  assert.equal(requests.length,0)
  globalThis.devicePixelRatio=1
  queries[0].dispatchEvent(new Event('change'))
  assert.equal(requests.length,0,'old media query is detached')
  screen.dispatchEvent(new Event('focus'))
  requests.shift()(4)
  assert.deepEqual(draws,[true,true,true,false,true])
  assert.equal(requests.length,0)
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  assert.equal(requests.length,1)
  requests.shift()(5)
  assert.equal(draws.at(-1),true)
  assert.equal(requests.length,0)
})

test('held controls, released keys and charge changes notify the display only on transitions',()=>{
  const values=new Map(),writes=[]
  function write(key,value){values.set(key,value);writes.push([key,value])}
  const button={
    getAttribute:key=>values.get(key)??null,setAttribute:write,
    dataset:{flip:'-1'},classList:{toggle:write},
    style:{getPropertyValue:key=>values.get(key)??'',setProperty:write}
  }
  for(const power of [0,0,-.5,-.5,-1,-1,1]){
    attr(button,'aria-pressed',power<0)
    flipCharge(button,power)
  }
  assert.deepEqual(writes.filter(([key])=>key==='aria-pressed').map(([,v])=>v),['false','true','false'])
  assert.deepEqual(writes.filter(([key])=>key==='--charge').map(([,v])=>v),['0%','50%','100%','0%'])
  assert.equal(values.get('full-charge'),false)
})

test('a copied pose reuses its mesh only while all channels agree',()=>{
  const pose={shoulder:178,hip:0,twistPull:.4}
  assert.ok(samePose(pose,{...pose}))
  assert.ok(!samePose(pose,{...pose,shoulder:177.999999}))
  assert.ok(!samePose(pose,{...pose,seatTouch:0}))
  assert.ok(!samePose(pose,{shoulder:178,hip:0}))
  assert.ok(!samePose(pose,undefined))
})

test('the colour and depth shaders use the same one-float bed updates as the contact grid',()=>{
  const trampoline=createBed(TRAMPOLINE)
  const {bed,deform,setSurface}=trampoline
  const {geometry,material}=bed,solver=geometry.attributes.position
  const rest=solver.array.slice(),joint=new Group()
  const update=contactLight(trampoline,{joints:{hip:joint,chest:joint,neck:joint,head:joint},sides:[]})
  const {position,bedHeight}=geometry.attributes
  assert.equal(position.array,solver.array)
  assert.equal(bedHeight.array.byteLength,solver.array.byteLength/3)
  for(const pass of [material,bed.customDepthMaterial]){
    const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:''}
    pass.onBeforeCompile(shader)
    assert.ok(shader.vertexShader.includes('transformed.y=bedHeight;'))
  }
  const surface={columns:10,rows:6,heights:new Float64Array(60).fill(-.2)}
  const point=new Vector3()
  for(const move of [()=>deform(.5,.2,0),()=>setSurface(surface),()=>deform(0,0,0)]){
    move()
    const version=bedHeight.version
    update()
    update()
    assert.equal(bedHeight.version,version+1)
    assert.equal(position.version,0)
    for(let i=0;i<position.count;i++){
      assert.equal(position.getX(i),rest[3*i])
      assert.equal(position.getZ(i),rest[3*i+2])
      assert.equal(bedHeight.getX(i),position.getY(i))
      point.fromBufferAttribute(position,i)
      assert.ok(geometry.boundingBox.containsPoint(point))
      assert.ok(geometry.boundingSphere.distanceToPoint(point)<1e-7)
    }
  }
})

test('link the assembled scene once and preserve existing scene hooks',()=>{
  const calls=[],camera=new PerspectiveCamera(),target={}
  const scene={
    onBeforeRender(view,world,active,output){
      assert.equal(this,scene)
      assert.equal(view,renderer)
      assert.equal(world,scene)
      assert.equal(active,camera)
      assert.equal(output,target)
      calls.push('before')
    },
    onAfterRender(){calls.push('after')}
  }
  const before=scene.onBeforeRender
  const renderer={
    getContext:()=>({}),
    compile(world,active){
      assert.equal(scene.onBeforeRender,before)
      assert.equal(world,scene)
      assert.equal(active,camera)
      calls.push('compile')
    }
  }
  prepareRenderer(scene,renderer,{})
  assert.deepEqual(calls,[])
  for(let i=0;i<2;i++){
    scene.onBeforeRender(renderer,scene,camera,target)
    scene.onAfterRender(renderer,scene,camera,target)
  }
  assert.deepEqual(calls,['before','compile','after','before','after'])
})

test('discard only disposable depth while the right framebuffer is still bound',()=>{
  const scene={},shadow={map:null},calls=[]
  let target=null
  const gl={DEPTH:1,DEPTH_ATTACHMENT:2,FRAMEBUFFER:3,
    invalidateFramebuffer(buffer,slots){calls.push([target,buffer,...slots])}}
  const renderer={getContext:()=>gl,autoClear:true,autoClearDepth:true,
    getRenderTarget:()=>target,setRenderTarget(next,face,level){
      assert.equal(this,renderer)
      target=next
      return [face,level]
    }}
  prepareRenderer(scene,renderer,shadow)
  const map=shadow.map={depthBuffer:true}
  renderer.setRenderTarget(map)
  renderer.setRenderTarget(map)
  scene.onAfterRender()
  assert.deepEqual(calls,[])
  assert.deepEqual(renderer.setRenderTarget(null,1,2),[1,2])
  scene.onAfterRender()
  assert.deepEqual(calls,[[map,3,2],[null,3,1]])
  map.depthTexture={}
  renderer.setRenderTarget(map)
  renderer.setRenderTarget({depthBuffer:true})
  renderer.setRenderTarget(null)
  renderer.autoClearDepth=false
  scene.onAfterRender()
  assert.equal(calls.length,2)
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
