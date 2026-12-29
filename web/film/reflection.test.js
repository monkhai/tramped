import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {setPadColor} from '../../studies/trampoline/pads.js'
import {displayRig} from '../visuals/rig.js'
import {track} from './camera.js'
import {doubleMini} from '../dmt/apparatus.js'
import {court} from './floor.js'
import {training} from './format.js'
import {dressHardware} from './hardware.js'
import {dressPads} from './padding.js'
import {castOnCourt} from './transmission.js'
import {createReflection,storageReflection} from './reflection.js'
import {storage} from './storage.js'

// Capture submissions only. The two private scenes exercise the actual
// projection matrices, draw buffers and cache without a WebGL context.
function capture(){
  const initial={cube:true},colour=new T.Color(.1,.2,.3),calls=[]
  let target=initial,face=2,level=3,alpha=.8
  const renderer={
    shadowMap:{enabled:true},autoClear:false,autoClearColor:true,autoClearDepth:false,
    getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>level,getRenderTarget:()=>target,
    getClearColor:c=>c.copy(colour),getClearAlpha:()=>alpha,
    setClearColor(c,a){colour.set(c);alpha=a},
    setRenderTarget(t,f=0,l=0){target=t;face=f;level=l},
    render(scene,camera){
      assert.ok(camera.isCamera)
      assert.equal(this.shadowMap.enabled,false)
      assert.ok(this.autoClear&&this.autoClearColor&&this.autoClearDepth)
      assert.equal(alpha,0)
      scene.updateMatrixWorld()
      for(const mesh of scene.children){
        assert.equal(mesh.frustumCulled,false)
        assert.ok(!mesh.material.transparent||mesh.material.forceSinglePass)
      }
      calls.push({target,meshes:scene.children})
      if(this.fail)throw Error('interrupted')
    }
  }
  function restored(){
    assert.equal(target,initial)
    assert.deepEqual([face,level,alpha],[2,3,.8])
    assert.ok(colour.equals(new T.Color(.1,.2,.3)))
    assert.equal(renderer.shadowMap.enabled,true)
    assert.deepEqual([renderer.autoClear,renderer.autoClearColor,renderer.autoClearDepth],[false,true,false])
  }
  return {renderer,calls,restored}
}

function fixture(t,athlete){
  const trampoline=createTrampoline()
  dressHardware(trampoline)
  dressPads(trampoline)
  trampoline.root.updateMatrixWorld()
  const rig=displayRig(athlete)
  rig.root.position.y=1
  rig.root.updateMatrixWorld(true)
  const camera=new T.PerspectiveCamera(37,16/9,.1,115)
  track(camera,{x:0,airY:1},0,1,false)
  const mirror=createReflection(trampoline,rig)
  const cast=castOnCourt(trampoline.bed,new T.Vector3(2.6,5.4,6.6),new T.Vector3(-5,6,-3.5))
  cast.bind([new T.Vector4(),new T.Vector4()])
  const floor=court(training,new T.Texture(),new T.Texture(),null,'trampoline',cast,mirror)
  const shader={...T.ShaderLib.basic,uniforms:{}}
  floor.material.onBeforeCompile(shader)
  t.after(()=>{
    mirror.dispose()
    trampoline.dispose()
    floor.material.dispose()
    floor.geometry.dispose()
  })
  const {renderer,calls,restored}=capture()
  function submit(){
    calls.length=0
    try{mirror.render(renderer,camera)}
    finally{restored()}
    return calls.slice()
  }
  return {trampoline,rig,camera,mirror,shader,renderer,submit}
}

