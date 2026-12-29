// The torso and hip share one cut of the printed fabric. The horizontal
// coordinate measures distance around the body in the standing pose.
// All widths are filtered before the crystal spacing is varied by row.
export const teamFabric=`
  float dyeNoise(vec2 cell){
    vec3 p=fract(cell.xyx*vec3(.1031,.103,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float pinline(float x,float w){
    float spread=max(.0001,.57*fwidth(x)),r=max(spread,w);
    return (w/r)*(1.-smoothstep(r-spread,r+spread,abs(x)));
  }
  float crystalRows(vec2 grid,float coverage){
    float footprint=max(.024,.47*length(fwidth(grid)));
    grid.y+=dyeNoise(vec2(floor(grid.x),.78));
    float seed=dyeNoise(floor(grid));
    float radius=(.077+.133*seed)*smoothstep(.15,.75,coverage+seed*.61-.31);
    vec2 delta=fract(grid)-.5;
    float bevel=1.-smoothstep(-footprint,footprint,length(delta)-radius);
    return bevel*min(1.,radius/footprint)*(.46+.57*seed);
  }
  float panelWidth(float h){
    return .118+.055*(1.-smoothstep(-.038,.188,h));
  }
  float panelAngle(vec3 p){
    float h=p.y,z=p.z;
    float center=.011-.0235*(1.-smoothstep(-.047,.144,h));
    float theta=atan(.78*z,abs(p.x-center)+.0001);
    // Unwrap about the ribs, then follow the width of the flat panel.
    // A polar angle across the two thigh sockets would double the
    // stripes back on themselves near the leg openings.
    float hip=asin(clamp(z/panelWidth(h),-.98,.98));
    return mix(hip,theta,smoothstep(.108,.206,h));
  }
  vec4 competitionPrint(vec3 p){
    float h=p.y,z=p.z;
    float surface=.134*panelAngle(p);
    // Dark, tapered bars of different lengths show through the rows of
    // silver. Preserve their average dye colour even from the stands.
    float lane=surface*86.+.5;
    float blur=clamp(.52*fwidth(lane),.001,.5);
    float seed=dyeNoise(vec2(floor(lane),.51));
    seed=mix(seed,.5,smoothstep(.5,1.,fwidth(lane)));
    float offset=.027*cos(51.*z)+.057*seed;
    float lengthwise=abs(h-.232)+offset;
    float depth=smoothstep(.12,.133,lengthwise)*(1.-smoothstep(.242,.267,lengthwise));
    float width=.079+.108*seed+depth*(.134+.059*seed);
    float bar=1.-smoothstep(width-blur,width+blur,abs(fract(lane)-.5));
    bar=mix(bar,2.*width,smoothstep(.21,.5,blur));
    vec3 navy=vec3(.008,.018,.047);
    vec3 steel=mix(vec3(.033,.08,.152),vec3(.086,.189,.346),smoothstep(-.103,.494,h));
    float side=smoothstep(.78,.966,abs(z)/panelWidth(h))*(1.-smoothstep(.136,.224,h));
    float tail=smoothstep(-.094,.06,h+.051*(seed-.5))*(1.-side);
    vec3 base=mix(mix(navy,steel,.61+.39*tail),navy,.82*bar*tail);
    // The ice blue pinstripes taper into two crossed mesh insets.
    float arc=abs(h-.229)-.437*abs(z);
    float inset=1.-smoothstep(-.0011,.0011,arc);
    float sparkle=smoothstep(.021,.193,h)*(1.-smoothstep(.466,.56,h));
    float beads=crystalRows(vec2(lane,h*101.),sparkle*(.58+.46*seed));
    base=mix(base,vec3(.127,.14,.213),inset);
    base*=1.-.42*pinline(arc,.0016)+.14*pinline(arc-.0026,.0007);
    return vec4(base,beads*(1.-inset)*tail);
  }
  vec3 waistLight(vec3 colour,vec3 n,vec3 v,vec3 dye,float strength){
    float lamp=max(0.,dot(n,normalize(vec3(-.42,.59,.7))));
    float rim=1.-clamp(dot(n,v),0.,1.);
    vec3 satin=dye*(.72+.61*lamp)+vec3(.029,.044,.097)*(pow(lamp,6.)+.36*rim*rim);
    return mix(colour,satin,strength);
  }
`
// Each cut has its own atlas dimensions and crest placement.
export const chestMark=(size,torso)=>`
  float emblem=texture2D(fiber,(clamp(crest,0.,1.)*127.+.5)/vec2(${size})).r;
  emblem*=front*(${torso})*(1.-smoothstep(.47,.5,max(abs(crest.x-.5),abs(crest.y-.5))));
  textile=mix(textile,vec3(.94,.95,.998),emblem);
`

// Leave room above the trouser waistband for the crossed insets. The
// singlet uses a few silver stitches on the upper ribs with no extra
// specular lobe. The neckline and armholes follow the fitted jersey.
export const singletPrint=training=>`
  if(${training}){
    vec4 dye=competitionPrint(vec3(x,h-.026,z));
    vec2 crest=vec2((-.067-z)/.044,(.443-h)/.041)+.5;
    float silver=smoothstep(.55,.95,dye.a)*smoothstep(.305,.433,h);
    silver*=mix(1.,smoothstep(.51,.9,length(crest-.5)),front);
    textile=mix(dye.rgb,vec3(.49,.68,.89),.35*silver);
    float shoulders=smoothstep(.466,.539,h+.21*az);
    float waist=1.-smoothstep(.13,.217,h);
    textile=mix(textile,vec3(.011,.028,.064),max(shoulders,.74*waist));
    ${chestMark('1792.,1920.','1.-smoothstep(.18,.68,limb)')}
    vec3 tape=mix(vec3(.005,.011,.031),vec3(.031,.056,.116),smoothstep(.002,.017,cut));
    textile=mix(textile,tape,binding);
    textile+=vec3(.092,.16,.258)*pinline(cut-trimWidth+.0027,.00113);
    textile*=1.+.091*weave+.17*cord-.31*join-.27*hem;
    // The studio sweep and its warm edge treatment are fully covered.
    ink=0.;
    binding=0.;
  }
`
