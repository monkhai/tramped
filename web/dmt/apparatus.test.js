import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Frustum,Matrix4,MeshBasicMaterial,Raycaster,Scene,Vector3} from 'three'
import {bodyMeter} from '../flight.js'
import {measure} from '../anatomy.js'
import {castRig} from '../visuals/rig.js'
import {Pass} from './pass.js'
import {replay} from './replay.js'
import {prepareCourse} from '../film/course-start.js'
import {apparatus,doubleMini} from './apparatus.js'
import {createCanvas} from '@napi-rs/canvas'
import {materials} from './materials.js'
import {dressDouble} from '../film/double.js'
import {along,bedLength,bedWidth,corner,end} from './course.js'

const near=(a,b,tolerance=.00001)=>assert.ok(Math.abs(a-b)<tolerance,a+' expected '+b)
function model(){
  // Use the production geometry without needing a canvas for its textures.
  const scene=new Scene(),m={label:null}
  for(const name of ['aluminium','steel','rubber','cord','pad','piping','webbing'])
    m[name]=new MeshBasicMaterial()
  const update=doubleMini(scene,m)
  update({phase:'ready'})
  scene.updateMatrixWorld()
  const root=scene.children[0]
  const material=key=>root.children.find(o=>o.material===m[key])
  return {root,update,pads:material('pad'),bed:material('webbing').geometry}
}

test('the rigid frame keeps shared vertices when batched by material',()=>{
  const {root,bed}=model()
  let vertices=0,corners=0
  for(const mesh of root.children){
    const g=mesh.geometry
    if(mesh.isInstancedMesh||g===bed)continue
    assert.ok(g.index)
    vertices+=g.attributes.position.count
    corners+=g.index.count
  }
  assert.ok(corners>0&&vertices<corners/3)
})

test('the desktop fasteners join the indexed rails without losing either metal batch',t=>{
  const previous=globalThis.document
  globalThis.document={createElement:()=>createCanvas(1,1)}
  t.after(()=>{
    if(previous===undefined)delete globalThis.document
    else globalThis.document=previous
  })
  const scene=new Scene(),kit=materials()
  const update=apparatus(scene,kit,{early:-4,late:-3},null,true)
  const frame=scene.getObjectByName('Double Mini Ultimate')
  const metals=[kit.aluminium,kit.steel].map(m=>frame.children.find(o=>!o.isInstancedMesh&&o.material===m))
  const count=metals.map(o=>o.geometry.index.count)
  const finish=dressDouble(scene)
  update({phase:'ready'})
  finish()
  for(const [i,mesh] of metals.entries()){
    const g=mesh.geometry
    assert.ok(g.index.count>count[i])
    assert.equal(g.attributes.position.count,g.attributes.normal.count)
    assert.ok(g.attributes.position.count<g.index.count)
  }
})

test('Ultimate frame, inclined covers and open ends fit the 350 × 190 cm footprint',()=>{
  const {root,pads}=model()
  const bounds=new Box3().setFromObject(root,true)
  near(bounds.max.x-bounds.min.x,3.50,.0001)
  near(bounds.max.z-bounds.min.z,1.90)
  near(bounds.min.y,0)
  const height=(x,z,up=false)=>new Raycaster(new Vector3(x,up?.25:1,z),
    new Vector3(0,up?1:-1,0)).intersectObject(pads)[0]?.point.y
  for(const side of [-1,1]){
    const z=side*.71
    near(height(2,z)-height(2,z,true),.032)
    near(height(2,z)-height(0,z),.25)
    near(height(corner/2,z)-height(0,z),.125)
    // Both covers are cut back at the inner corners, clear of the cables.
    for(const x of [bounds.min.x+.03,bounds.max.x-.03]){
      assert.equal(height(x,side*.5),undefined)
      assert.ok(height(x,side*.89)>.3)
    }
  }
  for(const x of [bounds.min.x+.025,bounds.max.x-.025]){
    const ray=new Raycaster(new Vector3(x,1,0),new Vector3(0,-1,0),0,.8)
    assert.equal(ray.intersectObject(root).length,0)
  }
})

test('the 292 cm sheet preserves the 285 cm scoring span along the incline',()=>{
  const {bed}=model()
  const {position:p,uv}=bed.attributes,n=bed.parameters.widthSegments
  near(along(p.getX(n))-along(p.getX(0)),2.92)
  near(p.getZ(p.count-1)-p.getZ(0),.92)
  near(p.getX(1),0)
  near(p.getX(n-1),end)
  near(p.getY(1),.45)
  near(p.getY(n-1),.70)
  for(let i=1;i<n;i++)near(uv.getX(i)*2.92-.035,along(p.getX(i)))
  near((uv.getX(n-1)-uv.getX(1))*2.92,2.85)
})

test('the runway view skips the moving sheet and hardware, with fresh bounds on contact and recovery',()=>{
  const {root,update,bed}=model()
  const moving=root.children.filter(m=>m.isInstancedMesh||m.geometry===bed)
  assert.equal(moving.length,4)
  const view=x=>new Frustum().setFromProjectionMatrix(new Matrix4().makeOrthographic(x-3,x+3,3,-3,-5,5))
  const approach=view(-16),landing=view(1)
  const surface={columns:10,rows:4,heights:new Float64Array(40).fill(-.2)}
  for(const state of [{phase:'bed',surface,plant:.5},{phase:'ready'}]){
    const previous=moving.map(m=>{
      assert.ok(m.frustumCulled)
      assert.ok(!approach.intersectsObject(m))
      return (m.isInstancedMesh?m:m.geometry).boundingSphere
    })
    update(state)
    for(const [i,m] of moving.entries()){
      assert.ok(landing.intersectsObject(m))
      assert.notEqual((m.isInstancedMesh?m:m.geometry).boundingSphere,previous[i])
    }
  }
})

