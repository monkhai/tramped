import assert from 'node:assert/strict'
import test from 'node:test'
import {Box3,Group,Matrix4,OrthographicCamera,ShaderLib,Vector3} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {setPadColor} from '../../studies/trampoline/pads.js'
import {arenaById,championships} from '../arenas/catalog.js'
import {releaseGraphics} from '../arenas/field.js'
import {platformPad} from '../arenas/platforms.js'
import {eventFloor,layout} from './competition.js'
import {decks} from './decks.js'
import {dressHardware} from './hardware.js'
import {dressPads} from './padding.js'
import {equipmentView,spareTrampolines} from './spare-trampoline.js'
import {weaveBed} from './webbing.js'

function room(t,id,sport){
  const entry=eventFloor(arenaById(id)),plan=layout(entry,sport)
  const root=new Group()
  t.after(()=>releaseGraphics(root))
  decks(root,entry,plan)
  spareTrampolines(root,entry,plan)
  return {entry,plan,root}
}

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} expected ${b}`)

test('Spare beds use the live weave, frame pattern, hinge badges and event vinyl',t=>{
  const {entry,root}=room(t,'guimaraes-2014','trampoline')
  const model=createTrampoline()
  t.after(()=>model.dispose())
  dressHardware(model)
  dressPads(model)
  setPadColor(model.pads,entry.pad)
  weaveBed(model)
  const sheet=root.getObjectByName('Spare landing beds')
  const cover=root.getObjectByName('Spare frame covers')
  const frame=root.getObjectByName('Spare folding frames')
  for(const [a,b] of [[sheet,model.bed],[cover,model.pads],[frame,model.supports.children[0]]]){
    const key=b.material.customProgramCacheKey()
    assert.equal(a.material.customProgramCacheKey(),a===sheet?key+'-resting':key)
    assert.equal(a.material.roughness,b.material.roughness)
    assert.equal(a.material.metalness,b.material.metalness)
    for(const name of ['map','bumpMap'])if(b.material[name]){
      assert.notEqual(a.material[name],b.material[name])
      assert.deepEqual(a.material[name].image,b.material[name].image)
    }
  }
  assert.ok(sheet.material.transparent&&!sheet.material.depthWrite)
  const shader={...ShaderLib.standard,uniforms:{}}
  sheet.material.onBeforeCompile(shader)
  assert.match(shader.fragmentShader,/webSurface\(diffuseColor/)
  assert.match(shader.fragmentShader,/bedLighting\(vec3\(p.x/)
  assert.doesNotMatch(shader.fragmentShader,/bedPoints|bedContact/)
  const {position:p,normal,uv}=sheet.geometry.attributes
  assert.equal(sheet.geometry.index.count,6)
  for(let i=0;i<p.count;i++){
    near(p.getX(i),(uv.getX(i)-.5)*TRAMPOLINE.bedLength)
    near(p.getZ(i),(.5-uv.getY(i))*TRAMPOLINE.bedWidth)
    near(p.getY(i),0)
    near(normal.getY(i),1)
  }
  function badges({geometry:{attributes:{position,color,sew}}}){
    const print=[]
    for(let i=0;i<sew.count;i++)if(!sew.getY(i)){
      print.push(...new Vector3().fromBufferAttribute(position,i),...new Vector3().fromBufferAttribute(color,i))
    }
    return print
  }
  assert.deepEqual(badges(cover),badges(model.pads))
  assert.deepEqual(cover.geometry.attributes.color.array.slice(0,3),model.pads.geometry.attributes.color.array.slice(0,3))
  const size=geometry=>new Box3().setFromBufferAttribute(geometry.attributes.position).getSize(new Vector3())
  assert.ok(size(cover.geometry).distanceTo(size(model.pads.geometry))<.001)
  assert.ok(cover.geometry.index.count<model.pads.geometry.index.count/3)
})

for(const sport of ['trampoline','dmt'])test('Tokyo '+sport+' keeps each idle bed, its cushions and its stands together',t=>{
  const {root,plan}=room(t,'tokyo-2019',sport)
  const matrix=new Matrix4()
  function placed(mesh,i,x,y,z){
    mesh.getMatrixAt(i,matrix)
    near(matrix.elements[12],x)
    near(matrix.elements[13],y)
    near(matrix.elements[14],z)
    near(matrix.determinant(),1)
  }
  for(const name of ['Spare landing beds','Spare frame covers','Spare folding frames','Spare end cushions and wedges']){
    const mesh=root.getObjectByName(name)
    assert.ok(mesh.isInstancedMesh&&!mesh.castShadow)
    assert.equal(mesh.count,plan.beds.length)
    const y=name==='Spare end cushions and wedges'?0:TRAMPOLINE.height
    plan.beds.forEach(({x,z},i)=>placed(mesh,i,x,y,z))
  }
  const live=root.getObjectByName('Folding end platforms')
  const frames=root.getObjectByName('Spare folding end platforms')
  if(plan.mini)assert.equal(live,undefined)
  else{
    assert.equal(live.material,frames.material)
    assert.ok(frames.geometry.index.count<live.geometry.index.count/2)
    placed(live,0,-platformPad.x,0,0)
    placed(live,1,platformPad.x,0,0)
  }
  assert.equal(frames.count,2*plan.beds.length)
  for(const [i,{x,z}] of plan.beds.entries()){
    placed(frames,i*2,x-platformPad.x,0,z)
    placed(frames,i*2+1,x+platformPad.x,0,z)
  }
  // The print belongs to the fabric. No event can put a separate
  // billboard through the moving bed or mirror the end camera's text.
  const {material}=root.getObjectByName('Spare end cushions and wedges')
  assert.equal(root.children[0].material,material)
  const shader={...ShaderLib.standard,uniforms:{}}
  material.onBeforeCompile(shader)
  const print=shader.uniforms.deckLabel.value
  assert.ok(material.userData.shaderTextures.includes(print))
  assert.match(shader.fragmentShader,/texture2D\(deckLabel,logo\)/)
  const {data,width,height}=print.image
  // Read the italic print back in stencil coordinates. A slim gap must
  // separate each letter, and the four counters in R, A, P and D stay open.
  const ink=(x,y)=>data[Math.floor(height/2+(5.5-y)*width/85)*width+
    Math.floor((5+x+.2*(11-y))*width/85)]
  for(const x of [4,11,22,33,45,55,65])assert.equal(ink(x,5),255)
  for(const x of [9.5,19.6,31,43,53,62.7,73.5])assert.equal(ink(x,5),0)
  for(const x of [14.5,25.2,48,68])assert.equal(ink(x,4),0)
  assert.ok(data.slice(0,width).every(x=>!x))
  assert.ok(data.slice((height-1)*width).every(x=>!x))
})

test('All competitions share the same bounded set of spare meshes and release their stencil once',()=>{
  for(const raw of championships)for(const sport of ['trampoline','dmt']){
    const entry=eventFloor(raw),plan=layout(entry,sport),root=new Group()
    decks(root,entry,plan)
    spareTrampolines(root,entry,plan)
    const label=entry.id+' '+sport
    const instances=root.children.filter(o=>o.isInstancedMesh&&o.name.startsWith('Spare '))
    assert.equal(instances.length,5,label)
    let triangles=0
    for(const mesh of instances){
      const {geometry}=mesh
      triangles+=geometry.index.count/3*mesh.count
      assert.ok(mesh.instanceMatrix.array.every(Number.isFinite),label)
      assert.ok(geometry.attributes.position.array.every(Number.isFinite),label)
      assert.ok(geometry.index.array.every(i=>i<geometry.attributes.position.count),label)
    }
    assert.ok(triangles<80000,label+' '+triangles)
    let released=0
    const [print]=root.getObjectByName('Spare end cushions and wedges').material.userData.shaderTextures
    print.addEventListener('dispose',()=>released++)
    releaseGraphics(root)
    assert.equal(released,1,label)
  }
})

test('A camera change restores every frame and uploads matrices only when the visible set changes',t=>{
  const {root,plan}=room(t,'tokyo-2019','trampoline')
  root.position.y=-TRAMPOLINE.height
  const camera=new OrthographicCamera(-2.5,2.5,1.55,-1.55,.1,38)
  const view=equipmentView(root)
  const mesh=root.getObjectByName('Spare frame covers')
  const original=mesh.instanceMatrix.array.slice()
  const side=plan.beds.find(p=>p.x!==0)
  camera.position.set(side.x,0,15)
  view(camera)
  assert.equal(mesh.count,2)
  near(mesh.instanceMatrix.array[12],side.x)
  const version=mesh.instanceMatrix.version
  camera.position.y+=.2
  view(camera)
  assert.equal(mesh.instanceMatrix.version,version)
  camera.position.set(0,0,15)
  view(camera)
  assert.equal(mesh.count,1)
  near(mesh.instanceMatrix.array[12],0)
  camera.position.y=7
  view(camera)
  assert.equal(mesh.count,0)
  camera.position.y=0
  camera.zoom=.09
  camera.updateProjectionMatrix()
  view(camera)
  assert.equal(mesh.count,plan.beds.length)
  assert.deepEqual(mesh.instanceMatrix.array,original)
})
