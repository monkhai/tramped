import * as T from 'three'
import {releaseGraphics} from '../arenas/field.js'

// Keep up to a full HD frame on either course. Work in physical pixels
// so the same frame budget applies at Retina densities and browser zoom.
function scale(width,height,ratio,reduced=false){
  const pixels=reduced?1280*720:1920*1080
  return Math.min(ratio,2,Math.sqrt(pixels/(width*height)))
}

// The wide view follows the fixed camera across the hall in competition
// footage. Keep the bed, end platforms and the maximum overhead reach in
// shot together. In the gym the camera must stay inside the return wall.
function wide(camera,competition){
  const z=competition?18:11.59
  const x=competition?-2.45:0
  const span=Math.max(11.78,(competition?15.8:9.2)/camera.aspect)
  camera.position.set(x,3.95,z)
  camera.lookAt(0,3.68,0)
  camera.zoom=1
  camera.fov=2*Math.atan(span*.5/Math.hypot(x,z,.27))*T.MathUtils.RAD2DEG
  camera.updateProjectionMatrix()
}

// Separate only the distant walls, seats and ceiling. The equipment,
// perimeter, floor and moving apparatus share a full-resolution depth
// buffer. Hold the hall image until the camera or venue changes.
export function lens(probe,release,restore){
  const size=new T.Vector2(),last=new T.Matrix4(),projection=new T.Matrix4()
  const image=new T.WebGLRenderTarget(1,1,{colorSpace:T.SRGBColorSpace,samples:2,resolveDepthBuffer:false})
  let dirty=true,attached=false,lost=false
  function background(group){
    group.traverse(o=>{
      if(!o.isMesh)return
      o.layers.set(1)
      o.castShadow=o.receiveShadow=false
    })
    dirty=true
  }
  function hall(renderer,scene,camera){
    if(!attached){
      attached=true
      renderer.domElement.addEventListener('webglcontextlost',()=>{
        lost=true
        dirty=true
        // Drop the old renderer's disposal callbacks before Three creates
        // a new context. Otherwise resizing the target or changing rooms
        // later tries to delete handles from the previous context.
        image.dispose()
        probe?.dispose()
        release?.()
        releaseGraphics(scene)
      })
      renderer.domElement.addEventListener('webglcontextrestored',()=>{
        lost=false
        dirty=true
        if(restore)restore(renderer,scene,camera)
        else draw(renderer,scene,camera)
      })
    }
    if(lost)return
    renderer.getDrawingBufferSize(size)
    camera.updateMatrixWorld()
    const w=Math.ceil(size.x*.78),h=Math.ceil(size.y*.78)
    if(dirty||w!==image.width||h!==image.height||
       !last.equals(camera.matrixWorldInverse)||!projection.equals(camera.projectionMatrix)){
      dirty=true
      image.setSize(w,h)
      const shadows=renderer.shadowMap.enabled,layers=camera.layers.mask
      try{
        camera.layers.set(1)
        renderer.setRenderTarget(image)
        renderer.shadowMap.enabled=false
        renderer.render(scene,camera)
        last.copy(camera.matrixWorldInverse)
        projection.copy(camera.projectionMatrix)
        dirty=false
      }finally{
        renderer.shadowMap.enabled=shadows
        renderer.setRenderTarget(null)
        camera.layers.mask=layers
      }
      return true
    }
  }
  // Submit the venue before deforming the athlete and mat. The GPU can
  // start work while the CPU fits the pose. A fixed view needs no flush.
  function prepare(renderer,scene,camera){
    if(hall(renderer,scene,camera))renderer.getContext().flush()
  }
  function draw(renderer,scene,camera,sensor,sample){
    hall(renderer,scene,camera)
    if(lost)return
    const clear=scene.background
    try{
      scene.background=image.texture
      if(sensor)sensor.draw(renderer,scene,camera,sample)
      else renderer.render(scene,camera)
    }finally{
      scene.background=clear
    }
  }
  return {prepare,draw,background,wide,scale,get lost(){return lost}}
}
