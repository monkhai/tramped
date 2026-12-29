// The cut and all yarns stay in the bind pose. Work in millimetres until
// returning the residual height. The tailored mesh carries the actual folds.
export const whites=/* glsl */`
  // A quartic thread has variance radius^2/7. Add the pixel box variance
  // and preserve its area so a fine seam can recede without blinking.
  float castWhiteLine(float d,float radius){
    vec2 span=vec2(dFdx(d),dFdy(d));
    float inv=inversesqrt(radius*radius+(7./12.)*dot(span,span));
    float t=d*inv,q=max(0.,1.-t*t);
    return radius*inv*q*q;
  }

  float castWhiteYarn(float phase){
    float span=fwidth(phase);
    if(span>=3.)return 0.;
    return (1.-smoothstep(1.2,3.,span))*cos(phase);
  }

  // Differentiate around the tube before taking the angle. This removes
  // the wrap discontinuity and skips the trig for unresolved ribbing.
  float castWhiteRibs(vec2 p,float count,float turn){
    float radius2=dot(p,p);
    vec2 slope=count*vec2(-p.y,p.x)/max(1.,radius2);
    float span=abs(dot(slope,dFdx(p))+dFdx(turn))+abs(dot(slope,dFdy(p))+dFdy(turn));
    if(span>=3.||radius2<1.)return 0.;
    float angle=atan(p.y,abs(p.x)<.0001?.0001:p.x);
    return (1.-smoothstep(1.2,3.,span))*cos(count*angle+turn);
  }

  // Four lattice corners per slice. Signed bind coordinates keep the two
  // panels independent without introducing a join through the seat.
  vec4 castWhiteCells(float n){
    vec4 v=fract(n+vec4(0.,.1031,.11369,.21679));
    return fract(87.31*v*(v+1.));
  }
  float castWhiteNap(vec3 p){
    vec3 span=fwidth(p);
    float visible=1.-smoothstep(.43,1.23,max(span.x,max(span.y,span.z)));
    if(visible<=0.)return 0.;
    float n=dot(floor(p),vec3(.1031,.11369,.13787));
    vec3 t=fract(p);
    t=t*t*(3.-2.*t);
    vec4 h=mix(castWhiteCells(n),castWhiteCells(n+.13787),t.z);
    vec2 row=mix(h.xz,h.yw,t.x);
    return visible*(2.*mix(row.x,row.y,t.y)-1.);
  }

  void trousersAt(inout vec3 pigment,inout float rough,inout float bump){
    float side=vRest.z<0.?-1.:1.;
    float leg=smoothstep(.067,.194,-vLeg.y);
    vec3 p=1000.*mix(vRest,vLeg,leg);
    float d=-p.y,z=side*p.z;
    // Follow the pitched waist plane in slacks.py across the tucked
    // singlet. Only the gathered ankle hem uses the signed cloth cut.
    float belt=.9945*(141.-1000.*(vRest.y+.105*vRest.x-.010*vRest.z));
    float ankle=smoothstep(500.,710.,d);
    float edge=mix(belt,1000.*vCut.x,ankle);
    float width=mix(36.,18.,ankle),end=edge-width;
    float aa=max(1.8,.56*fwidth(end));
    float band=1.-smoothstep(-aa,aa,end);
    float channel=castWhiteLine(edge-4.6,.84)+castWhiteLine(edge-.52*width,.76)
      +castWhiteLine(end+3.8,.79);
    float turn=castWhiteLine(end,1.67),lip=castWhiteLine(end+1.8,1.25);

    // The outseam passes behind the knee and eases forward at the ankle.
    // Carry a much narrower pressed crease down the front and back panels.
    float calf=smoothstep(406.,555.,d)*(1.-smoothstep(615.,860.,d));
    float axis=mix(5.,11.*(1.-smoothstep(205.,455.,d))-20.*calf,leg);
    float crown=(d-560.)/74.;
    float centre=89.-27.*smoothstep(120.,460.,d)-11.*smoothstep(570.,786.,d)
      -8.*smoothstep(755.,817.,d)+2.*exp(-crown*crown);
    float outside=smoothstep(-9.,15.,z-centre);
    float bias=.72*sin(.044*d+side)+.46*sin(.081*d-.4*side);
    float seam=p.x-axis+bias+9.*(1.-outside);
    float sewn=(1.-band)*mix(.63*smoothstep(68.,145.,d),1.,outside);
    float join=sewn*castWhiteLine(seam,1.37);
    float welt=sewn*castWhiteLine(seam-2.05,2.04);
    float stitch=.78+.22*castWhiteYarn(2.18*d+.21*bias);
    float thread=sewn*outside*castWhiteLine(seam-3.1,.61)*stitch;
    float fold=z-centre-(.125+.0375*sin(.009*d))*(p.x-axis)-.53*bias;
    float crease=smoothstep(0.,22.,end)*mix(.63-.48*calf,1.,smoothstep(-20.,26.,p.x-axis))
      *(.96*castWhiteLine(fold,2.25)-.57*castWhiteLine(fold+1.95,1.41));
    float rise=(1.-band)*(1.-smoothstep(62.,120.,d))*castWhiteLine(1000.*vRest.z,1.31);

    // Long slubs in the satin, transverse stitching at the elastic.
    vec2 wrap=mix(vec2(p.x-5.,.76*p.z),vec2(p.x-axis,z-centre),ankle);
    float rib=band*castWhiteRibs(wrap,mix(246.,81.,ankle),.034*edge);
    float grain=castWhiteNap(p*vec3(.36,.19,.39));
    float pick=castWhiteYarn(2.77*d+.61*p.z+.83*bias);
    float shade=1.+.033*grain+.013*pick+.025*rib+.045*crease
      -.115*join-.083*thread-.089*rise-.083*channel-.119*turn-.019*band;
    pigment=vec3(.717,.731,.759)*shade;
    rough=.508+.094*band+.028*grain+.036*join+.023*rise;
    bump=.001*smoothstep(0.,2.3,edge)*(.028*grain+.011*pick+.047*rib+.221*crease+.215*welt
      -.128*join-.057*thread-.142*rise-.084*channel+.179*lip-.154*turn);
  }

  void socksAt(inout vec3 pigment,inout float rough,inout float bump){
    vec3 p=1000.*vLeg;
    float side=vRest.z<0.?-1.:1.;
    float x=p.x,d=-p.y-875.,z=side*p.z-41.;
    float edge=1000.*vCut.y;
    float band=1.-smoothstep(14.,19.,edge);
    float hem=castWhiteLine(edge-3.,.88)+.76*castWhiteLine(edge-14.8,1.06);

    // Let the wales turn over the instep. The reinforced heel and the
    // little-toe end of the linking seam have shorter knitting courses.
    float shaft=1.-smoothstep(7.,44.,d+.65*max(0.,x-22.));
    float wale=castWhiteRibs(vec2(x+9.,z),61.,.031*d+.37*side);
    float instep=smoothstep(22.,77.,x)*(1.-smoothstep(151.,177.,x));
    float loops=castWhiteRibs(vec2(55.-d,.69*z),73.,.024*x-.62*side);
    float rib=shaft*(.42+.58*band)*wale+.35*instep*loops;
    float toe=x-165.+.21*z+.0026*z*z+1.14*side;
    float top=1.-smoothstep(54.,70.,d);
    float link=top*castWhiteLine(toe,1.22)*(.85+.15*castWhiteYarn(2.24*z));
    float roll=top*castWhiteLine(toe+1.95,2.05);
    float gore=.76*(x+39.)-.65*(d-18.)+.004*z*z;
    float heel=smoothstep(7.,28.,d)*(1.-smoothstep(-3.,3.,gore));
    float dart=castWhiteLine(gore,1.17)*smoothstep(9.,24.,abs(z))*smoothstep(4.,22.,d);
    float pad=max(heel,max(smoothstep(-2.,2.,toe),1.-top));
    float grain=castWhiteNap(p*vec3(.41,.34,.46));
    float shade=1.+.047*grain+.062*rib-.025*pad-.092*hem-.126*link-.093*dart;
    pigment=vec3(.758,.754,.741)*shade;
    rough=.817+.041*pad+.027*band+.036*grain;
    bump=.001*smoothstep(0.,2.,edge)*(.046*grain+.101*rib-.096*hem+.213*roll-.123*link-.119*dart);
  }
`
