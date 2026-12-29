import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {Line3,Ray,ShaderLib,Texture,Vector3} from 'three'
import {measure} from '../anatomy.js'
import {displayRig} from '../visuals/rig.js'
import {shadeAthlete} from '../visuals/shading.js'
import {dressHair} from './groom.js'

// Each first-row vertex sits just beneath the corresponding meridian
// of the blank head. Check this in neck space, including the UV seam.
function checkRoots(head,hair){
  const p=head.geometry.attributes.position,h=hair.geometry.attributes.position
  const line=new Line3(),root=new Vector3(),near=new Vector3()
  for(let j=0;j<=96;j++){
    root.fromBufferAttribute(h,j)
    let gap=Infinity
    for(let i=j%96;i+96<p.count;i+=96){
      line.start.fromBufferAttribute(p,i)
      line.end.fromBufferAttribute(p,i+96)
      line.closestPointToPoint(root,true,near)
      gap=Math.min(gap,near.distanceTo(root))
    }
    assert.ok(gap>.002&&gap<.003,'root at column '+j+' misses scalp')
  }
  assert.ok(root.distanceTo(near.fromBufferAttribute(h,0))<1e-6)
}

// Probe the upper rim of each ear outwards, including both temples.
function rimRays(ear){
  const p=ear.geometry.attributes.position
  const side=Math.sign(p.getZ(0))
  return Array.from({length:25},(_,i)=>new Ray(
    new Vector3().fromBufferAttribute(p,22*48+i),new Vector3(0,0,side)))
}

function checkMesh(mesh,rays){
  const {attributes:g,index}=mesh.geometry
  for(const attr of Object.values(g)){
    assert.ok(attr.array.every(Number.isFinite))
    assert.equal(attr.count,g.position.count)
  }
  assert.ok(index.array.every(i=>i<g.position.count))
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),v=new Vector3(),out=new Vector3()
  for(let i=0;i<g.position.count;i++){
    a.fromBufferAttribute(g.position,i)
    assert.ok(a.y>.065,'hair extends onto shoulders')
    assert.ok(a.x<.08||a.y>.18,'hair covers the blank face')
    b.fromBufferAttribute(g.normal,i)
    c.fromBufferAttribute(g.lockDirection,i)
    assert.ok(b.cross(c).length()>.1,'strand has no usable tangent')
  }
  for(let i=0;i<index.count;i+=3){
    const j=index.getX(i),k=index.getX(i+1),l=index.getX(i+2)
    a.fromBufferAttribute(g.position,j)
    b.fromBufferAttribute(g.position,k)
    c.fromBufferAttribute(g.position,l)
    if(a.y<.2&&a.x>-.025&&a.x<.06){
      for(const ray of rays)assert.equal(ray.intersectTriangle(a,b,c,false,v),null,'covered ear')
    }
    out.fromBufferAttribute(g.normal,j).add(v.fromBufferAttribute(g.normal,k))
      .add(v.fromBufferAttribute(g.normal,l))
    assert.ok(b.sub(a).cross(c.sub(a)).dot(out)>0,'folded triangle '+i/3)
  }
}

function checkExport(mesh,female){
  // Mirror the exporter's clone and source hook. It discards material
  // defines and cuts the fragment just before lighting.
  const source=mesh.material,copy=source.clone()
  copy.transparent=false
  copy.onBeforeCompile=shader=>source.onBeforeCompile(shader)
  const shader={...ShaderLib.standard,uniforms:{}}
  copy.onBeforeCompile(shader)
  const end=shader.fragmentShader.indexOf('#include <lights_fragment_begin>')
  assert.ok(end>0)
  const surface=shader.fragmentShader.slice(0,end)
  for(const stage of [shader.vertexShader,surface]){
    assert.equal(stage.includes('#define GROOM_FINE'),mesh.name==='Hairline and flyaways')
    assert.equal(stage.includes('#define GROOM_SWEPT'),female)
  }
  if(source.transparent){
    assert.ok(copy.alphaMap?.isDataTexture)
    assert.match(surface,/diffuseColor\.a\*=trace\.y/)
  }
  assert.match(surface,/strandAxis=/)
  assert.match(surface,/roughnessFactor=mix/)
  assert.deepEqual(shader.uniforms,{})
  assert.ok(mesh.material.map.isDataTexture)
}

