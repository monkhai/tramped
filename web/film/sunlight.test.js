import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {sunlight} from './sunlight.js'

function fixture(t){
  const scene=new T.Scene(),root=new T.Group(),hip=new T.Group(),room=new T.Vector2()
  const body=new T.Mesh(),hair=new T.Mesh(),frame=new T.Mesh()
  hair.material.transparent=true
  hip.position.y=1
  hip.add(body,hair)
  root.add(hip)
  scene.add(root,frame)
  const sun=sunlight({root,joints:{hip}},room)
  t.after(()=>sun.dispose())
  const athlete={...T.ShaderLib.standard,uniforms:{}}
  const court={fragmentShader:'// WINDOW_SHADOW',uniforms:{}}
  sun.athlete(athlete)
  sun.court(court)
  const initial={},before=new T.MeshBasicMaterial(),calls=[]
  scene.overrideMaterial=before
  let target=initial,face=2,level=3
  const renderer={
    shadowMap:{enabled:true},autoClear:false,autoClearDepth:false,
    getRenderTarget:()=>target,getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>level,
    setRenderTarget(t,f=0,l=0){target=t;face=f;level=l},
    render(world,lens){
      assert.equal(world,scene)
      assert.ok(lens.isOrthographicCamera&&world.overrideMaterial.isMeshDepthMaterial)
      assert.ok(this.autoClear&&this.autoClearDepth&&!this.shadowMap.enabled)
      assert.deepEqual([body,hair,frame].map(m=>lens.layers.test(m.layers)),[true,false,false])
      assert.ok(body.layers.isEnabled(0))
      assert.equal(target.depthTexture.compareFunction,T.LessEqualCompare)
      calls.push(target.depthTexture)
      if(this.fail)throw Error('interrupted')
    }
  }
  function draw(x,y,z=0){
    root.position.set(x,y-hip.position.y,z)
    scene.updateMatrixWorld()
    try{sun.render(renderer,scene)}
    finally{
      assert.equal(scene.overrideMaterial,before)
      assert.equal(target,initial)
      assert.deepEqual([face,level],[2,3])
      assert.deepEqual([renderer.autoClear,renderer.autoClearDepth,renderer.shadowMap.enabled],[false,false,true])
    }
  }
  return {sun,room,athlete,court,renderer,draw,calls}
}

test('The athlete and court share the west window openings and shadow map',t=>{
  const {athlete,court,room}=fixture(t)
  for(const key of ['sunAxis','sunMatrix','sunGrid','sunStrength'])
    assert.equal(court.uniforms[key],athlete.uniforms[key])
  assert.equal(court.uniforms.roomOrigin.value,room)
  assert.match(athlete.fragmentShader,/lightThroughGlass\(world,roomOrigin\.y\)/)
  assert.match(athlete.fragmentShader,/sun\.direction=mat3\(viewMatrix\)\*sunAxis/)
  assert.match(court.fragmentShader,/lightThroughGlass\(p,roomOrigin\.y\)/)
  assert.match(court.fragmentShader,/colour\*=lightOnMaple\(courtWorld\)/)
  for(const {fragmentShader:f} of [athlete,court]){
    assert.ok(f.includes('slope=-sunAxis.zy/sunAxis.x'))
    assert.ok(f.includes('distance=p.x+32.2075'))
    assert.ok(f.includes('vec2(p.z,p.y+height)+slope*distance'))
    assert.ok(f.includes('projected.x>6.5?8.6:4.78')&&f.includes('projected.x>6.5?4.:3.51'))
    assert.ok(f.includes('projected.x>6.5?9.:4.'))
  }
})

test('The gallery and clerestory rays meet the runner and jumper before reaching the floor',t=>{
  const {athlete,room,draw,calls}=fixture(t)
  const {sunAxis,sunMatrix,sunGrid,sunStrength}=athlete.uniforms
  const axis=sunAxis.value
  assert.ok(axis.distanceTo(new T.Vector3(-1,.18,.284).normalize())<1e-9)
  for(const [x,y,base] of [[-13,1,0],[0,2.5,TRAMPOLINE.height]]){
    room.y=base
    draw(x,y)
    assert.ok(sunStrength.value>0&&sunGrid.value.isDepthTexture)
    assert.equal(sunGrid.value,calls.at(-1))
    const hip=new T.Vector3(x,y,0),head=hip.clone().add(new T.Vector3(0,.72,0))
    const pane=head.clone().addScaledVector(axis,(-32.2075-x)/axis.x)
    const floor=head.clone().addScaledVector(axis,(-base-head.y)/axis.y)
    // Only the runner's upper body clears the lower sill.
    if(!base)assert.ok(pane.z>4.75&&pane.z<5.99&&pane.y>4.88&&pane.y-.72<4.78)
    else assert.ok(Math.abs(pane.z-9)<.65&&pane.y+base>8.7&&pane.y+base<11.69)
    const [centre,source,point,shadow]=[hip,pane,head,floor].map(p=>p.applyMatrix4(sunMatrix.value))
    assert.ok(Math.hypot(centre.x,centre.y)<1e-9&&point.y>centre.y)
    for(const q of [source,shadow])assert.ok(Math.hypot(q.x-point.x,q.y-point.y)<1e-9)
    assert.ok(source.z<point.z&&point.z<shadow.z)
  }
  assert.equal(calls.length,2)
})

test('Competition and dark stretches skip the solar pass and clear the previous exposure',t=>{
  const {draw,room,calls,athlete}=fixture(t)
  const {sunStrength}=athlete.uniforms
  for(const [venue,x,y,z] of [[1,-13,1,0],[0,0,1,0],[0,0,10,0],[0,0,3,6]]){
    room.set(0,TRAMPOLINE.height)
    draw(0,1)
    assert.ok(sunStrength.value>0)
    const count=calls.length
    room.set(venue,0)
    draw(x,y,z)
    assert.equal(calls.length,count)
    assert.equal(sunStrength.value,0)
  }
})

test('Unlit frames always bind a complete depth sampler, including after context loss',t=>{
  const {athlete,room,calls,draw,sun}=fixture(t)
  const {sunGrid,sunStrength}=athlete.uniforms
  const fallback=sunGrid.value
  assert.ok(fallback.isDepthTexture&&fallback.version>0)
  assert.equal(fallback.compareFunction,T.LessEqualCompare)
  assert.deepEqual([fallback.image.width,fallback.image.height],[1,1])
  room.x=1
  draw(0,3)
  assert.equal(calls.length,0)
  assert.equal(sunGrid.value,fallback)
  room.set(0,TRAMPOLINE.height)
  draw(0,3)
  assert.notEqual(sunGrid.value,fallback)
  sun.dispose()
  room.x=1
  draw(0,3)
  assert.equal(sunGrid.value,fallback)
  assert.equal(sunStrength.value,0)
})

test('An interrupted draw restores the shared renderer and disposal resets both receivers',t=>{
  const {sun,draw,renderer,athlete}=fixture(t)
  const {sunGrid,sunStrength}=athlete.uniforms
  draw(-13,1)
  renderer.fail=true
  assert.throws(()=>draw(-13,1),/interrupted/)
  assert.equal(sunStrength.value,0)
  renderer.fail=false
  draw(-13,1)
  assert.ok(sunStrength.value>0)
  sun.dispose()
  assert.equal(sunGrid.value.image.width,1)
  assert.equal(sunStrength.value,0)
  draw(-13,1)
  assert.ok(sunGrid.value.isDepthTexture&&sunStrength.value>0)
})
