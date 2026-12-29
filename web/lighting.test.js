import test from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {DataUtils,Mesh,Scene,PerspectiveCamera,Texture,Vector3} from 'three'
import {displayRig} from './visuals/rig.js'
import {shadeAthlete} from './visuals/shading.js'
import {dressHair} from './film/groom.js'
import {radiance} from './visuals/radiance.js'
import {splitLighting} from './film/irradiance.js'
import {lens} from './visuals/lens.js'
import {measure} from './anatomy.js'
import {names,stillPose} from './visuals/stills.js'

const asset=name=>readFileSync(new URL('./visuals/'+name+'.bin',import.meta.url))
for(const athlete of ['male','female']){
  test(athlete+' keeps the blank head and preserves pivots, support and inertia',()=>{
    const rig=displayRig(athlete)
    shadeAthlete(rig,asset(rig.female?'female-shading':'shading'),new Texture(),new Texture())
    const head=rig.joints.neck.getObjectByName('Featureless study head')
    const poses=Object.keys(names).map(stillPose)
    const sample=pose=>{
      rig.applyPose(pose)
      rig.root.updateMatrixWorld(true)
      return {...measure(rig),head:rig.joints.head.matrixWorld.clone()}
    }
    const states=poses.map(sample)
    const g=head.geometry
    const unmodified=g.attributes.position.array.slice()
    dressHair(rig)
    assert.equal(head.material.map,null)
    assert.equal(head.geometry,g)
    assert.deepEqual(g.attributes.position.array,unmodified)
    assert.ok(!g.attributes.lid&&!g.attributes.profile&&!g.attributes.jaw)
    assert.deepEqual(poses.map(sample),states)
    const {position,normal}=g.attributes
    for(const attr of ['color','shadeA','shadeB','shadeC','normal']){
      const channel=g.attributes[attr]
      assert.equal(channel.count,position.count)
      assert.ok(channel.array.some(v=>v!==0))
    }
    assert.ok(g.index.array.every(v=>v<position.count))
    g.computeBoundingBox()
    const {min,max}=g.boundingBox
    assert.ok(max.x>.115&&max.x<.124&&min.x>-.105)
    assert.ok(max.y<.28&&min.y>0&&max.z<.096&&min.z>-.096)
    const axis=new Vector3()
    for(let i=0;i<position.count;i++){
      assert.ok(Number.isFinite(axis.fromBufferAttribute(normal,i).lengthSq()))
    }
  })
}

test('portable light probe has distinct, continuous gym and arena lobes without WebGPU',async()=>{
  const {probes:rooms}=splitLighting(readFileSync(new URL('./film/assets/lighting.bin',import.meta.url)))
  assert.ok(rooms.every(room=>room.length===128*64*4))
  const {pixels,size}=await radiance(null,rooms)
  assert.ok(pixels instanceof Uint16Array)
  const side=size+2
  assert.equal(pixels.length,rooms.length*side*side*3*4)
  function sample(room,lobe,x,y){
    const offset=((room*side+y)*3*side+lobe*side+x)*4
    return Array.from(pixels.subarray(offset,offset+3),DataUtils.fromHalfFloat)
  }
  for(let i=3;i<pixels.length;i+=4)assert.equal(pixels[i],0x3c00)
  // Both halves of an octahedron edge meet at the same direction. The
  // near and far taps should agree after bilinear filtering at the fold.
  for(let room=0;room<rooms.length;room++)for(let i=1;i<=size;i++){
    for(const k of [0,size])for(const swap of [false,true]){
      const edge=j=>{
        const rgb=d=>swap?sample(room,2,j,k+d):sample(room,2,k+d,j)
        return (rgb(0)[1]+rgb(1)[1])/2
      }
      assert.equal(edge(i),edge(side-1-i))
    }
  }
  const down=room=>sample(room,2,size/2,1)
  assert.ok(down(0)[0]>down(0)[2],'wood reflects warm light')
  assert.ok(down(1)[2]>down(1)[0],'competition floor reflects cool light')
  assert.notDeepEqual(sample(1,0,16,27),sample(1,2,16,27))
  // A broad convolution of the pitch-black rafters should not create
  // more contrast than a sharp, polished reflection of the strip lights.
  function range(room,lobe){
    const values=[]
    for(let i=1;i<=size;i++)for(let j=1;j<=size;j++)values.push(sample(room,lobe,i,j)[1])
    assert.ok(values.every(v=>v>=0&&Number.isFinite(v)))
    return Math.max(...values)-Math.min(...values)
  }
  const peaks=rooms.map((_,room)=>range(room,0))
  for(const room of rooms.keys())assert.ok(peaks[room]>range(room,2)*1.3)
  assert.equal(new Set(peaks).size,rooms.length,'each room has its own specular response')
})

test('a browser that declines the adapter still gets all lighting data',async()=>{
  const fallback=await radiance({requestAdapter:async()=>null})
  assert.deepEqual(fallback,await radiance(null))
})

