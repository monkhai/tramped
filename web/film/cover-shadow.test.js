import assert from 'node:assert/strict'
import test from 'node:test'
import {Group,ShaderChunk,ShaderLib} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {releaseGraphics} from '../arenas/field.js'
import {dressHardware} from './hardware.js'
import {decks} from './decks.js'

function program(mesh){
  const shader={...ShaderLib.standard,uniforms:{}}
  mesh.material.onBeforeCompile(shader)
  return shader
}

test('Frame, stretched springs and both deck trestles use the two live banks in bed coordinates',t=>{
  const rig=createTrampoline(),room=new Group()
  t.after(()=>{rig.dispose();releaseGraphics(room)})
  dressHardware(rig)
  decks(room,{pad:0x1747ac,mat:0xf5f5f5})
  const [rail,springs]=rig.suspension.children,[foam,stands]=room.children
  assert.equal(rail.material,rig.supports.children[0].material)
  const steel=[rail,springs,stands]
  assert.equal(new Set(steel.map(m=>m.material.customProgramCacheKey())).size,3)
  const programs=steel.map(program)
  const [frame,coil,deck]=programs.map(s=>s.vertexShader)
  assert.match(frame,/hwPoint=position;[\s\S]*coverLights\(hwPoint\)/)
  assert.match(coil,/hwPoint=\(instanceMatrix\*[\s\S]*coverLights\(hwPoint\)/)
  const placed=deck.indexOf('deckPoint=(instanceMatrix*')
  assert.ok(placed>=0&&deck.indexOf(`coverLights(deckPoint-vec3(0.,${TRAMPOLINE.height},0.))`)>placed)
  for(const {vertexShader:v,fragmentShader:f} of programs){
    assert.match(v,/direction\*mat3\(viewMatrix\)/)
    assert.ok(v.includes('visible.x=coverLight(point,directionalLights[0].direction'))
    assert.ok(v.includes('visible.y=coverLight(point,directionalLights[1].direction'))
    // Both factors use the unrolled directional index. The map and the
    // cover can hide the same bank, so cap the result after its one lookup.
    const start=f.indexOf('getDirectionalLightInfo(')
    const loop=f.slice(start,f.indexOf('#pragma unroll_loop_end',start))
    assert.equal(loop.match(/getShadow\(/g)?.length,1)
    const cap=loop.indexOf('min(directLight.color,directionalLight.color*coverVisibility[ UNROLLED_LOOP_INDEX ])')
    assert.ok(loop.indexOf('getShadow(')<cap&&cap<loop.indexOf('RE_Direct('))
    assert.doesNotMatch(f,/coverLight\(/)
    assert.match(f,/hallSteel\(/)
    assert.match(f,/#include <opaque_fragment>/)
  }
  assert.doesNotMatch(ShaderChunk.lights_fragment_begin,/coverVisibility/)
  assert.doesNotMatch(program(foam).fragmentShader,/coverVisibility/)
})
