import {Box3,Frustum,Matrix4,Quaternion,Sphere} from 'three'

// A wide source casts soft shadows away from contact. The light's
// orthographic depth test gives distance from occluder to receiver.
// Take the blocker search and filter in metres so they don't depend
// on the export resolution or a particular viewport size.
export const lightWidth=2.90,near=.25,far=11

export function prepareRenderer(scene,renderer,shadow){
  // All materials are installed by the first draw. Queue the programs
  // together so the driver can link the next one during texture uploads.
  // Restore the scene hook immediately, including for nested renders.
  const {onBeforeRender,onAfterRender}=scene
  scene.onBeforeRender=function(view,world,camera){
    this.onBeforeRender=onBeforeRender
    onBeforeRender?.apply(this,arguments)
    renderer.compile(scene,camera)
  }

  // Tile-based GPUs can discard depth instead of writing it out to memory.
  // Three stores this shadow in the colour texture, which must survive even
  // on a frame that reuses the map. Only discard the temporary depth test.
  const gl=renderer.getContext()
  const screen=[gl.DEPTH],light=[gl.DEPTH_ATTACHMENT]
  const setTarget=renderer.setRenderTarget
  // The last opportunity is just before Three unbinds the shadow target.
  renderer.setRenderTarget=function(next,face,level){
    const map=shadow.map
    if(map?.depthBuffer&&!map.depthTexture&&next!==map&&this.getRenderTarget()===map)
      gl.invalidateFramebuffer(gl.FRAMEBUFFER,light)
    return setTarget.call(this,next,face,level)
  }
  scene.onAfterRender=function(){
    onAfterRender?.apply(this,arguments)
    if(renderer.autoClear&&renderer.autoClearDepth&&renderer.getRenderTarget()===null)
      gl.invalidateFramebuffer(gl.FRAMEBUFFER,screen)
  }
}

// The gym and grandstands have baked lighting. When the entire apparatus
// is below the picture, only the gymnast can receive the moving shadow.
// Check the current sheet, spring instances and all camera angles, including
// the wide view, before excluding the apparatus from both render passes.
export function flightShadow(key,renderer){
  const bounds=new Box3(),view=new Frustum(),clip=new Matrix4()
  const sphere=new Sphere(),rotation=new Quaternion()
  let isolated=false
  function above(mesh){
    if(!mesh.isMesh)return
    const g=mesh.geometry
    if(!g.boundingSphere)g.computeBoundingSphere()
    sphere.copy(g.boundingSphere).applyMatrix4(mesh.matrixWorld)
    // The key shines down. Allow more than the widest filter tap (45 mm)
    // plus a texel and normal bias in case the two surfaces are close.
    if(sphere.center.y-sphere.radius<=bounds.max.y+.1)isolated=false
  }
  return (camera,apparatus,person,changed)=>{
    const previous=isolated
    isolated=false
    if(person.position.y>2){
      camera.updateMatrixWorld()
      view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      bounds.setFromObject(apparatus).expandByScalar(.001)
      if(!view.intersectsBox(bounds)){
        isolated=true
        person.traverseVisible(above)
      }
    }
    apparatus.visible=!isolated
    // A translation of both subject and light leaves every light-space
    // vertex unchanged. Move the sampling matrix with them on a cache hit.
    const reuse=isolated&&previous&&!changed&&rotation.equals(person.quaternion)&&key.shadow.map
    rotation.copy(person.quaternion)
    renderer.shadowMap.autoUpdate=!reuse
    if(reuse){
      key.updateMatrixWorld()
      key.target.updateMatrixWorld()
      key.shadow.updateMatrices(key)
    }
  }
}

export const windowShadow=`
  #include <shadowmap_pars_fragment>
  #ifdef USE_SHADOWMAP
    float windowShadow(sampler2D depths,vec2 size,float amount,float bias,float radius,vec4 p,float incidence) {
      // A standard material multiplies direct irradiance by max(N.L,0).
      // Skip both blocker search and penumbra for an unlit surface.
      if(incidence<=0.)return 1.;
      vec3 q=p.xyz/p.w;
      q.z+=bias;
      if(q.x<.0 || q.x>1. || q.y<.0 || q.y>1. || q.z>1.)return 1.;
      const mat2 rotateStep=mat2(-.7373689,.6754903,-.6754903,-.7373689);
      const float meters=${(far-near).toFixed(5)};
      const float span=${lightWidth.toFixed(5)};
      vec2 d=vec2(1.,0.);
      float total=0.,count=0.;
      for(int i=0;i<9;i++){
        vec2 uv=q.xy+d*(.0031*float(i)/span);
        float gap=(q.z-unpackRGBAToDepth(texture2D(depths,uv)))*meters;
        float w=smoothstep(.0,.009,gap);
        total+=w*max(.0,gap);
        count+=w;
        d=rotateStep*d;
      }
      if(count<.01)return 1.;
      float penumbra=clamp(.29*total/count,2./size.x*span,.045)/span;
      float dark=.0;
      for(int i=0;i<24;i++){
        float t=(float(i)+.5)/24.;
        vec2 uv=q.xy+d*sqrt(t)*penumbra;
        float h=unpackRGBAToDepth(texture2D(depths,uv));
        dark+=smoothstep(.0,.009,(q.z-h)*meters)*(1.5-t);
        d=rotateStep*d;
      }
      return 1.-amount*dark/24.;
    }
    #define getShadow(tex,size,amount,bias,radius,p) windowShadow(tex,size,amount,bias,radius,p,dot(geometryNormal,directLight.direction))
  #endif
`
