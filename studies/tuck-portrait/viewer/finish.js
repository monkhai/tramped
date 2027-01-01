import {DoubleSide, ShaderMaterial} from 'three'

// The diffuse light travels with the athlete. Only the sheen from the
// softboxes moves with the eye. The fourth channel identifies the surface.
const vertexShader = `
attribute vec4 color;
varying vec4 paint;
varying vec3 normalView;
varying vec3 point;
void main(){
    paint=color;
    point=position;
    normalView=normalMatrix*normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`

const fragmentShader = `
varying vec4 paint;
varying vec3 normalView;
varying vec3 point;
vec3 direction(vec3 d) {
    return normalize((viewMatrix*vec4(d,0.)).xyz);
}
float shine(vec3 n,vec3 l,float power) {
    float diffuse=clamp(dot(n,l),0.,1.);
    float angle=clamp(dot(n,normalize(vec3(0.,0.,1.)+l)),0.,1.);
    return pow(angle,power)*smoothstep(0.,0.38,diffuse);
}
// Grain in model space stays put as the gymnast turns. Fade each octave
// before its wavelength falls below the footprint of the current pixel.
vec4 lattice(uvec4 h) {
    h^=h>>16u;
    h*=0x7feb352du;
    h^=h>>15u;
    h*=0x846ca68bu;
    return vec4(h>>8u)*(1./16777216.);
}
float grain(vec3 p) {
    // Hash the three axes independently to avoid a short diagonal
    // repeat. Interpolate all eight corners in two groups of four.
    const uvec3 stride=uvec3(1597334677u,3812015801u,2798796415u);
    uvec3 cell=uvec3(ivec3(floor(p)))*stride;
    uvec4 v=cell.x+cell.y+cell.z+uvec4(0u,stride.y,stride.z,stride.y+stride.z);
    vec3 d=fract(p);
    d=d*d*(3.-2.*d);
    vec4 s=mix(lattice(v),lattice(v+stride.x),d.x);
    vec2 r=mix(s.xz,s.yw,d.y);
    return mix(r.x,r.y,d.z)-0.5;
}
// A curl is nearly cylindrical. The normal changes quickly across the
// fibre and very little along it. Project the half vector onto that local
// axis for a highlight running across the curl as the eye moves.
float curlLight(vec3 n, vec3 dx, vec3 dy, vec3 l) {
    vec3 halfway=normalize(l+vec3(0.,0.,1.));
    vec3 d=cross(halfway,n);
    vec2 axis=vec2(dot(d,dx),dot(d,dy));
    float slope=dot(axis,axis)/max(.00001,dot(dx,dx)+dot(dy,dy));
    float across=pow(max(0.,1.-slope),13.);
    return across*smoothstep(-.12,.86,dot(n,l));
}
void main() {
    vec3 n=normalize(normalView);
    if(!gl_FrontFacing)n=-n;
    vec3 dx=dFdx(n),dy=dFdy(n);
    vec3 key=direction(vec3(.37,1.75,1.93));
    vec3 fill=direction(vec3(1.56,.87,-.96));
    vec3 strip=direction(vec3(-1.4,1.06,.15));
    vec3 box=normalize(vec3(-.81,.64,.38));
    float slope=dot(n,box);
    float edge=pow(max(0.,1.-abs(n.z)),2.7);
    bool hair=paint.a<.375;
    bool skin=paint.a>=.375&&paint.a<.625;
    bool nail=skin&&paint.a>.54;
    bool kit=paint.a>=.625&&paint.a<.875;
    vec3 diffuse=paint.rgb;
    float energy=max(diffuse.r,max(diffuse.b,diffuse.g));
    float visible=smoothstep(0.,skin?.26:kit?.049:.36,energy);
    float pixel=max(length(dFdx(point)),length(dFdy(point)));
    vec3 noise=vec3(grain(point*534.),grain(point*339.),grain(point*139.4));
    vec3 fade=1.-smoothstep(vec3(.0007,.001,.003),vec3(.0028,.004,.009),vec3(pixel));
    vec3 textureLight=noise*fade;
    float pore=textureLight.x, pits=textureLight.y, fleck=textureLight.z;
    // Differentiate the unfiltered signal. The pixel footprint already
    // uses derivatives, so it only enters the final blend of slopes.
    vec3 relief=vec3(.72,.55,.19)*fade;
    vec3 tilt=vec3(dot(dFdx(noise),relief),dot(dFdy(noise),relief),0.);
    n=normalize(n-tilt*(nail?.028:skin?.23:hair?.07:.17));
    float power=skin?29.:kit?22.:13.;
    vec3 reflections=shine(n,key,power)*vec3(1.,.925,.85);
    reflections+=.43*shine(n,fill,power)*vec3(.87,.92,1.);
    reflections+=.79*shine(n,strip,power*1.31)*vec3(.86,.91,1.);
    float accent=shine(n,box,skin?19.:16.);
    float along=(paint.a-.075)/.245;
    float footprint=fwidth(along);
    // Resolve the two directions of the twill independently. A fold can
    // foreshorten one set of threads past Nyquist while the other stays clear.
    vec2 weave=vec2(dot(point,vec3(4110.,2390.,-1530.)),dot(point,vec3(-750.,4470.,3250.)));
    weave+=vec2(.82,-.64)*noise.z;
    vec2 frequency=max(abs(dFdx(weave)),abs(dFdy(weave)));
    vec2 visibleYarn=1.-smoothstep(vec2(1.32),vec2(3.1),frequency);
    vec3 sheen;
    if(skin) {
        // A broad camera-side reflector catches moving muscle planes.
        // A warmer terminator keeps the edges of fingers translucent.
        float mottling=.028*grain(point*35.31)+.046*fleck;
        float variation=mottling+.081*pore+.055*pits;
        diffuse*=vec3(.997,1.001,1.021)*(.907+.385*slope+variation);
        diffuse*=1.-vec3(.012,.061,.087)*(1.-smoothstep(-.44,.42,slope));
        sheen=.083*reflections+accent*vec3(.112,.093,.074);
        float glint=shine(n,normalize(vec3(.85,.38,.12)),33.);
        sheen+=glint*vec3(.058,.053,.046);
        sheen+=edge*(.065+.102*max(slope,0.))*vec3(1.,.865,.782);
        sheen*=1.+.44*pore+.16*fleck+.37*pits;
        if(nail) {
            // Smooth keratin catches a smaller, brighter softbox.
            diffuse=paint.rgb*(.94+.28*slope);
            sheen=.082*reflections+vec3(.24,.22,.21)*shine(n,box,45.);
        }
    } else if(hair) {
        float strand=curlLight(n,dx,dy,key)+.56*curlLight(n,dx,dy,fill);
        float fringe=curlLight(n,dx,dy,box);
        visible=.29+.71*smoothstep(.004,.021,energy);
        // Each clump carries its own cross-section. Follow the helix
        // with a few narrow highlights, filtered at a distance.
        float phase=6.283185*(along+.032*fleck);
        float fibres=sin(phase*3.6)*(1.-smoothstep(.063,.16,footprint));
        fibres+=.76*cos(phase*7.42+.8)*(1.-smoothstep(.03,.08,footprint));
        fibres*=smoothstep(.0001,.001,footprint);
        diffuse*=vec3(1.24,1.22,1.12)*(1.+.44*fleck+.17*fibres);
        sheen=.021*reflections+vec3(.037,.026,.018)*strand;
        sheen+=vec3(.028,.022,.018)*fringe+.009*edge;
        sheen*=1.+.37*fleck+.59*pore+.37*fibres;
    } else {
        // The satin piping, stretch jersey and matt trouser twill share
        // the colour bake. Keep the ribbing attached to the geometry.
        if(kit) {
            if(diffuse.r>diffuse.b) diffuse*=vec3(.978,.782,.89);
            else diffuse=diffuse*vec3(1.16,1.11,1.07)+vec3(.002,.004,.008)*visible;
        }
        float thread=dot(cos(weave)*visibleYarn,vec2(.46,-.39));
        diffuse*=.935+(kit?.163:.267)*slope+.048*fleck+.146*pore+.13*thread+.071*pits;
        sheen=(kit?.025:.027)*reflections+edge*(kit?.036:.086);
        sheen+=accent*(kit?.018:.048);
    }
    vec3 result=diffuse+visible*sheen;
    // Soft shoulder on bright channels, keeping colour in the highlights.
    vec3 excess=max(result-.78,vec3(0.));
    result=min(result,vec3(.78))+excess/(1.+excess*3.02);
    float dither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
    gl_FragColor=vec4(result*(1.+dither*.021),1.);
    #include <colorspace_fragment>
}`

export function finish() {
  return new ShaderMaterial({vertexShader,fragmentShader,side:DoubleSide})
}