function checkFeathering({image:{width,height,data}}){
  // Mean coverage along the root strip, measured in mm from the
  // hairline. The outer hairs thin out before meeting the blank skin.
  function coverage(d){
    const row=Math.floor((d+12)*height/32)
    let sum=0
    for(let i=0;i<width;i++)sum+=data[2*(row*width+i)+1]
    return sum/(255*width)
  }
  assert.ok(coverage(-10)<.035)
  assert.ok(coverage(-6)>.01&&coverage(-6)<.2)
  assert.ok(coverage(0)>.2&&coverage(0)<.7)
  assert.equal(coverage(7),1)
}

for(const sex of ['male','female']){
  test(sex+' static groom leaves the shaded study head, ears and measurements intact',()=>{
    const rig=displayRig(sex),neck=rig.joints.neck
    const file=rig.female?'female-shading.bin':'shading.bin'
    shadeAthlete(rig,readFileSync(new URL('../visuals/'+file,import.meta.url)),new Texture(),new Texture())
    rig.root.updateMatrixWorld(true)
    const head=neck.getObjectByName('Featureless study head')
    const old=neck.getObjectByName(rig.female?'Competition bun':'Curls')
    const ears=neck.children.filter(m=>m.name==='Ear')
    assert.equal(ears.length,2)
    const original=[head,...ears,old].map(mesh=>({
      mesh,material:mesh.material,geometry:mesh.geometry,
      attributes:Object.entries(mesh.geometry.attributes).map(([key,a])=>[key,a.array.slice()])
    }))
    const before=measure(rig),count=neck.children.length
    const hair=dressHair(rig)
    assert.equal(dressHair(rig),hair)
    assert.equal(neck.children.length,count+1)
    assert.equal(hair.parent,neck)
    assert.equal(old.visible,false)
    assert.equal(head.material.map,null)
    for(const {mesh,material,geometry,attributes} of original){
      assert.equal(mesh.visible,mesh!==old)
      assert.equal(mesh.material,material)
      assert.equal(mesh.geometry,geometry)
      for(const [key,data] of attributes)assert.deepEqual(geometry.attributes[key].array,data)
    }
    rig.root.updateMatrixWorld(true)
    assert.deepEqual(measure(rig),before)
    assert.equal(hair.children.length,1)
    const [fine]=hair.children
    assert.equal(hair.material.transparent,false)
    assert.equal(fine.material.forceSinglePass,true)
    assert.equal(fine.material.depthWrite,false)
    assert.equal(fine.material.map,hair.material.map)
    assert.ok(fine.material.alphaMap.isDataTexture)
    assert.equal(fine.geometry.attributes.lockEdge.itemSize,2)
    assert.ok((hair.geometry.index.count+fine.geometry.index.count)/3<=18000)
    const rays=ears.flatMap(rimRays)
    checkRoots(head,hair)
    assert.equal(hair.name,'Film groom')
    const locks=hair.geometry.userData.locks
    assert.equal(locks.length,rig.female?55:109)
    for(const [first,cols,rows] of locks){
      assert.ok(first>0&&cols>=2&&rows>=3)
      assert.ok(first+(cols+1)*(rows+1)<=hair.geometry.attributes.position.count)
    }
    assert.equal(fine.name,'Hairline and flyaways')
    assert.notEqual(hair.material.customProgramCacheKey(),fine.material.customProgramCacheKey())
    checkFeathering(fine.material.alphaMap)
    for(const mesh of [hair,fine]){
      checkMesh(mesh,rays)
      checkExport(mesh,rig.female)
    }
  })
}
