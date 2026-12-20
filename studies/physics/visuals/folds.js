// Evaluate the rolled valleys at their *two* material locations before
// blending. A fold at the back of the knee then tightens in place rather
// than sliding over the kneecap as the extra rings open.
export const cutVertex=`
  uniform vec4 hipMix,kneeMix;
  attribute vec3 cutPoint;
  attribute vec4 cutHeight;
  varying vec4 clothWeights;
  varying vec3 cut;
`
export const cutValue=`
  clothWeights=mix(hipMix,kneeMix,cutPoint.z);
  cut=vec3(cutPoint.xy,dot(cutHeight,clothWeights));
`
export const pleats=`
  uniform sampler2D drape;
  // Warp and weft stretch differently. Resolve the incident half vector
  // in the moving panel, even when the shin is turned inside a pike.
  float satin(vec3 n,vec3 warp,vec3 halfVector){
    float l=dot(n,halfVector),w=dot(warp,halfVector);
    return max(0.,l)*exp(-max(0.,13.*(1.-l*l)+26.*w*w));
  }
  varying vec4 clothWeights;
  varying vec3 cut;
  vec4 reliefAt(float turn,vec2 d,float side) {
    float u=turn*side+.5/512.;
    vec2 v=(d*1000.+128.5)/1024.;
    return (vec4(texture2D(drape,vec2(u,v.x)).rg,
                 texture2D(drape,vec2(u,v.y)).ba)*255.-128.)/16000.;
  }
`

export const raiseCloth=`
  #include <normal_fragment_maps>
  float drawDistance=1.-smoothstep(.0024,.012,length(fwidth(-vViewPosition)));
  float yarnRelief=swatchLight(trouserUV);
  float sourceGrain=filament(fit,clothUV,legSign);
  vec4 depth=reliefAt(clothUV.x,cut.xy,legSign);
  float creaseHeight=dot(depth,clothWeights);
  float meshHeight=cut.z;
  float thigh=smoothstep(.025,.142,clothUV.y)*(1.-smoothstep(.22,.32,clothUV.y));
  float satinNap=clamp(.00082*yarnRelief+.00097*sourceGrain,-.00020,.00020);
  float highPoint=creaseHeight-.80*meshHeight;
  // Only the finer rolled edge is raised here. The central ridge on the
  // seam runs over the larger displacement already present in the mesh.
  float pin=sin(clothUV.x*6.2831853)*legSign-.132-.029*cos(6.4*clothUV.y)
    -.40*(1.-smoothstep(.026,.158,clothUV.y));
  float thread=seam(pin,.027)*smoothstep(-.097,-.088,clothUV.y)*
    (1.-smoothstep(.826,.84,clothUV.y));
  highPoint+=.00082*thread;
  normal=emboss(-vViewPosition,normal,drawDistance*(highPoint*.64+satinNap));
`
