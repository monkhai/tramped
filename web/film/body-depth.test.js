import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import {castRig} from '../visuals/rig.js'
import {releaseGraphics} from '../arenas/field.js'
import {unpackAthlete} from '../cast/unpack.js'
import {createPalette} from '../cast/palette.js'
import {tailor} from '../cast/material.js'
import {bodyDepth} from './body-depth.js'
import {sunlight} from './sunlight.js'

function compile(material,program){
  const shader={...program,uniforms:{}}
  material.onBeforeCompile(shader)
  return shader
}

for(const who of ['male','female'])test(who+' shadows share the dressed silhouette and bone palette across restoration',()=>{
  const rig=castRig(who)
  const data=readFileSync(new URL('../cast/'+who+'.bin',import.meta.url))
  const geometry=unpackAthlete(data,rig.female)
  const palette=createPalette(rig)
  const {material}=tailor(rig,palette,geometry)
  const mesh=new T.Mesh(geometry,material)
  mesh.castShadow=true
  rig.root.add(mesh)
  bodyDepth(mesh)
  const depth=mesh.customDepthMaterial
  assert.equal(depth.depthPacking,T.RGBADepthPacking)
  assert.equal(depth.allowOverride,false)
  assert.match(depth.customProgramCacheKey(),/-body-depth$/)
  let released=0
  depth.addEventListener('dispose',()=>released++)
  for(let i=0;i<2;i++){
    const colour=compile(material,T.ShaderLib.standard)
    const cast=compile(depth,T.ShaderLib.depth)
    assert.equal(cast.fragmentShader,T.ShaderLib.depth.fragmentShader)
    assert.equal(cast.vertexShader.replace('varying vec2 vHighPrecisionZW;\n','')
      .replace('\nvHighPrecisionZW=gl_Position.zw;',''),colour.vertexShader)
    assert.match(cast.vertexShader,/poseSurface\(posed,objectNormal\);[\s\S]*vec3 transformed=posed;[\s\S]*<project_vertex>[\s\S]*vHighPrecisionZW=gl_Position.zw;/)
    assert.equal(cast.uniforms.castBones,palette.uniform)
    assert.equal(colour.uniforms.castBones,palette.uniform)
    for(const program of [colour,cast]){
      assert.equal(program.uniforms.capWeights,palette.capWeights)
      assert.equal(program.uniforms.toePoint,palette.toePoint)
      assert.equal(program.uniforms.castSculpt.value,geometry.userData.shoulders)
    }
    releaseGraphics(rig.root)
    assert.equal(released,i+1)
  }
})

test('the sun sees the final opaque hair and fitted hands and restores materials on failure',()=>{
  const scene=new T.Scene(),hip=new T.Group(),root=new T.Group()
  scene.add(root)
  hip.position.set(0,4,0)
  root.add(hip)
  const sun=sunlight({root,joints:{hip}},new T.Vector2())
  const original=new T.MeshStandardMaterial()
  const hands=new T.Mesh(new T.BufferGeometry(),original)
  hands.castShadow=true
  hands.geometry.setAttribute('castIndex',new T.BufferAttribute(new Float32Array(4),4))
  bodyDepth(hands)
  const hair=new T.Mesh(),wisps=new T.Mesh()
  wisps.material.transparent=true
  hip.add(hands,hair,wisps)
  scene.updateMatrixWorld(true)
  const renderer={
    shadowMap:{enabled:true},
    getRenderTarget(){},getActiveCubeFace(){},getActiveMipmapLevel(){},setRenderTarget(){},
    render(world,lens){
      assert.ok(lens.layers.test(hair.layers))
      assert.ok(!lens.layers.test(wisps.layers))
      assert.equal(hands.material,hands.customDepthMaterial)
      assert.equal(hands.material.allowOverride,false)
      throw Error('interrupted')
    }
  }
  assert.throws(()=>sun.render(renderer,scene),/interrupted/)
  assert.equal(hands.material,original)
  assert.equal(scene.overrideMaterial,null)
  assert.equal(renderer.shadowMap.enabled,true)
  sun.dispose()
  releaseGraphics(scene)
})
