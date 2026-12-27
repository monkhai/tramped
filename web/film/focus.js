// A full-frame gate cropped for widescreen, with the short dimension
// fixed in narrow views. All lengths in metres. For an object at z and
// a focus plane at s, thin-lens blur diameter on the gate is
// f² / (N (1 - f/s)) * |1/s - 1/z|.
const aperture=3.2
export const depthBase=.9
const limit=1.12
export const roomThreshold=.88

export function focusPlane(out,camera,hip,height){
  const m=camera.matrixWorld.elements,p=hip.matrixWorld.elements
  const s=Math.max(5,(m[12]-p[12])*m[8]+(m[13]-p[13])*m[9]+(m[14]-p[14])*m[10])
  const gate=Math.min(.02025,.036/camera.aspect)
  const focal=gate*.5*camera.projectionMatrix.elements[5]
  return out.set(height*focal*focal/(gate*aperture*(1-focal/s)),depthBase+1/s)
}

// Store inverse eye depth in the unused alpha of opaque scenery. The
// distant layer passes through RGBA8, the closer equipment through HDR.
// A single gymnast sample in 4x MSAA resolves to at most .75*1.12=.84,
// safely separated from the farthest point in the hall (alpha >= .90).
// Leave cutouts and transparent surfaces with their original coverage.
export function roomDepth(material){
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-room-depth'
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      #include <opaque_fragment>
      gl_FragColor.a=min(${limit},${depthBase}+gl_FragCoord.w);
    `)
  }
}
