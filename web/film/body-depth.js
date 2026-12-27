import {BackSide,MeshDepthMaterial,RGBADepthPacking,ShaderLib} from 'three'

// Compile the colour pass's actual skinned positions into both key and
// window shadows. Restoration reuses the same palette and hand weights.
export function bodyDepth(mesh){
  const {material,geometry}=mesh
  if(!mesh.castShadow||!material?.isMeshStandardMaterial||material.transparent)return
  if(!geometry.attributes.castIndex)return
  const depth=new MeshDepthMaterial({
    depthPacking:RGBADepthPacking,side:BackSide,vertexColors:material.vertexColors
  })
  depth.allowOverride=false
  depth.customProgramCacheKey=()=>material.customProgramCacheKey()+'-body-depth'
  depth.onBeforeCompile=(shader,renderer)=>{
    // Link only the projected position to Three's depth fragment.
    // Unused colour, normal and lighting outputs are eliminated by GL.
    const program={...ShaderLib.standard,uniforms:shader.uniforms}
    material.onBeforeCompile(program,renderer)
    shader.vertexShader='varying vec2 vHighPrecisionZW;\n'+program.vertexShader
      .replace('#include <clipping_planes_vertex>','#include <clipping_planes_vertex>\nvHighPrecisionZW=gl_Position.zw;')
  }
  material.addEventListener('dispose',()=>depth.dispose())
  mesh.customDepthMaterial=depth
}
