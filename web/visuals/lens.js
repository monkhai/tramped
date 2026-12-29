import * as T from 'three'
import {releaseGraphics} from '../arenas/field.js'

// Keep up to a full HD frame on either course. Work in physical pixels
// so the same frame budget applies at Retina densities and browser zoom.
function scale(width,height,ratio,reduced=false){
  const pixels=reduced?1280*720:1920*1080
  return Math.min(ratio,2,Math.sqrt(pixels/(width*height)))
}

// The long shot looks over the judges or across the nearest runway.
// When the frame narrows, move the camera back to the live pair
// without yawing the rails.
function wide(camera,competition,court){
  const survey=competition&&court?.columns.length>0
  const whole=survey?T.MathUtils.smoothstep(camera.aspect,.79,1.32)*
    (1-T.MathUtils.smoothstep(camera.zoom,1,1.88)):0
  const centre=survey?court.centre:0
  const apron=survey?court.foreground*whole:0
  const x=survey?court.overview*whole:0,z=survey?19.1+apron:competition?18:11.59
  // In the curtained hall the roof is 14.45 m above the floor. The
  // camera works in bed coordinates, already 1.15 m above the carpet.
  // The shot from Ariake's press balcony sits just over the jury.
  // Its shallower line puts the two long landings close together.
  const balcony=survey&&court.balcony
  const y=3.95+((balcony||8.7)-3.95)*whole+Math.min(3.5,.32*apron)
  const aim=survey?4.21+(balcony?-.33:.15)*whole-.08*apron:3.68
  // A portrait screen cannot cover the whole hall without a fisheye.
  // Limit its field and leave headroom at the top of a 2× bounce.
  let span=survey?Math.max(17.8+3.2*Math.max(0,camera.zoom-1),15.8/camera.aspect,
    Math.min(25,Math.max(31,2*Math.abs(centre)+20)/camera.aspect))+.58*apron:
    Math.max(11.78,(competition?15.8:9.2)/camera.aspect)
  if(balcony)span+=whole*(Math.max(16.28,29.87/camera.aspect)-span)
  const distance=Math.hypot(z-apron/2,y-aim)
  if(apron){
    // Project the closest edge of the floor onto the lens axis. Fit
    // both ends of the longest strip there, allowing for the tilt and
    // the turn back toward the athlete at narrow aspect ratios.
    const depth=((z-apron)*(z-apron/2)+(y+.85)*(y-aim))/distance
    const field=1.025*court.extent*distance/(depth*camera.aspect)
    span+=whole*Math.max(0,field-span)
  }
  camera.filmOffset=0
  camera.position.set(x,y,z)
  camera.lookAt(x,aim,apron/2)
  camera.fov=2*Math.atan(span*.5/distance)*T.MathUtils.RAD2DEG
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
