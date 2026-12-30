import * as T from 'three'
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js'
import {project,shutter,travel} from './shutter.js'
import {depthBase,focusPlane,roomThreshold} from './focus.js'

// Roll off the strongest channel first, preserving colour through
// the midtones. Near white, let each channel approach the sensor limit
// individually so skin and polished vinyl keep their brighter details.
export const response=/* glsl */`
  vec3 recordedColour(vec3 colour){
    vec3 excess=max(colour-.72,vec3(0.));
    float top=max(max(excess.r,excess.g),excess.b);
    vec3 hue=colour*(1.-top*top/((top+.28)*(top+.72)));
    vec3 roll=colour-excess*excess/(excess+.28);
    return mix(hue,roll,.66);
  }
`

// Resolve radiance once, after transparent nylon and hair have been
// composited in linear light. Alpha labels the gymnast on this internal
// target, including partial coverage along the MSAA silhouette.
export const resolve=/* glsl */`
  ${response}
  uniform sampler2D frame;
  uniform vec2 pitch,focus;
  ${travel}

  const float roomAlpha=${roomThreshold};
  const int sceneTap=0,roomTap=1,limbTap=2,edgeTap=3;
  vec3 difference(vec2 uv,vec3 base,int layer){
    vec4 t=textureLod(frame,uv,0.);
    // A panning wall must not drag a stationary athlete along with it.
    if(layer==roomTap&&t.a<roomAlpha)return vec3(0.);
    vec3 delta=t.rgb-base;
    if(layer==edgeTap){
      // MSAA already mixed the colours. Bound the change by the range
      // of a covered sample instead of multiplying by coverage again.
      // Pure room taps contribute exactly zero, even on a painted line.
      float coverage=clamp(1.-t.a/roomAlpha,0.,1.);
      return clamp(delta,-coverage*base,coverage*(max(vec3(1.),t.rgb)-base));
    }
    return delta;
  }

  vec3 exposure(vec2 uv,vec2 velocity,vec3 centre,float r2,int layer,float soft){
    // Bound a sudden twist to six pixels of travel at full HD. Four
    // off-axis samples contribute both the footprint of the lens and
    // integral samples along the shutter. Keep the centre of mass fixed.
    float speed=length(velocity);
    vec2 travel=velocity*min(1.,travelLimit/(pitch.y*max(speed,.0001)));
    float lens=.38+.13*r2+.61*soft;
    float moving=smoothstep(.15,2.05,speed);
    // Stretch the two lens axes along the line of travel. A direct
    // offset by signed speed would partly cancel the lens blur on one
    // half of every bounce. This kernel is identical for v and -v.
    vec2 e=vec2(.58034,1.28965);
    float variance=.0962;
    if(layer>=limbTap){
      // Rotate the two pairs with the limb. Their longitudinal offsets
      // approach ±.2 and ±.4 of travel, including diagonal swings where
      // a fixed pair would collapse onto the centre. The four taps are
      // unchanged by a quarter turn, so use the first quadrant to blend.
      vec2 d=velocity/max(speed,.0001);
      vec2 axis=.63245553*vec2(d.x-2.*d.y,d.y+2.*d.x);
      e=axis.x*axis.y<0.?abs(axis.yx):abs(axis);
      variance=.1;
    }
    e=mix(vec2(1.),e,moving);
    vec2 f=vec2(-e.y,e.x);
    float k=variance/(sqrt(lens*lens+variance*dot(travel,travel))+lens);
    vec2 a=pitch*(lens*e+k*dot(e,travel)*travel);
    vec2 b=pitch*(lens*f+k*dot(f,travel)*travel);
    vec3 left=difference(uv-a,centre,layer)+difference(uv+a,centre,layer);
    vec3 right=difference(uv-b,centre,layer)+difference(uv+b,centre,layer);
    float weight=mix(mix(.067,.184,soft),.19,moving);
    return centre+(left+right)*weight;
  }

  void main(){
    vec2 corner=.5/pitch;
    vec2 radial=gl_FragCoord.xy-corner;
    float r2=dot(radial,radial)/dot(corner,corner);
    vec4 middle=texelFetch(frame,ivec2(gl_FragCoord.xy),0);
    // Widen the existing taps behind the subject. Limit the extra
    // variance to a 3.2 px disc so we need no separate blur texture.
    // A paused frame has no velocity bounds. The gymnast still has
    // alpha zero, and still occupies the plane of focus.
    float disc=middle.a<roomAlpha?0.:clamp((focus.y-middle.a)*focus.x,0.,3.2);
    float soft=disc*disc/10.24;
    vec2 pan=panVelocity(at,max(0.,middle.a-${depthBase}),corner);
    vec2 p=gl_FragCoord.xy;
    vec3 colour;
    if(any(lessThan(p,athleteBounds.xy))||any(greaterThan(p,athleteBounds.zw))){
      colour=exposure(at,pan,middle.rgb,r2,sceneTap,soft);
    }else{
      vec2 limb=athleteVelocity(p);
      if(middle.a<roomAlpha){
        // A partially covered edge moves at the speed of the limb.
        colour=exposure(at,limb,middle.rgb,r2,limbTap,0.);
      }else{
        vec3 room=exposure(at,pan,middle.rgb,r2,roomTap,soft);
        colour=exposure(at,limb,room,r2,edgeTap,0.);
      }
    }
    // Fixed exposure and slight lens shading before display conversion.
    colour=max(vec3(0.),colour*(.979-.075*r2));
    gl_FragColor=vec4(recordedColour(colour),1.);
    #include <colorspace_fragment>
    // Dither only the last display conversion. It is anchored in sensor
    // space and does not shimmer when the playback clock is stationary.
    float seed=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    gl_FragColor.rgb+=(seed-.5)/255.;
  }
`

function samples(renderer){
  if(!renderer.extensions.has('EXT_color_buffer_float'))return 0
  const gl=renderer.getContext()
  const sizes=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES)
  return sizes?.includes(4)?4:sizes?.includes(2)?2:0
}

export function sensor(rig){
  const flow=shutter(rig),size=new T.Vector2(),pitch=new T.Vector2()
  const focus=new T.Vector2()
  let target,quad,checked=false
  function prepare(renderer){
    if(!checked){
      const n=samples(renderer)
      checked=true
      if(!n)return
      target=new T.WebGLRenderTarget(1,1,{
        type:T.HalfFloatType,samples:n,resolveDepthBuffer:false
      })
      target.texture.name='Gymnast and venue'
      quad=new FullScreenQuad(new T.ShaderMaterial({
        name:'Camera exposure',toneMapped:false,depthWrite:false,depthTest:false,
        blending:T.NoBlending,uniforms:{...flow.uniforms,frame:{value:target.texture},pitch:{value:pitch},focus:{value:focus}},
        vertexShader:project,
        fragmentShader:resolve
      }))
    }
  }
  function draw(renderer,scene,camera,sample){
    if(!target){
      renderer.render(scene,camera)
      return
    }
    renderer.getDrawingBufferSize(size)
    target.setSize(size.x,size.y)
    pitch.set(1/size.x,1/size.y)
    try{
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
      focusPlane(focus,camera,rig.joints.hip,size.y)
      flow.sample(sample,camera,size.x,size.y)
    }finally{
      renderer.setRenderTarget(null)
    }
    quad.render(renderer)
  }
  function dispose(){
    quad?.material.dispose()
    quad?.dispose()
    target?.dispose()
    target=quad=undefined
    checked=false
    flow.reset()
  }
  return {prepare,draw,dispose,reset:flow.reset,get active(){return !!target}}
}
