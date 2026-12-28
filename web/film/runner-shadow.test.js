import test from 'node:test'
import assert from 'node:assert/strict'
import {ShaderChunk,ShaderLib,Texture,Vector3} from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {incline} from '../dmt/course.js'
import {castOnLane,footContact} from './runner-shadow.js'
import {gymLights,eventLights} from './banks.js'
import {court} from './floor.js'
import {training,championship} from './format.js'

function jointsOf(rig,arms){
  const nodes=rig.sides.flatMap(({ankle,toe})=>[ankle,toe])
  nodes.push(...rig.sides.map(side=>side.knee),rig.joints.hip,rig.joints.chest,rig.joints.head)
  if(arms)nodes.push(...rig.sides.flatMap(({elbow,wrist})=>[elbow,wrist]))
  return nodes
}

function receiver(rig,arms=false){
  const nodes=jointsOf(rig,arms)
  const joints=nodes.map(()=>new Vector3())
  const competition={value:0},shader={...ShaderLib.standard,uniforms:{}}
  footContact(shader,joints,competition)
  function pose(){
    nodes.forEach((node,i)=>joints[i].setFromMatrixPosition(node.matrixWorld))
    return shader.uniforms.runner.value
  }
  return {shader,pose,competition,joints}
}

function soleHeight(sock,n){
  const p=sock.geometry.attributes.position,m=sock.matrixWorld,point=new Vector3()
  let low=Infinity
  for(let i=0;i<p.count;i++)
    low=Math.min(low,point.fromBufferAttribute(p,i).applyMatrix4(m).dot(n))
  return low
}

test('the sole volumes follow the loaded knit through the roll and retain a real air gap',()=>{
  const rig=createAthlete({contactsOnly:true}),{pose}=receiver(rig)
  const socks=[]
  for(const {ankle} of rig.sides)ankle.traverse(o=>{
    if(o.material?.name==='Rib knit socks')socks.push(o)
  })
  assert.equal(socks.length,2)
  const normal=new Vector3()
  for(const slope of [0,incline]){
    normal.set(-Math.sin(slope),Math.cos(slope),0)
    rig.root.rotation.z=slope
    for(const pitch of [-90,-74.5,-65,-50.25,-30,-15.5,-4,0,1.5,8,23,35]){
      rig.root.position.set(-12.39,.94,.067)
      rig.applyPose({ankle:-pitch},true)
      const lift=.0375-soleHeight(socks[0],normal)
      rig.root.position.addScaledVector(normal,lift)
      rig.root.updateMatrixWorld(true)
      const points=pose()
      for(let i=0;i<2;i++){
        const low=Math.min(...points.slice(3*i,3*i+3).map(p=>normal.dot(p)-p.w))
        const actual=soleHeight(socks[i],normal)
        assert.ok(Math.abs(actual-.0375)<1e-8)
        assert.ok(Math.abs(low-actual)<.003,`pitch ${pitch} on ${slope} gave ${low-actual} m error`)
      }
    }
  }
})

test('the two feet, limbs and arms move in 3D without pose history or rig writes',()=>{
  const rig=createAthlete({contactsOnly:true})
  const basic=receiver(rig),full=receiver(rig,true)
  const shape={hip:108,knee:32,ankle:73,leanTwist:8,spread:26,shoulder:110,elbow:44}
  rig.applyPose(shape,true)
  const before=full.pose(),rest=before.map(p=>p.clone())
  assert.equal(before.length,26)
  assert.deepEqual(basic.pose(),rest.slice(0,18))
  const originals=full.joints.map(v=>v.clone())
  for(const [i,side] of rig.sides.entries()){
    const elbow=new Vector3().setFromMatrixPosition(side.elbow.matrixWorld)
    const wrist=new Vector3().setFromMatrixPosition(side.wrist.matrixWorld)
    assert.ok(elbow.distanceTo(before[19+4*i])<1e-12)
    assert.ok(elbow.lerp(wrist,1.33).distanceTo(before[21+4*i])<1e-12)
  }
  rig.root.rotation.set(.18,1.17,Math.PI-.25,'ZYX')
  rig.root.position.set(-18.75,.50975,-.435)
  rig.applyPose(shape,true)
  const posed=full.pose()
  assert.equal(posed,before)
  for(const [i,q] of rest.entries()){
    const expected=new Vector3(q.x,q.y,q.z).applyMatrix4(rig.root.matrixWorld)
    assert.ok(expected.distanceTo(posed[i])<1e-10)
    assert.equal(q.w,posed[i].w)
  }
  rig.root.rotation.set(0,0,0)
  rig.root.position.set(0,0,0)
  rig.applyPose(shape,true)
  assert.deepEqual(full.pose(),rest)
  assert.deepEqual(full.joints,originals)
})

