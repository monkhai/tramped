// Short creases between the mesh folds. Distances across the pattern are
// in metres. A tapered pair of ridges meets at the point where cloth is
// pulled tight. The shading normal follows the stretched material in 3D.
export const pleats=`
  float creaseLine(float d,float width){
    float t=d/width;
    return (.72*t-.71)*exp(-.51*t*t);
  }
  vec2 pressedFolds(vec2 tex,float side,vec2 bend){
    float h=tex.y,phi=tex.x*6.2831853;
    float f=cos(phi),u=sin(phi)*side,flank=smoothstep(.48,.88,u);
    float d=h-.005*side;
    float skew=.006*sin(5.2*f+.81*side);
    float hip=0.,knee=0.,ankle=0.,waist=0.;
    if(h>-.098 && h<.252){
      // Hip flexion pulls the side panel into narrow radiating tucks.
      float x=d-.115+skew;
      float fan=creaseLine(x-.138*f+.062,.0036)
        +.82*creaseLine(x-.092*f+.042,.003)
        +.96*creaseLine(x-.041*f+.019,.0034)
        +.61*creaseLine(x+.014*f-.008,.0027)
        +.72*creaseLine(x+.093*f-.036,.0039)
        +.46*creaseLine(x+.168*f-.075,.0047);
      hip=fan*flank*bend.x*smoothstep(-.415,.019,f)*(1.-smoothstep(.306,.454,f))
        *smoothstep(.014,.086,h)*(1.-smoothstep(.158,.238,h));
      float arc=d+.091;
      float elastic=cos(54.*u+28.*f+arc*48.)+.64*cos(82.*u-66.*f+arc*75.+1.);
      float waistline=smoothstep(-.098,-.087,h)*(1.-smoothstep(-.082,-.025,h));
      float pull=creaseLine(u-.477-1.89*arc+.22*arc*arc,.035)
        +.62*creaseLine(u-.809-1.31*arc,.046)+.55*creaseLine(u-.24+1.77*arc,.028);
      waist=elastic*waistline*.27*(1.-.79*bend.x)+pull*smoothstep(.36,.84,f)*smoothstep(-.096,-.082,h)
        *(1.-smoothstep(-.031,.083,h))*(1.-.58*bend.x);
    }
    if(h>.288 && h<.59){
      // The knee gathers on the sides of the kneecap. As the leg
      // straightens they relax into a few broad diagonal lines.
      float release=1.-bend.y;
      float r=d-.43-.005*sin(6.*f);
      // Across the bend the extended pattern spans more than one
      // course at the same bone distance. Run opposing folds up the
      // thigh and calf from the pinch, leaving the kneecap clear.
      float cap=d-.445+.0045*sin(4.7*f+side*.52);
      float ridge=.0029+.0027*(1.-smoothstep(.12,.57,f));
      float thigh=.83*creaseLine(cap+.115-.033*f-.025*f*f,ridge)
        +creaseLine(cap+.103-.085*f-.029*f*f,.92*ridge)
        +.78*creaseLine(cap+.092-.136*f-.014*f*f,ridge)
        +.53*creaseLine(cap+.082-.219*f,.94*ridge);
      float shin=.66*creaseLine(cap-.113+.041*f+.039*f*f,ridge)
        +.87*creaseLine(cap-.093+.084*f+.006*f*f,.86*ridge)
        +.73*creaseLine(cap-.084+.174*f,.83*ridge);
      float pinch=thigh*(1.-smoothstep(-.066,-.028,cap))+shin*smoothstep(.033,.07,cap);
      float longer=creaseLine(r-.055*u+.048*u*u,.0054)*smoothstep(.02,.41,f)*smoothstep(.26,.66,u)
        +.44*creaseLine(r-.050-.043*u,.0065)*smoothstep(.32,.84,f)
        +.43*creaseLine(r-.019+.043*f,.0048)*flank;
      knee=(pinch*flank*smoothstep(-.14,.17,f)*(1.-smoothstep(.42,.86,f))*bend.y
        +release*longer)*smoothstep(.288,.346,h)*(1.-smoothstep(.524,.588,h));
    }
    if(h>.59 && h<.84){
      float r=h-.788-.009*sin(3.*phi+12.*h);
      float slack=h+.006*side+.003*sin(5.*u+side+.68);
      float crease=(creaseLine(slack-.717-.055*u-.04*u*u,.0043)
        +.73*creaseLine(slack-.691-.071*u+.018*u*u,.0051))
        *(1.-smoothstep(-.02,.53,u));
      crease+=.94*creaseLine(slack-.748+.073*u-.011*u*u,.004)
        *smoothstep(.057,.47,u);
      ankle=(creaseLine(r+.052*f-.023*u,.004)*flank+.78*creaseLine(r-.033*f+.02,.0036)
        +.53*creaseLine(r+.058-.073*u,.0055)*smoothstep(.1,.75,-u))
        *smoothstep(.67,.755,h)*(1.-smoothstep(.805,.84,h))*(.4+.38*max(flank,f));
      ankle+=.58*crease*bend.y*smoothstep(.25,.87,f)*smoothstep(.628,.686,h);
    }
    float shadow=hip*.54+waist*.39+knee*(.36+.23*bend.y)+ankle*.36;
    float heights=hip*.00244+waist*.0012+knee*(.00144+.00105*bend.y)+ankle*.00147;
    return vec2(shadow,heights);
  }
`
export const raiseCloth=`
  #include <normal_fragment_maps>
  vec2 gather=pressedFolds(clothUV,legSign,jointFold);
  float drawDistance=1.-smoothstep(.0024,.012,length(fwidth(-vViewPosition)));
  float yarnRelief=swatchLight(trouserUV);
  float sourceGrain=filament(fit,clothUV,legSign);
  float grip=mix(1.,.26,jointFold.x*(1.-smoothstep(.13,.272,clothUV.y)));
  normal=emboss(-vViewPosition,normal,drawDistance*(gather.y+
    clamp(.0017*yarnRelief+.0023*sourceGrain*grip,-.00032,.00033)));
`
