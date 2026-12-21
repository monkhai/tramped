// Photometric detail from the three garment/skin elevations. These
// coordinates live on the undeformed vertex, independent of camera yaw,
// joint angles and the contact shadow. No pose photographs are displayed.
const common=`
  uniform sampler2D fiber;
  float grainSample(vec2 p){
    return (texture2D(fiber,p/vec2(1792.,1920.)).r-.50196)*.54839;
  }
`
const body=`
  float skinSample(vec3 center,vec3 n,float arm){
    float side=sign(center.z);
    float y=766.496*(.914-center.y);
    float profile=grainSample(vec2(868.+center.x*766.496,y));
    float anterior=grainSample(vec2(289.333-center.z*766.496,y));
    float posterior=grainSample(vec2(1446.666+center.z*766.496,y));
    float w=smoothstep(-.43,.43,n.x);
    float frontal=mix(posterior,anterior,w);
    float lateral=smoothstep(.30,.92,n.z*side)*arm;
    float visibility=mix(smoothstep(.06,.53,abs(n.x)),1.,lateral);
    return mix(frontal,profile,lateral)*visibility;
  }
`
const arm=`
  varying vec3 fit,fitNormal;
`
const garment=`
  float filament(vec3 p,vec2 uv,float legSign){
    float phi=uv.x*6.283185307;
    float f=cos(phi),u=sin(phi)*legSign;
    float y=924.+156.+p.y*(-908.);
    float face=grainSample(vec2(202.-p.z*903.8,y));
    float rear=grainSample(vec2(1414.+p.z*903.8,y));
    float side=grainSample(vec2(1010.+p.x*903.8,y));
    float diagonal=grainSample(vec2(606.+(p.x-abs(p.z))*639.1,y));
    // Smooth contributions of each source projection in the cloth's
    // original angular coordinate, unaffected by fold shading.
    float a=pow(max(0.,f),5.);
    float b=pow(max(0.,-f),5.);
    float c=pow(max(0.,u),5.);
    float d=pow(max(0.,.7071*(f+u)),6.);
    return (face*a+rear*b+side*c+diagonal*d)/max(.29,a+b+c+d);
  }
`
export function details(type){
  return common+(type==='garment'?garment:body+(type==='body'?arm:''))
}
