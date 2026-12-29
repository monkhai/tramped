// Integrated relief from the clothing studies. A side seam joins the
// two charts of each garment. Project in bind space so the fibre field
// stretches with the cut, even in a compressed pose.
export const drape=/* glsl */`
  uniform sampler2D textile;

  vec3 threadPanel(vec2 chart,float panel){
    vec2 p=vec2((clamp(chart.x,0.,1.)*.95+.025+panel)/8.,clamp(chart.y,.014,.986));
    return (texture2D(textile,p).rgb*255.-128.)/127.;
  }
  vec3 threadPair(vec2 p,vec2 section,float panel){
    float travel=length(p);
    float front=smoothstep(-.039,.039,p.x);
    float lateral=clamp(.5*p.y/max(.022,travel),-.5,.5);
    vec3 a=threadPanel(vec2(.5-lateral,section.x),panel);
    vec3 b=threadPanel(vec2(.5+lateral,section.x),panel+1.);
    // Keep the last fibres but suppress a second painted side seam.
    return mix(b,a,front)*section.y;
  }
  void registerFold(inout vec3 paint,inout float rough,inout float height,float pants){
    float arm=smoothstep(.04,.84,vCut.z);
    float y=vRest.y;
    vec2 q=vRest.xz;
    q.x-=.016*(1.-smoothstep(.27,.50,y));
    vec2 top=vec2(q.x*.98,q.y);
    float area=smoothstep(.002,.021,vCut.x);
    #ifdef FEMALE_CAST
      // Exclude the study collar and the old short-leg hems.
      float bodice=smoothstep(-.012,.064,y)*(1.-smoothstep(.500,.552,y));
      vec3 plate=threadPair(top,vec2((.623-y)/.759,area*bodice),2.);
      vec2 sleeve=vec2(vArm.x,abs(vArm.z)-.188);
      float forearm=.0025*sign(vRest.z)+.014*sin(21.*vArm.y)*vRest.z;
      vec3 armPlate=threadPair(sleeve,vec2((.528-vArm.y+forearm)/.552,area),4.);
      plate=mix(plate,armPlate,arm*step(.5,sleeveLength));
      // Preserve the front panel between the short hip creases.
      float taut=smoothstep(.022,.086,vRest.x)*(1.-smoothstep(.028,.132,y));
      float strength=1.10-.35*taut;
    #else
      vec3 plate=threadPair(top,vec2((.578-y)/.437,area),0.);
      float t=smoothstep(.015,.177,-vLeg.y);
      vec3 p=mix(vRest,vLeg,t);
      float side=vRest.z<0.?-1.:1.;
      float z=p.z*side;
      float centre=.086-.030*smoothstep(.19,.46,-p.y)-.012*smoothstep(.61,.82,-p.y);
      // Unwrap the two trouser legs independently below the crotch.
      vec2 leg=vec2(p.x+.022*exp(-pow2((p.y+.57)/.125)),z-centre);
      float across=.25+.25*clamp(leg.y/max(.025,length(leg)),-1.,1.);
      float u=mix(.5*top.y/max(.045,length(top)),side*across,t);
      float fall=(.141-p.y)/.965;
      vec3 pressed=mix(threadPanel(vec2(.5+u,fall),7.),threadPanel(vec2(.5-u,fall),6.),
                       smoothstep(-.029,.029,leg.x));
      plate=mix(plate,pressed*area,pants);
      float strength=mix(.86,1.10,pants);
    #endif
    float thread=dot(plate,vec3(1.,-1.44,.44))*.4964;
    float h=plate.g+.509*thread;
    float ridge=plate.b-plate.g-1.149*thread;
    height+=strength*.00275*h;
    paint*=max(.63,1.+strength*.59*thread);
    rough+=.083*ridge-.031*thread;
  }
`