for(const sport of ['trampoline','dmt']){
  test(sport+' · the stored mats occlude the reflected wall and stay planted through camera changes',t=>{
    const source=storage(readFileSync(new URL('./assets/storage.bin',import.meta.url)))
    const base=sport==='trampoline'?-TRAMPOLINE.height:0
    const storageMirror=storageReflection(source,base)
    const floor=court(training,new T.Texture(),new T.Texture(),null,sport,null,storageMirror)
    const shader={...T.ShaderLib.basic,uniforms:{}}
    floor.material.onBeforeCompile(shader)
    const {storedMap,storedArea}=shader.uniforms
    assert.equal(storedMap.value,null)
    assert.doesNotMatch(shader.fragmentShader,/REFLECT_STORAGE/)
    assert.ok(shader.fragmentShader.indexOf('vec4 gear=textureLod')<
      shader.fragmentShader.indexOf('REFLECT_HARDWARE'))
    const {renderer,calls,restored}=capture()
    const view=new T.PerspectiveCamera(42,16/9,.1,115)
    view.position.set(-3,4+base,11)
    view.lookAt(0,base,-7)
    const submit=()=>{storageMirror.render(renderer,view);restored()}
    t.after(()=>{
      storageMirror.dispose()
      source.geometry.dispose();source.material.dispose()
      floor.geometry.dispose();floor.material.dispose()
    })
    submit()
    const [{target,meshes:[copy]}]=calls
    assert.equal(copy.geometry,source.geometry)
    assert.equal(storedMap.value,target.texture)
    assert.ok(target.texture.generateMipmaps)
    const p=new T.Vector3(),pixel=new T.Vector3(),hit=new T.Vector3()
    const project=copy.material.uniforms.floorProjection.value
    const uv=storedArea.value,vertices=copy.geometry.getAttribute('position')
    for(let i=0;i<vertices.count;i+=73){
      p.fromBufferAttribute(vertices,i)
      pixel.copy(p).applyMatrix4(project)
      assert.ok(Math.abs(pixel.x)<1&&Math.abs(pixel.y)<1)
      hit.set(((pixel.x+1)/2-uv.z)/uv.x,base,((pixel.y+1)/2-uv.w)/uv.y)
      p.y=base-p.y
      const sight=view.position.clone().sub(p)
      const expected=p.addScaledVector(sight,(base-p.y)/sight.y)
      assert.ok(hit.distanceTo(expected)<1e-9)
    }
    view.lookAt(2,base,-4)
    submit()
    assert.equal(calls.length,1,'reuse when the tripod only pans')
    view.position.x+=.25
    submit()
    assert.equal(calls.length,2)
    view.position.x+=.25
    view.lookAt(0,24,4)
    submit()
    assert.equal(calls.length,2,'skip a view that sees no floor')
    view.lookAt(2,base,-4)
    submit()
    assert.equal(calls.length,3)
    storageMirror.dispose()
    assert.equal(storedMap.value,null)
    renderer.fail=true
    assert.throws(submit,/interrupted/)
    restored()
    renderer.fail=false
    submit()
    assert.equal(calls.length,5)
    assert.equal(storedMap.value,target.texture)
  })
}

test('The low runway angle reflects the moving athlete and sloping bed with the rigid equipment',t=>{
  const room=new T.Group(),course=new T.Group()
  course.name='Double Mini course'
  const props=storage(readFileSync(new URL('./assets/storage.bin',import.meta.url)))
  const mirror=storageReflection(props,0,true),rig=displayRig('male')
  room.add(course,props,rig.root)
  const materials={label:null}
  for(const key of ['pad','piping','aluminium','steel','rubber','cord','webbing'])
    materials[key]=new T.MeshStandardMaterial()
  const deform=doubleMini(course,materials)
  deform({phase:'ready'})
  const {renderer,calls,restored}=capture()
  const camera=new T.PerspectiveCamera(34,16/9,.1,115)
  camera.position.set(-2,2,5)
  camera.lookAt(1,.5,0)
  const draw=()=>{mirror.render(renderer,camera,rig);restored()}
  rig.root.position.y=1.8
  draw()
  draw()
  assert.equal(calls.length,1)
  const [gear,frame,moving]=calls[0].meshes
  assert.equal(gear.geometry,props.geometry)
  for(const mesh of [frame,moving]){
    const {index,attributes}=mesh.geometry
    assert.ok(index.count>0)
    assert.ok(index.array.every(i=>i<attributes.position.count))
    assert.ok(attributes.position.array.every(Number.isFinite))
  }
  const points=moving.geometry.attributes.position
  const first=points.array.slice()
  rig.root.position.x=.23
  draw()
  assert.equal(calls.length,2)
  assert.deepEqual(points.array,first,'a stride translation moves the model matrix')
  const heights=Float64Array.from({length:40},(_,i)=>-.22*Math.exp(-.4*(i%10-3.5)**2-.4*(Math.floor(i/10)-1)**2))
  deform({phase:'bed',surface:{columns:10,rows:4,heights},plant:1.1})
  draw()
  assert.equal(calls.length,3)
  assert.ok(points.array.some((v,i)=>i%3===1&&v<first[i]-.1))
  mirror.dispose()
  draw()
  assert.equal(calls.length,4)
  t.after(()=>mirror.dispose())
})

test('Reflected points meet the floor at the mirror angle and stay fixed through a pan',t=>{
  const {camera,shader,submit,rig}=fixture(t,'male')
  const {mirrorFrameArea,mirrorMotionArea,mirrorReady}=shader.uniforms
  assert.equal(mirrorReady.value,0)
  assert.match(shader.fragmentShader,/highlight=reflectedApparatus\(highlight,p,reflected,incident,grade\);/)
  assert.match(shader.fragmentShader,/diffuseColor.rgb\*=transmission;/)
  assert.doesNotMatch(shader.fragmentShader,/REFLECT_HARDWARE/)
  const {height,footX,footZ}=TRAMPOLINE
  const point=new T.Vector3(),fromFloor=new T.Vector3(),normal=new T.Vector3(0,1,0)
  for(const angle of [0,.55,-.55]){
    track(camera,{x:0,airY:1},angle,1,false)
    const [frame,motion]=submit()
    assert.equal(mirrorReady.value,1)
    for(const [layer,area,y] of [[frame,mirrorFrameArea.value,.1],[motion,mirrorMotionArea.value,8.7]]){
      const project=layer.meshes[0].material.uniforms.floorProjection.value
      for(const x of [-footX,footX])for(const z of [-footZ,footZ])for(const h of [-height,y]){
        const source=point.set(x,h,z)
        const q=source.clone().applyMatrix4(project)
        assert.ok(Math.abs(q.x)<1&&Math.abs(q.y)<1)
        fromFloor.set(((q.x+1)/2-area.z)/area.x,-height,((q.y+1)/2-area.w)/area.y)
        if(h===-height)assert.ok(fromFloor.distanceTo(source)<1e-10)
        else{
          const reflected=fromFloor.clone().sub(camera.position).normalize().reflect(normal)
          assert.ok(reflected.distanceTo(source.clone().sub(fromFloor).normalize())<1e-10)
        }
      }
    }
    track(camera,{x:1.3,airY:6.2},angle,1,false)
    rig.root.position.x+=.13
    rig.root.updateMatrixWorld(true)
    assert.equal(submit().length,0)
    track(camera,{x:.3,airY:1.2},angle,1,false)
    const visible=submit()
    assert.equal(visible.length,1)
    assert.equal(visible[0].target,motion.target)
    track(camera,{x:1.2,airY:1.1},angle,1,false)
    assert.equal(submit().length,0)
  }
})

