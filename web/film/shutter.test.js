import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Group,PerspectiveCamera,HalfFloatType,RGBAFormat,Vector2,Vector3,Vector4} from 'three'
import {shutter,shutterTime} from './shutter.js'
import {sensor} from './sensor.js'

function fixture(){
  const camera=new PerspectiveCamera(45,16/9,.1,100)
  camera.position.z=10
  camera.updateMatrixWorld()
  const node=name=>[name,new Group()]
  const joints=Object.fromEntries(['hip','chest','neck','head'].map(node))
  const arm=()=>Object.fromEntries(['shoulder','elbow','wrist','hand','thigh','knee','ankle','toe'].map(node))
  const rig={joints,sides:[arm(),arm()]}
  const {uniforms,reset,sample}=shutter(rig)
  const markers=uniforms.landmarks.value
  const step=uniforms.cameraStep.value
  // Evaluate the vertex ray plus the fragment's reciprocal depth term
  // with the exact matrices supplied to the resolve.
  function pan(x,y,z){
    if(!step.x)return new Vector2()
    const at=eye=>{
      const ray=new Vector4(x*step.z,y*step.w,-1,1/z).applyMatrix4(eye)
      return new Vector2(ray.x/ray.w,ray.y/ray.w)
    }
    const then=at(uniforms.priorEye.value)
    if(step.y)then.lerp(at(uniforms.olderEye.value),step.y)
    return new Vector2((x-then.x)*960,(y-then.y)*540).multiplyScalar(step.x)
  }
  const bounds=uniforms.athleteBounds.value
  const source={}
  const frame=(time,x,options={},w=1920,h=1080)=>{
    joints.chest.position.x=x
    joints.chest.updateMatrixWorld()
    sample({time,view:0,source,speed:1,...options},camera,w,h)
  }
  function sharp(){
    for(const p of markers)assert.ok(p.z===0&&p.w===0)
    assert.equal(step.lengthSq(),0)
    assert.ok(bounds.x>bounds.z&&bounds.y>bounds.w)
  }
  return {frame,reset,rig,camera,markers,sharp,pan,bounds}
}

test('Shutter travel follows the actual playback clock and projected speed',()=>{
  const {camera,frame,markers,reset,sharp}=fixture()
  const pxPerMetre=540*camera.projectionMatrix.elements[5]/10
  const speed=8.4
  for(const rate of [1,.732026,.25])for(const dt of [.005,.01,rate/120]){
    reset()
    frame(.1,0,{speed:rate})
    sharp()
    frame(.1+dt,speed*dt,{speed:rate})
    assert.ok(Math.abs(markers[1].z-shutterTime*pxPerMetre*speed*rate)<1.e-9)
    for(const p of markers)assert.equal(p.w,0)
    const old=markers[1].clone()
    frame(.1+dt,speed*dt,{speed:rate})
    assert.deepEqual(old,markers[1])
  }
})

test('Accelerating limbs and camera pan agree at shared 60 and 120 Hz timestamps',()=>{
  for(const speed of [1,.25]){
    const a=fixture(),b=fixture()
    function pose(f,t){
      f.camera.position.x=6*t*t
      f.camera.updateMatrixWorld()
      f.rig.joints.chest.position.y=Math.sin(24*t)
      f.frame(t,10*t+36*t*t,{speed})
    }
    for(let i=0;i<=16;i++){
      const t=i*speed/120
      pose(b,t)
      if(i%2){
        pose(b,t) // Repainting the same tick must not age the history.
        continue
      }
      pose(a,t)
      const close=(x,y)=>assert.ok(Math.abs(x-y)<1.e-9,`${x} != ${y}`)
      for(const key of ['x','y','z','w'])close(a.markers[1][key],b.markers[1][key])
      for(const point of [[-1,-1,10],[.4,.56,17],[1,1,24]]){
        close(a.pan(...point).distanceTo(b.pan(...point)),0)
      }
      if(i){
        const pixels=540*a.camera.projectionMatrix.elements[5]/10
        close(a.markers[1].z,shutterTime*pixels*speed*(10+30*(2*t-speed/60)))
      }
    }
  }
})

test('Uneven intervals interpolate history, while a slow frame cannot drag the next pose',()=>{
  const {frame,markers,camera,sharp}=fixture()
  const scale=shutterTime*540*camera.projectionMatrix.elements[5]/10
  const speed=v=>assert.ok(Math.abs(markers[1].z-scale*v)<1.e-9)
  frame(0,0)
  frame(.012,.24)
  frame(.021,.30)
  speed((.30-20*(.021-1/60))*60)
  frame(.061,.34)
  speed(1)
  frame(.069,.42)
  speed(10)
  frame(.14,2)
  sharp()
  frame(.148,2.04)
  speed(5)
  frame(.148000001,3)
  sharp()
  frame(.156000001,3.04)
  speed(5)
})

