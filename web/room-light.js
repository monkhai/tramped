// All architectural geometry is baked into gym coordinates. Only the
// varnish needs the camera position. Neither finish needs a reflection
// camera, a frame buffer, or a second pass over the athlete.
function finish(material,key,fragment){
  material.customProgramCacheKey=()=>key
  material.onBeforeCompile=shader=>{
    const varying='varying vec3 roomPoint,roomEye;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
      'roomPoint=position;roomEye=cameraPosition-modelMatrix[3].xyz;\n#include <begin_vertex>')
    shader.fragmentShader=varying+shader.fragmentShader.replace('#include <opaque_fragment>',
      fragment+'\n#include <opaque_fragment>')
  }
  return material
}

// Intersect the reflected view with the window wall. Rough varnish blurs
// the large blocks of colour. Fall back to the baked diffuse light when
// looking down or away from that wall.
export function varnish(material,{back,windowCentres,sill,ground,windowHeight,door,bench,matX,roomWidth},lane=false){
  // A reflected ray can cross several runway bays before reaching the
  // windows. Wrap the hit point, not the camera or the floor geometry.
  const wrap=lane?`x-=${roomWidth.toFixed(2)}*floor(x/${roomWidth.toFixed(2)}+.5);`:''
  return finish(material,'tramped-maple-'+back+'-'+lane,`
    vec3 sight=normalize(roomPoint-roomEye);
    float along=max(.0,(roomPoint.z-(${back.toFixed(2)}))/max(.18,-sight.z));
    float x=roomPoint.x+sight.x*along;
    ${wrap}
    float y=abs(sight.y)*along;
    float blur=.065+.074*along;
    float windowX=min(abs(abs(x)-${windowCentres[0].toFixed(2)}),abs(abs(x)-${windowCentres[1].toFixed(2)}));
    float opening=1.-smoothstep(1.26-blur,1.26+blur,windowX);
    float lo=${(sill-ground).toFixed(2)},hi=lo+${windowHeight.toFixed(2)};
    float sky=opening*smoothstep(lo-blur,lo+blur,y)*(1.-smoothstep(hi-blur,hi+blur,y));
    float leaf=abs(x-${door.toFixed(2)});
    float door=1.-smoothstep(.89-blur,.89+blur,leaf);
    float blue=1.-smoothstep(1.15-blur,1.23+blur,y-door);
    float benches=1.-smoothstep(2.32-blur,2.47+blur,abs(x+${(-bench).toFixed(2)}));
    float angle=1.-clamp(abs(sight.y),.0,1.);
    float sheen=smoothstep(.19,.58,-sight.z)*angle*angle;
    sheen*=1.-smoothstep(${(roomWidth/2-1.5).toFixed(2)},${(roomWidth/2+.5).toFixed(2)},abs(x));
    // Let the individual boards break up the highlight.
    float strength=.65+.75*diffuseColor.g;
    vec3 reflection=mix(vec3(.80,.70,.61),vec3(.088,.141,.231),blue);
    reflection=mix(reflection,vec3(.39,.173,.055),blue*benches);
    // The vertical glints lean with the viewing angle. They narrow
    // towards the doorway where the floor is less out of focus.
    float metal=exp(-min(leaf,abs(leaf-.865))*4./blur);
    float mats=1.-smoothstep(.77-.62*blur,.79+.62*blur,abs(x-${matX.toFixed(2)}));
    float streaks=.045*abs(sin(16.*x))+(.116+.070*metal)*door;
    streaks+=.105*mats*(1.-smoothstep(.71,.94,y))+.043*benches*(.5+.5*cos(24.*y));
    float intensity=.096+.114*exp(-y*2.)+streaks;
    outgoingLight=mix(outgoingLight,reflection,intensity*strength*sheen);
    outgoingLight+=vec3(.80,.75,.68)*metal*sheen*.35*(1.-smoothstep(.9,3.,y));
    outgoingLight+=vec3(.59,.68,.79)*sky*sheen*strength;
  `)
}

// Grain and shallow seams on the padded vinyl and maple bleachers.
// Both move with the room and filter out before they can shimmer.
export function joinery(material,{ground,back,matX,bench,roomWidth},lane=false){
  const width=lane?'.75':'.76',offset=lane?'0.':'.29'
  return finish(material,'tramped-joinery-'+ground+'-'+back+'-'+lane,`
    vec3 p=roomPoint-vec3(.0,${ground.toFixed(2)},${back.toFixed(2)});
    vec2 uv=vec2(abs(p.x)>${(roomWidth/2-.2).toFixed(2)}?p.z:p.x,p.y);
    float size=max(length(dFdx(uv)),length(dFdy(uv)));
    float grain=sin(57.*uv.x+11.*sin(47.*uv.y))+sin(103.*uv.y-9.*uv.x);
    float grainFade=1.-smoothstep(.008,.033,size);
    if(p.y<1.46 && outgoingLight.b>outgoingLight.r){
      float ripples=sin(173.*uv.x+5.*sin(19.*uv.y))*.014*grainFade;
      float seam=abs(fract((p.x-${offset})/${width}+.5)-.5)*${width};
      float attenuation=1.-smoothstep(.00,.03+size,seam);
      float panel=step(p.z,.184)*step(.11,p.y)*step(p.y,1.21);
      float highlight=exp(-abs(p.y-1.19)*56.);
      float cloth=1.+ripples+.012*grain*grainFade;
      cloth+=panel*(.10*highlight-.29*attenuation-.17*exp(-abs(p.y-.094)*22.));
      // Contact behind the folded mats, and their stitched edges.
      float matDistance=abs(p.x-${matX.toFixed(2)});
      float edge=max(matDistance-.78,max(.0,p.y-.82));
      cloth-=panel*.30*exp(-max(.0,edge)*9.);
      if(p.z>.3 && matDistance<.87 && p.y<.85){
        float fold=fract(p.y/.206);
        cloth*=.79+.24*smoothstep(.03,.62,fold)+.12*exp(-abs(fold-.795)*18.);
      }
      outgoingLight*=cloth;
    }
    if(p.y<1.44 && abs(p.x+${(-bench).toFixed(2)})<2.47 && p.z>.18 && outgoingLight.r>outgoingLight.b*2.){
      float wave=sin(3.3*p.x)+.3*sin(11.*p.x);
      float grainLine=sin(261.*p.y+wave*2.)+sin(502.*p.y+wave+2.*p.x);
      outgoingLight*=.95+.05*grainLine*(1.-smoothstep(.003,.012,size))
                          +.023*grain*grainFade+.046*sin(11.*p.y+6.*p.x);
    }
  `)
}