test('The fitted body and compressed bed share one live draw and the actual vinyl dye invalidates only the frame',t=>{
  const {trampoline,rig,submit}=fixture(t,'female')
  const {bed,pads}=trampoline
  const original=pads.geometry.attributes.color
  const [frame,motion]=submit()
  assert.equal(frame.meshes.length,3)
  assert.equal(motion.meshes.length,1)
  const proxy=motion.meshes[0],g=proxy.geometry
  assert.ok(g.index.count/3<6000)
  assert.ok(g.attributes.position.count<3000)
  assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
  assert.ok(frame.meshes.every(m=>m.material.vertexColors))
  const copy=frame.meshes.find(m=>m.geometry===pads.geometry)
  assert.equal(copy.geometry.attributes.color,original)
  const colour=new T.Color('#bf5533')
  setPadColor(pads,colour)
  const [repaint]=submit()
  assert.equal(repaint.target,frame.target)
  assert.ok(Math.abs(original.getX(0)-colour.r)<1.e-6)
  assert.equal(submit().length,0)
  const was=g.attributes.position.array.slice()
  trampoline.setDeflection(.79,0)
  const version=bed.geometry.attributes.position.version
  assert.equal(submit()[0].target,motion.target)
  assert.equal(version,bed.geometry.attributes.position.version)
  assert.ok(g.attributes.position.array.some((v,i)=>v!==was[i]&&Math.abs(v+.79)<.001))
  const moved=g.attributes.position.array.slice()
  rig.applyPose({hip:135,knee:110,shoulder:82})
  rig.root.updateMatrixWorld(true)
  assert.equal(submit()[0].target,motion.target)
  assert.ok(moved.some((v,i)=>g.attributes.position.array[i]!==v))
  const before=g.attributes.position.version
  rig.root.rotation.z=1.49
  rig.root.updateMatrixWorld(true)
  assert.equal(submit()[0].target,motion.target)
  assert.equal(g.attributes.position.version,before,'rotation only needs the part transforms')
  assert.equal(submit().length,0)
  // A temporary pose correction can swap in a different draw buffer with
  // the same version number, then restore the measuring geometry.
  const torso=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const source=torso.geometry
  const next=source.attributes.position.clone()
  for(let i=0;i<next.count;i++)next.setX(i,next.getX(i)+.015)
  next.version=source.attributes.position.version
  const prior=g.attributes.position.array.slice()
  torso.geometry=new T.BufferGeometry().setAttribute('position',next)
  assert.equal(submit()[0].target,motion.target)
  assert.ok(g.attributes.position.array.some((v,i)=>Math.abs(v-prior[i]-.015)<1e-6))
  torso.geometry=source
  assert.equal(submit()[0].target,motion.target)
  assert.deepEqual(g.attributes.position.array,prior)
})

test('Disposal releases private resources, preserves shared geometry and refreshes the same shader on restore',t=>{
  const {mirror,shader,renderer,submit}=fixture(t,'male')
  const [frame,motion]=submit()
  const released=new Set()
  for(const obj of [frame.target,motion.target,motion.meshes[0].geometry,...frame.meshes.map(m=>m.geometry)])
    obj.addEventListener('dispose',()=>released.add(obj))
  const {mirrorFrame,mirrorMotion,mirrorReady}=shader.uniforms
  assert.equal(mirrorFrame.value,frame.target.texture)
  assert.equal(mirrorMotion.value,motion.target.texture)
  mirror.dispose()
  assert.equal(mirrorReady.value,0)
  assert.equal(mirrorFrame.value,null)
  assert.equal(mirrorMotion.value,null)
  assert.deepEqual(released,new Set([frame.target,motion.target,motion.meshes[0].geometry]))
  renderer.fail=true
  assert.throws(submit,/interrupted/)
  assert.equal(mirrorReady.value,0)
  renderer.fail=false
  assert.equal(submit().length,2)
  assert.equal(mirrorReady.value,1)
  assert.equal(mirrorFrame.value,frame.target.texture)
  assert.equal(mirrorMotion.value,motion.target.texture)
})
