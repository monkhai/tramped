// A wide source casts soft shadows away from contact. The light's
// orthographic depth test gives distance from occluder to receiver.
// Take the blocker search and filter in metres so they don't depend
// on the export resolution or a particular viewport size.
export const lightWidth=2.90,near=.25,far=11
export const windowShadow=`
  #include <shadowmap_pars_fragment>
  #ifdef USE_SHADOWMAP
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
    #define getShadow windowShadow
  #endif
`
