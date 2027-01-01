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
float grain(vec3 p) {
    vec3 cell=floor(p);
    vec3 d=fract(p);
    d=d*d*(3.-2.*d);
    vec4 v=dot(cell,vec3(1.,57.,113.))+vec4(0.,57.,113.,170.);
    vec4 a=fract(v*.1031);
    vec4 b=fract((v+1.)*.1031);
    a*=a+33.33;
    b*=b+33.33;
    vec4 s=mix(fract((a+a)*a),fract((b+b)*b),d.x);
    vec2 r=mix(s.xz,s.yw,d.y);
    return mix(r.x,r.y,d.z)-0.5;
}
void main() {
    vec3 n=normalize(normalView);
    if(!gl_FrontFacing)n=-n;
    vec3 key=direction(vec3(1.23,1.46,1.48));
    vec3 fill=direction(vec3(1.31,0.74,-1.22));
    vec3 strip=direction(vec3(-1.4,1.06,0.41));
    float edge=pow(max(0.,1.-abs(n.z)),2.4);
    float group=paint.a;
    bool hair=group<0.375;
    bool skin=group>=0.375&&group<0.625;
    bool kit=group>=0.625&&group<0.875;
    vec3 diffuse=paint.rgb;
    float energy=max(diffuse.r,max(diffuse.b,diffuse.g));
    float visible=smoothstep(0.,skin?0.28:kit?0.052:0.37,energy);
    float power=skin?19.:kit?17.:hair?16.:10.;
    vec3 reflections=shine(n,key,power)*vec3(1.,0.914,0.81);
    reflections+=0.45*shine(n,fill,power)*vec3(0.84,0.91,1.);
    reflections+=0.75*shine(n,strip,power*1.26)*vec3(0.86,0.91,1.);
    float intensity=skin?0.075:kit?0.026:hair?0.067:0.019;
    if(hair) visible=0.32+0.68*smoothstep(0.004,0.013,energy);
    float rim=skin?0.163:kit?0.052:hair?0.021:0.091;
    vec3 sheen=intensity*reflections+edge*rim*vec3(1.,0.98,0.936);
    vec3 roll=normalize(vec3(-.78,.73,.41));
    float accent=shine(n,roll,skin?10.:16.);
    float slope=dot(n,roll);
    float pixel=max(length(dFdx(point)),length(dFdy(point)));
    float pore=grain(point*534.)*(1.-smoothstep(.0007,.0028,pixel));
    float fleck=grain(point*139.4)*(1.-smoothstep(.003,.009,pixel));
    if(skin) {
        float variation=0.046*grain(point*36.)+0.055*fleck+0.099*pore;
        diffuse*=vec3(1.,1.023,1.044)*(0.975+0.185*slope+variation);
        // A large overhead reflector picks up muscle planes even as
        // the primary baked key moves to the far side of the body.
        sheen+=accent*vec3(.135,.109,.083);
        sheen*=1.+0.36*pore+0.21*fleck;
    } else if(hair) {
        diffuse*=vec3(1.21,1.19,1.12)*(1.+0.31*fleck);
        sheen+=vec3(.044,.033,.017)*accent;
    } else {
        if(kit) {
            if(diffuse.r>diffuse.b) diffuse*=vec3(0.96,0.768,0.89);
            else diffuse=diffuse*vec3(1.24,1.18,1.13)+vec3(.006,.007,.009)*visible;
        }
        float weave=sin(point.y*2840.)*sin(dot(point.xz,vec2(2300.,-1940.)));
        diffuse*=1.+.057*fleck+.15*pore+.067*weave*(1.-smoothstep(.00042,.00134,pixel));
        sheen+=accent*(kit?.021:.036);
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
