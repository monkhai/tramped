// Orthographic shadow-camera dimensions in metres. The light follows
// the athlete, so these also hold during a tumble and at the apex.
export const lightWidth=2.90,near=.25,far=11

// Distribute each blocker between contact, nearby and distant kernels
// according to its own depth. A single average blocker would widen an
// entire finger shadow as soon as a more distant arm crossed the kernel.
const hallShadow=`
    float windowGap(sampler2D depths,vec3 q,vec2 uv){
      return (q.z-unpackRGBAToDepth(texture2D(depths,uv)))*${(far-near).toFixed(5)};
    }
    vec2 windowPair(sampler2D depths,vec3 q,vec2 offset){
      return vec2(windowGap(depths,q,q.xy-offset),windowGap(depths,q,q.xy+offset));
    }
    vec2 distantShade(vec2 gap){
      return .80*smoothstep(.030,.173,gap);
    }
    float windowShadow(sampler2D depths,vec2 size,float amount,float bias,float radius,vec4 p){
      vec3 q=p.xyz/p.w;
      q.z+=bias;
      if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;

      // Bilinear comparison of four packed depths at contact. Filter
      // visibility, never the depths on either side of a silhouette.
      vec2 texel=q.xy*size-.5,f=fract(texel);
      vec2 uv=(floor(texel)+.5)/size;
      vec2 stepUV=1./size;
      vec4 gap=vec4(windowGap(depths,q,uv),windowGap(depths,q,uv+vec2(stepUV.x,0.)),
        windowGap(depths,q,uv+vec2(0.,stepUV.y)),windowGap(depths,q,uv+stepUV));
      vec4 contact=smoothstep(.0,.005,gap)*(1.-smoothstep(.005,.049,gap));
      vec2 rows=mix(contact.xz,contact.yw,f.x);
      float shade=mix(rows.x,rows.y,f.y);

      // Two elliptical footprints in the light's horizontal/vertical
      // plane. Opposite taps keep the centroid stationary, with no
      // random rotation, screen noise or history to trail a moving limb.
      vec2 aperture=mix(vec2(.39,.28),vec2(.37,.22),competition)/${lightWidth.toFixed(5)};
      const mat2 turn=mat2(.6156615,.7880108,-.7880108,.6156615);
      vec2 axis=vec2(.9800666,.1986693);
      vec2 sides=vec2(0.);
      for(int i=0;i<4;i++){
        float t=(float(i)+.5)*.25;
        vec2 d=axis*sqrt(t/(1.33-.33*t));
        vec2 a=windowPair(depths,q,.043*aperture*d);
        vec2 b=windowPair(depths,q,.154*aperture*vec2(-d.y,d.x));
        // The three weights sum to one on an opaque plane. At large
        // separations the finite limb hides less of the window.
        sides+=smoothstep(.005,.049,a)-distantShade(a)
          +distantShade(b)*(1.-.44*smoothstep(.19,.72,b));
        axis=turn*axis;
      }
      return 1.-amount*saturate(shade+.125*(sides.x+sides.y));
    }
`

const studyShadow=`
    float windowShadow(sampler2D depths,vec2 size,float amount,float bias,float radius,vec4 p) {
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
`
export const windowShadow=`
  #include <shadowmap_pars_fragment>
  #ifdef USE_SHADOWMAP
    #ifdef TRAMPED_HALL
      ${hallShadow}
    #else
      ${studyShadow}
    #endif
    #define getShadow windowShadow
  #endif
`