test('preparing the example leaves the live bed, supports and recording intact',()=>{
  const meter=bodyMeter(),game=new Pass({},meter),frames=replay(game.settings,meter)
  const loaded=frames.filter(g=>g.phase==='bed')
  const original=loaded.map(g=>g.surface.heights.slice())
  const {root,bed,update}=model()
  const snapshot=()=>[
    ...['position','normal','color'].map(k=>bed.attributes[k].array.slice()),
    ...['Galvanized springs','Spring hooks','Elastic end cables'].map(name=>
      root.getObjectByName(name).instanceMatrix.array.slice())
  ]
  const baseline=snapshot()
  for(const who of ['male','female']){
    const rig=castRig(who)
    rig.applyPose(game.pose)
    const {center}=measure(rig,'center')
    const positions=rig.sides.map(s=>s.ankle.matrixWorld.clone())
    const used=[]
    prepareCourse(frames,rig,center,(g,patch)=>{
      used.push({g,patch})
      update(g,patch)
      if(g.depth>.1)assert.notDeepEqual(bed.attributes.position.array,baseline[0])
    })
    assert.equal(used[0].g,loaded[0])
    assert.equal(used[0].patch.strength,1)
    assert.ok(used.some(({g,patch})=>g.hullY<-.05&&patch?.level<0))
    assert.ok(used.some(({patch})=>patch?.strength>0&&patch.strength<1))
    const flat=used.find(({g})=>g.leg==='Dismount'&&g.flatStroke&&g.depth>0)
    assert.ok(flat?.patch?.strength>0&&flat.patch.strength<=1)
    near(flat.patch.level,flat.g.footLevel,.001)
    assert.ok(used.at(-1).g.matDent>0)
    update({phase:'ready'})
    assert.deepEqual(snapshot(),baseline)
    assert.deepEqual(rig.sides.map(s=>s.ankle.matrixWorld),positions)
    assert.deepEqual(loaded.map(g=>g.surface.heights),original)
    assert.equal(game.phase,'ready')
    assert.equal(game.total,0)
    assert.equal(game.inputs.length,0)
    prepareCourse(frames.slice(0,3),rig,center,()=>assert.fail('no incline contact'))
  }
})

test('the moving webbing keeps the same shading normals on impact and release',()=>{
  const {update,bed}=model()
  const heights=Float64Array.from({length:40},(_,i)=>
    -.28*Math.exp(-.4*(i%10-3.5)**2-.6*(Math.floor(i/10)-1)**2))
  const surface={columns:10,rows:4,heights}
  const {normal}=bed.attributes
  for(const state of [{phase:'bed',surface,plant:1.1},{phase:'ready'}]){
    const before=normal.version
    update(state)
    assert.ok(normal.version>before)
    const reference=bed.clone()
    reference.computeVertexNormals()
    const expected=reference.attributes.normal.array
    for(let i=0;i<expected.length;i++)near(normal.array[i],expected[i],1e-6)
    reference.dispose()
  }
})

test('98 springs, four reinforced corners and three end cable passes follow the bed and recover',()=>{
  const {root,update,bed}=model()
  const springs=root.getObjectByName('Galvanized springs')
  const hooks=root.getObjectByName('Spring hooks')
  const cords=root.getObjectByName('Elastic end cables')
  const matrix=new Matrix4()
  function endpoint(mesh,i,tip){
    mesh.getMatrixAt(i,matrix)
    return new Vector3(0,tip*.5,0).applyMatrix4(matrix)
  }
  const diameters=[]
  for(let i=0;i<springs.count;i++){
    springs.getMatrixAt(i,matrix)
    diameters.push(new Vector3().setFromMatrixColumn(matrix,0).length()*2)
  }
  assert.equal(diameters.filter(d=>Math.abs(d-.0285)<1e-6).length,98)
  assert.equal(diameters.filter(d=>Math.abs(d-.039)<1e-6).length,4)
  const {heightSegments:rows,widthSegments:cols}=bed.parameters
  const segments=rows+2
  assert.equal(cords.count,6*segments)
  const pin=endpoint(hooks,24,1),eye=endpoint(cords,0,-1)
  const surface={columns:10,rows:4,heights:new Float64Array(40)}
  for(const [depth,flatStroke] of [[.2,false],[.52,true],[0,false]]){
    surface.heights.fill(-depth)
    update(depth?{phase:'bed',surface,plant:flatStroke?2:.5,flatStroke}:{phase:'ready'})
    near(endpoint(hooks,24,1).distanceTo(pin),0)
    near(endpoint(cords,0,-1).distanceTo(eye),0)
    const hook=endpoint(hooks,24,-1)
    near(along(hook.x),bedLength/2)
    const draw=flatStroke?.65*.72:.10*.45
    near(hook.z,-bedWidth/2*(1-draw*depth))
    near(hook.distanceTo(new Vector3().fromBufferAttribute(bed.attributes.position,cols/2)),0)
    for(const column of [0,cols]){
      const index=(column?4:1)*segments+rows/2
      const mid=endpoint(cords,index,1)
      const sample=column+(cols+1)*rows/2
      near(mid.y,bed.attributes.position.getY(sample)-.005)
      near(mid.z,0)
      if(column)near(mid.y,.70-depth-.005)
    }
  }
})
