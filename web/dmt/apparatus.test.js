import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Frustum,Matrix4,MeshBasicMaterial,Raycaster,Scene,Vector3} from 'three'
import {doubleMini} from './apparatus.js'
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
  const surface={columns:10,rows:4,heights:new Float64Array(40).fill(-.2)}
  for(const depth of [.2,0]){
    update(depth?{phase:'bed',surface,plant:.5}:{phase:'ready'})
    near(endpoint(hooks,24,1).distanceTo(pin),0)
    near(endpoint(cords,0,-1).distanceTo(eye),0)
    const hook=endpoint(hooks,24,-1)
    near(along(hook.x),bedLength/2)
    near(hook.z,-bedWidth/2*(1-.10*depth*.45))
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