test('The exterior search follows projected extremities and switches off at rest',()=>{
  const {rig,frame,bounds,markers,sharp,camera}=fixture()
  frame(0,0)
  sharp()
  const toe=rig.sides[1].toe
  toe.position.set(-1.2,.9,2)
  toe.updateMatrixWorld()
  frame(.01,0)
  const foot=markers.at(-1)
  const margin=.20*540*camera.projectionMatrix.elements[5]/8+4
  assert.ok(bounds.x<=foot.x-margin&&bounds.w>=foot.y+margin)
  assert.ok(bounds.z>=960+margin&&bounds.y<=540-margin)
  assert.ok((bounds.z-bounds.x)*(bounds.w-bounds.y)<1920*1080*.1)
  frame(.02,0)
  frame(.03,0)
  sharp()
})

test('A locked-on camera follows the athlete while the room moves behind',()=>{
  const {frame,camera,markers,pan}=fixture()
  frame(0,0)
  camera.position.x=.08
  camera.updateMatrixWorld()
  frame(.01,.08)
  assert.ok(Math.abs(markers[1].z)<1.e-8)
  assert.ok(markers[0].z<0)
  assert.ok(Math.abs(pan(0,0,10).x-markers[0].z)<1.e-7)
  assert.ok(Math.abs(pan(0,0,24).x/markers[0].z-10/24)<1.e-7)
})

test('the level follow lens adds no false shutter travel from its vertical offset',()=>{
  const {frame,camera,markers,pan}=fixture()
  camera.setViewOffset(16,9,0,2.25,16,9)
  for(let i=0;i<3;i++){
    camera.position.y=.04*i
    camera.updateMatrixWorld()
    frame(i/120,0)
    if(!i)continue
    assert.ok(Math.abs(pan(.2,-.4,10).y-markers[0].w)<1e-8)
    assert.ok(Math.abs(pan(.2,-.4,20).y-markers[0].w/2)<1e-8)
  }
})

test('A translating and tilting camera projects the runway and the stands at their own depths',()=>{
  const {frame,camera,pan}=fixture()
  const cameras=[]
  for(const [time,x,y,z] of [[0,0,0,10],[.012,.06,.01,10.09],[.022,.15,.04,10.21]]){
    camera.position.set(x,y,z)
    camera.lookAt(1.3*x,3*y,-.9*x)
    camera.updateMatrixWorld()
    cameras.push(camera.clone())
    frame(time,x)
  }
  const blend=(1/60-.010)/.012
  for(const x of [-.89,.03,.72])for(const y of [-.7,.43,.83])for(const z of [6.1,12,36]){
    const m=camera.projectionMatrix.elements
    const point=new Vector3(x*z/m[0],y*z/m[5],-z).applyMatrix4(camera.matrixWorld)
    const older=point.clone().project(cameras[0]),prior=point.clone().project(cameras[1])
    const p=prior.lerp(older,blend)
    const pixels=new Vector2((x-p.x)*960,(y-p.y)*540).multiplyScalar(shutterTime*60)
    assert.ok(pan(x,y,z).distanceTo(pixels)<1.e-8)
  }
})

test('Seek, pause, rate, camera, source and resize changes clear both history intervals',()=>{
  for(const next of [[.009,13],[1,11],[.02,9,{speed:0}],[.02,5,{view:1}],
    [.02,5,{zoom:2}],[.02,14,{source:{}}],[.02,11,{},1600,900],[.02,4,{speed:.5}]]){
    const {frame,sharp,markers,reset}=fixture()
    frame(0,0);frame(.01,.1)
    assert.ok(markers[1].z>0)
    frame(...next)
    sharp()
    const [t,x,options,w,h]=next
    frame(t+.004,x,options,w,h)
    sharp()
    reset()
    frame(.021,.7)
    sharp()
  }
})

test('Unsupported half-float MSAA keeps the direct path, including after a context change',()=>{
  const {rig,camera}=fixture()
  const output=sensor(rig)
  let floating=false,counts=[],target=null
  const gl={getInternalformatParameter:()=>counts}
  const calls=[]
  const renderer={
    extensions:{has:()=>floating},getContext:()=>gl,
    getDrawingBufferSize:s=>s.set(900,600),
    setRenderTarget:next=>{target=next},
    render(object){
      calls.push(target)
      if(!target&&object.material?.name==='Camera exposure'){
        assert.match(object.material.fragmentShader,/float disc=middle.a<roomAlpha\?0\.:/)
      }
    }
  }
  const render=()=>{
    output.prepare(renderer)
    output.draw(renderer,{},camera)
  }
  for(floating of [false,true]){
    render()
    assert.equal(output.active,false)
    assert.deepEqual(calls.splice(0),[null])
    output.dispose()
  }
  for(counts of [[4,2],[2]]){
    render()
    assert.equal(output.active,true)
    assert.equal(calls.length,2)
    const [image,screen]=calls.splice(0)
    assert.equal(image.width,900)
    assert.equal(image.height,600)
    assert.equal(image.samples,counts[0])
    assert.equal(image.texture.type,HalfFloatType)
    assert.equal(image.texture.format,RGBAFormat)
    assert.equal(screen,null)
    let released=false
    image.addEventListener('dispose',()=>{released=true})
    output.dispose()
    assert.ok(released)
    assert.equal(output.active,false)
  }
})
