import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {unpackAthlete} from './unpack.js'
import {tailor} from './material.js'
import {weights} from '../visuals/shading.js'
import {createPalette} from './palette.js'
import {displayRig} from '../visuals/rig.js'
import {names,stillPose} from '../visuals/stills.js'

for(const who of ['male','female']){
  const female=who==='female'
  const data=readFileSync(new URL(who+'.bin',import.meta.url))
  test(who+' is a single closed, dressed surface with normalized game weights',()=>{
    const mesh=unpackAthlete(data,female)
    const {position,normal,castIndex,castWeight,cut}=mesh.attributes
    assert.throws(()=>unpackAthlete(data,!female),/Invalid athlete/)
    const {array:tri}=mesh.index,n=position.count
    assert.equal(tri.length,6*n-12)
    // Prove every edge occurs twice in opposite directions. Keys are
    // exact integers even on the higher-resolution competition clothing.
    const directed=new Set(),edges=new Set()
    for(let i=0;i<tri.length;i++){
      const a=tri[i],b=tri[i%3===2?i-2:i+1]
      assert.notEqual(a,b)
      assert.ok(!directed.has(n*a+b),'duplicate directed edge '+a+' to '+b)
      directed.add(n*a+b)
      if(!edges.delete(n*b+a))edges.add(n*a+b)
    }
    assert.equal(directed.size,tri.length)
    assert.equal(edges.size,0)
    let core=0,shoes=0
    const v=new Vector3()
    for(let i=0;i<n;i++){
      assert.ok(Math.abs(v.fromBufferAttribute(normal,i).length()-1)<1e-5,'unit normal '+i)
      let total=0
      for(let j=0;j<4;j++){
        assert.ok(castIndex.getComponent(i,j)<47)
        total+=castWeight.getComponent(i,j)
      }
      assert.ok(Math.abs(total-1)<1e-6)
      const y=position.getY(i)
      const z=Math.abs(position.getZ(i))
      const covered=female?
        y>.048||(z<.034&&y>-.099)||(z<.102&&position.getX(i)<-.04&&y>-.081):
        y>-.048
      if(cut.getZ(i)<.1&&covered&&y<.339){
        assert.ok(cut.getX(i)>0,'missed clothing at '+i)
        core++
      }
      if(y<-.92){
        assert.ok(cut.getY(i)>0,'missed sock at '+i)
        shoes++
      }
    }
    assert.ok(core>500&&shoes>100)
    mesh.dispose()
  })

  test(who+' uses the nine registered lights and leaves the spare channel neutral',()=>{
    const mesh=unpackAthlete(data,female)
    const rig=displayRig(who)
    const {material,light}=tailor(rig,createPalette(rig),mesh)
    const shader={vertexShader:'',fragmentShader:'',uniforms:{}}
    material.onBeforeCompile(shader)
    const {shapeA,shapeB,shapeC}=shader.uniforms
    const {shadeC}=mesh.attributes
    for(let i=0;i<shadeC.count;i++)assert.equal(shadeC.array[i*4+1],160)
    for(const name of Object.keys(names)){
      const fit=rig.applyPose(stillPose(name))
      light(fit)
      const samples=[...shapeA.value,...shapeB.value,shapeC.value.x]
      assert.deepEqual(samples,[...weights(fit)],name)
      assert.equal(shapeC.value.y,0)
      assert.ok([shapeC.value.z,shapeC.value.w].every(Number.isFinite))
    }
    material.dispose()
    mesh.dispose()
  })

  test(who+' plate samples remain bound through every held shape',()=>{
    const rig=displayRig(who)
    const mesh=unpackAthlete(data,female)
    const palette=createPalette(rig)
    const p=new Vector3(),source=new Vector3()
    rig.applyPose({spread:36,hipSide:7})
    palette.update()
    const {position}=mesh.attributes
    for(let i=0;i<position.count;i+=37){
      source.fromBufferAttribute(position,i)
      assert.ok(palette.point(mesh,i,p).distanceTo(source)<1e-5,'bind at '+i)
    }
    for(const name of Object.keys(names)){
      rig.applyPose(stillPose(name))
      palette.update()
      for(let i=0;i<position.count;i+=47){
        palette.point(mesh,i,p)
        assert.ok(mesh.boundingSphere.containsPoint(p),name+' at '+i)
      }
    }
    mesh.dispose()
  })
}

test('the competition leotard has two curved, closed leg bindings and a continuous seat',()=>{
  const data=readFileSync(new URL('female.bin',import.meta.url))
  const mesh=unpackAthlete(data,true)
  const {position:p,cut}=mesh.attributes,tri=mesh.index.array
  // Follow the zero crossings of the actual material, including subdivision
  // through the seam. A split or stray skin island produces another loop.
  const next=new Map(),crossings=new Map()
  for(let j=0;j<tri.length;j+=3){
    const sides=[]
    for(let k=0;k<3;k++){
      const a=tri[j+k],b=tri[j+(k+1)%3]
      const u=cut.getX(a),v=cut.getX(b)
      if((u<0)===(v<0))continue
      const edge=Math.min(a,b)*p.count+Math.max(a,b)
      const point=new Vector3().fromBufferAttribute(p,a)
        .lerp(new Vector3().fromBufferAttribute(p,b),u/(u-v))
      if(point.y>.12||Math.abs(point.z)>.23)continue
      crossings.set(edge,point)
      sides[Number(u<0)]=edge
    }
    if(!sides.length)continue
    assert.ok(sides[0]!=null&&sides[1]!=null)
    assert.ok(!next.has(sides[0]))
    next.set(sides[0],sides[1])
  }
  const legs=[]
  while(next.size){
    const start=next.keys().next().value
    let a=start
    const path=[]
    do{
      path.push(crossings.get(a))
      const b=next.get(a)
      assert.ok(next.delete(a),'open binding')
      a=b
    }while(a!==start)
    const side=Math.sign(path[0].z)
    assert.ok(path.every(p=>side*p.z>.001&&p.y>-.125&&p.y<.065))
    assert.ok(path.some(p=>p.y>.022&&side*p.z>.14),'cut rises above the hip pivot')
    assert.ok(path.some(p=>p.y<-.086&&side*p.z<.06),'full gusset')
    const mean=points=>points.reduce((sum,p)=>sum+p.y,0)/points.length
    const arc=path.filter(p=>side*p.z>.077&&side*p.z<.105)
    assert.ok(mean(arc.filter(p=>p.x>0))-mean(arc.filter(p=>p.x<0))>.042,'scoop in front, full seat behind')
    legs.push(side)
  }
  assert.deepEqual(legs.sort(),[-1,1])
  mesh.dispose()
})