test('pointed toes move continuously through shin alignment on sub-frame samples',()=>{
  const rig=createAthlete({contactsOnly:true}),{pose}=receiver(rig)
  let previous
  for(let k=-100;k<=100;k++){
    rig.applyPose({ankle:73+k*.025},true)
    const feet=pose().slice(0,6)
    if(previous)for(const [i,q] of feet.entries())assert.ok(previous[i].distanceTo(q)<.0003)
    previous=feet.map(p=>new Vector3().copy(p))
  }
})

test('one shadow evaluation per light keeps the woven alpha and later hall hooks',()=>{
  const rig=createAthlete({contactsOnly:true})
  const {shader,competition}=receiver(rig,true)
  const {vertexShader:v,fragmentShader:f}=shader
  assert.equal(shader.uniforms.runnerCompetition,competition)
  competition.value=1
  assert.equal(shader.uniforms.runnerCompetition.value,1)
  assert.match(v,/runnerShade\(\(modelMatrix\*vec4\(transformed,1\.\)\)/)
  assert.match(v,/directionalLights\[0\]\.direction\*mat3\(viewMatrix\)/)
  assert.match(v,/directionalLights\[1\]\.direction\*mat3\(viewMatrix\)/)
  assert.match(f,/#define getShadow[^\n]+\s+#include <lights_fragment_begin>\s+#undef getShadow/)
  assert.match(f,/loss\.x=max\(loss\.x,runnerContact\(\)\)/)
  assert.match(f,/return min\(loss,vec3\(\.96,\.96,\.93\)\)/)
  assert.match(f,/#include <lights_fragment_end>\s+reflectedLight\.indirectDiffuse\*=/)
  assert.match(f,/#include <opaque_fragment>/)
  assert.doesNotMatch(f,/diffuseColor\.a\s*[*+\-\/]?=|gl_FragColor\s*=/)
  // The native chunk is expanded later, inside the two scoped macros.
  assert.match(ShaderChunk.lights_fragment_begin,/getDirectionalLightInfo\( directionalLight, directLight \)/)
  assert.match(ShaderChunk.lights_fragment_begin,/getShadow\( directionalShadowMap\[ i \]/)
})

// Exercise the same transmission hook as the live DMT floor, including
// construction before the rig is ready. No renderer or generated images.
function lane(event){
  const room=event?championship:training
  const banks=event?eventLights:gymLights
  const key=new Vector3(...banks.key.offset),rim=new Vector3(...banks.rim.offset)
  const competition={value:+event}
  let nodes
  const cast=castOnLane(()=>nodes,competition,key,rim)
  const floor=court(room,new Texture(),new Texture(),event?{floor:0x2672b8}:null,'dmt',cast)
  const rig=createAthlete({contactsOnly:true})
  nodes=jointsOf(rig,true)
  const shader={...ShaderLib.basic,uniforms:{}}
  if(event)floor.material.feltMap=new Texture()
  floor.material.onBeforeCompile(shader)
  function place(x,y,z){
    rig.root.position.set(x,y,z)
    rig.applyPose({hip:27,knee:32,ankle:12},true)
  }
  return {floor,room,place,key,rim,competition,shader}
}

test('the strip and floor narrow the same penumbra across each bank without increasing full coverage',()=>{
  const {shader}=receiver(createAthlete({contactsOnly:true}))
  const floor=lane(false).shader
  // Read the emitted gym and event apertures for the key, then the rim.
  function apertures(source){
    const body=source.match(/RunnerBanks runnerSources\([^{]+\{([^}]+)\}/)[1]
    return Array.from(body.matchAll(/vec2\(([\d.]+),([\d.]+)\)/g),([,x,y])=>[+x,+y])
  }
  const banks=apertures(shader.vertexShader)
  assert.deepEqual(apertures(shader.fragmentShader),banks)
  assert.deepEqual(apertures(floor.vertexShader),banks)
  assert.match(floor.vertexShader,/1\.-min\(vec3\(\.93\),blocked\)/)

  // Evaluate runnerCast at the centre of a 30 cm projected torso link.
  // Its nonzero span keeps the unfiltered contact limit well defined.
  const original=[[.252,.202],[.216,.151],[.288,.195],[.275,.194]]
  const radius=.127,span=.30**2
  function footprint([x,y],gap,filter){
    const along=Math.hypot(radius,filter,x*gap),across=Math.hypot(radius,filter,y*gap)
    const area=Math.min(1,radius*radius/(along*across))
    const extent=span/(span+filter**2+(x*gap)**2+(y*gap)**2)
    return {along,across,coverage:Math.sqrt(area*(area+(1-area)*extent))}
  }
  assert.equal(banks.length,original.length)
  for(const [i,bank] of banks.entries()){
    const before=footprint(original[i],1,.06),after=footprint(bank,1,.06)
    assert.equal(after.along,before.along)
    assert.ok(Math.abs(bank[1]/original[i][1]-.54)<1e-6)
    assert.ok(after.across<before.across)
    assert.ok(after.coverage>before.coverage&&after.coverage<1)
    assert.deepEqual(footprint(bank,0,.06),footprint(original[i],0,.06))
    assert.equal(footprint(bank,0,0).coverage,1)
  }
})

test('a live DMT stride lights the floor outside both runway edges on the same draw',()=>{
  const {place,shader,key,rim,competition}=lane(false)
  const u=shader.uniforms
  assert.equal(u.runnerCompetition,competition)
  assert.equal(u.runnerKey.value,key)
  assert.equal(u.runnerRim.value,rim)
  const hip=new Vector3(-12.623,.957,-.005)
  place(hip.x,hip.y,hip.z)
  // The window can be uploaded before the pose uniforms or vice versa.
  const bounds=u.runnerWindow.value.clone()
  const pose=u.runner.value
  assert.ok(hip.distanceTo(pose[6])<1e-10)
  const project=light=>hip.clone().addScaledVector(light,-hip.y/light.y)
  const a=project(key),b=project(rim)
  assert.ok(Math.abs(a.z+1.175)<.001&&Math.abs(b.z-.554)<.001)
  assert.ok(a.z<-.4975&&b.z>.4975)
  assert.ok(Math.abs(bounds.x-.5*(a.x+b.x))<1e-10)
  assert.ok(Math.abs(bounds.y-.5*(a.z+b.z))<1e-10)
  for(const p of [a,b]){
    assert.ok(Math.abs(p.x-bounds.x)<.8*bounds.z)
    assert.ok(Math.abs(p.z-bounds.y)<.8*bounds.w)
  }
  place(hip.x+.00375,hip.y,hip.z)
  assert.equal(u.runner.value,pose)
  assert.ok(Math.abs(pose[6].x-hip.x-.00375)<1e-10)
  assert.ok(Math.abs(u.runnerWindow.value.x-bounds.x-.00375)<1e-10)
  assert.match(shader.vertexShader,/runnerSources\(normalize\(runnerKey\),normalize\(runnerRim\)\)/)
  assert.match(shader.fragmentShader,/colour\*=runnerFloorLight;[\s\S]*return mix\(colour,highlight,/)
  assert.doesNotMatch(shader.fragmentShader,/runnerCast\(|runnerSoles\(|directionalShadowMap/)
})

test('the moving grid stays inside the room and preserves the court UVs in both venues',()=>{
  for(const event of [false,true]){
    const {floor,place,room,shader,key,rim}=lane(event)
    const {half,near,rear}=room
    const {position,uv}=floor.geometry.attributes
    const stride=floor.geometry.parameters.widthSegments+1
    assert.ok(position.count<9000)
    assert.equal(floor.children.length,0)
    if(event)assert.match(shader.fragmentShader,/carpet\(indirect,p\);[\s\S]*diffuseColor.rgb\*=runnerFloorLight;/)
    assert.match(shader.vertexShader,/vMapUv=\(mapTransform\*vec3\(uv\+shift\*metric,1\.\)\).xy;/)
    for(const [x,h] of [[-19.65,.94],[-12.623,.957],[1.75,4.8],[5.25,3.6],[7.4,1.19]]){
      place(x,h,0)
      const w=shader.uniforms.runnerWindow.value
      const axis=(u,centre,radius)=>Math.abs(u)<5.05?centre+u*.2*radius:u
      assert.ok(w.x-w.z>-half&&w.x+w.z<half)
      assert.ok(w.y-w.w>-rear&&w.y+w.w<near)
      for(const light of [key,rim]){
        assert.ok(Math.abs(x-h*light.x/light.y-w.x)<.81*w.z)
        assert.ok(Math.abs(-h*light.z/light.y-w.y)<.81*w.w)
      }
      let lastX=-Infinity,lastZ=-Infinity
      for(let i=0;i<stride;i++){
        const j=i*stride
        const u=position.getX(i),v=position.getZ(j)+(near-rear)*.5
        const px=axis(u,w.x,w.z),pz=axis(v,w.y,w.w)
        assert.ok(px>lastX&&pz>lastZ)
        assert.ok(Math.abs(uv.getX(i)+(px-u)/(2*half)-(.5+px/(2*half)))<1e-6)
        assert.ok(Math.abs(uv.getY(j)-(pz-v)/(near+rear)-(near-pz)/(near+rear))<1e-6)
        assert.equal(position.getY(i),0)
        lastX=px;lastZ=pz
      }
      assert.equal(lastX,half)
      assert.equal(lastZ,near)
    }
  }
})