test('a lost WebGPU device is disposed and an incomplete atlas never reaches the renderer',async t=>{
  let destroyed=false,warning
  const usage=globalThis.GPUBufferUsage
  globalThis.GPUBufferUsage={STORAGE:128,COPY_DST:8,COPY_SRC:4,MAP_READ:1}
  t.after(()=>{
    if(usage)globalThis.GPUBufferUsage=usage
    else delete globalThis.GPUBufferUsage
  })
  t.mock.method(console,'warn',(_,error)=>{warning=error.message})
  const gpu={
    async requestAdapter(){
      return {async requestDevice(){
        return {
          lost:Promise.resolve({message:'GPU unavailable'}),
          pushErrorScope(){},
          createBuffer(){return {destroy(){}}},
          createShaderModule(){},
          queue:{writeBuffer(){}},
          createComputePipelineAsync(){return new Promise(()=>{})},
          destroy(){destroyed=true}
        }
      }}
    }
  }
  const result=await radiance(gpu)
  assert.equal(destroyed,true)
  assert.equal(warning,'GPU unavailable')
  assert.deepEqual(result,await radiance(null))
})

test('both courses preserve detail up to a full HD drawing buffer',()=>{
  const {scale}=lens()
  assert.equal(scale(1920,1080,2),1)
  assert.equal(scale(960,540,2),2)
  assert.equal(scale(1280,720,1),1)
  assert.equal(scale(3840,2160,1),.5)
})

test('the wide lens keeps the overhead reach, frame and platform feet in view',()=>{
  const view=lens(),point=new Vector3()
  for(const competition of [false,true])for(const aspect of [16/9,4/3,1,.7]){
    const camera=new PerspectiveCamera(37,aspect,.1,60)
    view.wide(camera,competition)
    camera.updateMatrixWorld()
    for(const sign of [-1,1]){
      const x=sign*(competition?4.45:2.65)
      for(const [u,y,z] of [[x,-1.15,1.32],[x,.12,-1.32],[sign*1.7,7.17+1.16,0]]){
        point.set(u,y,z).project(camera)
        assert.ok(Math.abs(point.x)<1&&point.y> -1&&point.y<.84)
      }
    }
  }
})

test('the far hall redraws on camera, venue, resolution and context changes',()=>{
  const probe=new Texture(),view=lens(probe),scene=new Scene(),camera=new PerspectiveCamera()
  const far=new Mesh(),near=new Mesh(),frames=[]
  scene.add(far,near)
  let target,hall,width=800,flushes=0
  const renderer={
    domElement:new EventTarget(),
    shadowMap:{enabled:true},
    getContext:()=>({flush(){flushes++}}),
    getDrawingBufferSize:v=>v.set(width,600),
    setRenderTarget(next){
      if(next)hall=next
      target=next
    },
    render(scene,camera){
      assert.equal(camera.layers.test(far.layers),!!target)
      assert.equal(camera.layers.test(near.layers),!target)
      assert.equal(this.shadowMap.enabled,!target)
      if(!target)assert.ok(scene.background.isTexture)
      frames.push(target?'hall':'game')
    }
  }
  function frame(change){
    frames.length=0
    change()
    view.draw(renderer,scene,camera)
    assert.equal(target,null)
    assert.equal(scene.background,null)
    assert.deepEqual(frames,['hall','game'])
  }
  frame(()=>view.background(far))
  near.position.y=4
  view.prepare(renderer,scene,camera)
  assert.equal(flushes,0)
  view.draw(renderer,scene,camera)
  assert.deepEqual(frames,['hall','game','game'])
  frame(()=>{
    camera.position.y++
    view.prepare(renderer,scene,camera)
    assert.equal(flushes,1)
    assert.deepEqual(frames,['hall'])
    near.rotation.x=.65
  })
  // A camera correction during the fit supersedes the early pass.
  frames.length=0
  camera.position.x++
  view.prepare(renderer,scene,camera)
  camera.position.y++
  view.draw(renderer,scene,camera)
  assert.deepEqual(frames,['hall','hall','game'])
  assert.equal(flushes,2)
  frame(()=>{camera.zoom=1.5;camera.updateProjectionMatrix()})
  frame(()=>{width=780})
  frame(()=>view.background(far))
  frames.length=0
  const released=new Set()
  const resources=[hall,probe,far.geometry,near.material]
  for(const resource of resources)resource.addEventListener('dispose',()=>released.add(resource))
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'))
  assert.deepEqual(released,new Set(resources))
  assert.equal(near.parent,scene)
  assert.equal(far.parent,scene)
  view.prepare(renderer,scene,camera)
  view.draw(renderer,scene,camera)
  assert.deepEqual(frames,[])
  assert.equal(flushes,2)
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'))
  assert.deepEqual(frames,['hall','game'])
})
