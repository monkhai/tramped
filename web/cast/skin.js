// Scene-linear reflectance, perceptual roughness and height in metres.
// The caller owns lighting, cloth coverage and the world-space bump normal.
export const skin=/* glsl */`
  // Continuous in bind space, including across the arm and leg chart cuts.
  float castSkinField(vec3 p){
    const vec3 k=vec3(.168439,.372713,.729107);
    vec3 f=fract(p);
    f=f*f*(3.-2.*f);
    vec4 n=dot(floor(p),k)+vec4(0.,k.x,k.y,k.x+k.y);
    vec4 a=fract(n),b=fract(n+k.z);
    vec4 pair=mix(fract(a*(a+1.)*91.7),fract(b*(b+1.)*91.7),f.z);
    vec2 row=mix(pair.xy,pair.zw,f.y);
    return 2.*mix(row.x,row.y,f.x)-1.;
  }

  // Joint centres in the unspread hand, little finger through index (mm).
  // Broad pigment changes follow the individual capsules on both sides.
  float castSkinPads(vec2 p,vec4 x,vec4 y,vec2 radius){
    vec4 u=(p.x-x)/radius.x,v=(p.y-y)/radius.y;
    vec4 pad=max(1.-u*u-v*v,vec4(0.));
    return dot(pad,pad);
  }

  // Position the short, unpolished nails in the distal bind frames.
  // This makes the cuticle and pale leading edge follow the grip. The
  // dorsal depth test keeps them off the palm side of the fingertip.
  void castNails(vec3 p,float mm,inout vec3 dye,inout float rough,inout float bump){
    if(p.y<112.||mm>3.8)return;
    vec3 q=vec3(p.x,p.y-25.,188.-p.z);
    vec3 o,axis,lateral;
    vec2 size;
    if(q.x<-30.){
      o=vec3(-39.1,128.,44.3);axis=vec3(-.082,.758,.648);
      lateral=vec3(.994,.108,0.);size=vec2(4.,5.0);
    }else if(q.x<-11.){
      o=vec3(-21.2,153.9,41.8);axis=vec3(-.051,.796,.603);
      lateral=vec3(.998,.064,0.);size=vec2(4.7,5.5);
    }else if(q.x<9.){
      o=vec3(-1.8,169.4,34.7);axis=vec3(-.107,.884,.455);
      lateral=vec3(.993,.120,0.);size=vec2(5.1,5.8);
    }else if(q.x<32.){
      o=vec3(19.7,159.9,34.5);axis=vec3(-.147,.894,.423);
      lateral=vec3(.987,.162,0.);size=vec2(4.8,5.5);
    }else{
      o=vec3(45.4,110.1,40.2);axis=vec3(.304,.94,.158);
      lateral=vec3(0.,-.166,.986);size=vec2(6.1,7.2);
    }
    vec3 d=q-o;
    float side=dot(d,cross(axis,lateral));
    float show=smoothstep(1.4,3.4,side)*(1.-smoothstep(1.3,3.8,mm));
    if(show==0.)return;
    float across=dot(d,lateral),along=dot(d,axis);
    vec2 edge=abs(vec2(across,along))-size+3.1;
    float dist=length(max(edge,0.))+min(max(edge.x,edge.y),0.)-3.1;
    float feather=.24+.49*mm;
    float plate=show*(1.-smoothstep(-feather,feather,dist));
    float rim=show*(1.-smoothstep(.08,.44+feather,abs(dist-.26)));
    float tip=smoothstep(-.69-feather,-.69+feather,along-size.y+.021*across*across);
    vec3 bed=dye*vec3(1.024,1.112,1.188)+vec3(.019,.006,.014);
    dye=mix(dye,mix(bed,vec3(.63,.467,.364),.66*tip),plate)*(1.-.108*rim);
    rough=mix(rough,.352+.048*tip,plate);
    bump+=.000142*plate-.000072*rim;
  }

  void castSkinHand(vec3 p,float weight,float mm,inout vec3 dye,inout float rough,inout float bump){
    const vec4 heads=vec4(-29.7,-14.5,4.7,22.1);
    float back=smoothstep(176.,194.,p.z+7.*smoothstep(10.,34.,abs(p.x-4.)));
    float root=castSkinPads(p.xy,heads,vec4(103.,115.7,121.5,118.3),vec2(15.,19.));
    float middle=castSkinPads(p.xy,vec4(-35.,-18.,2.,23.5),vec4(125.,142.,155.,151.),vec2(11.,12.));
    float end=castSkinPads(p.xy,vec4(-38.,-20.,0.,21.),vec4(143.,168.,181.,173.),vec2(9.,10.));
    float thumb=1.-smoothstep(3.,15.,length(p.xy-vec2(40.,117.)));
    float joint=weight*((.62+.38*back)*(root+.84*middle+.54*end)+.70*thumb);
    dye*=1.-joint*vec3(.025,.145,.094);
    rough+=.023*joint;
    // Across the bent knuckles the skin bunches in short broken arcs.
    // Measure the crease in bind space, then lose its contrast as it
    // becomes narrower than a sample. Keep the palm and nails clear.
    if(p.y>90. && mm<2.7){
      vec4 drift=p.x-vec4(-35.,-18.,2.,23.5);
      vec4 along=p.y-vec4(125.,142.,155.,151.)+drift*(.036*drift+vec4(.17,-.12,.11,-.18));
      vec4 width=max(1.-drift*drift/53.,vec4(0.));
      vec4 reach=abs(along+vec4(.58,-.36,-.95,.34));
      vec4 seam=1.-smoothstep(vec4(.04),vec4(.76+.55*mm),reach);
      seam+=.56*(1.-smoothstep(vec4(.13),vec4(.82+.44*mm),abs(along-2.57)));
      float crease=dot(seam,width*width)*(1.-smoothstep(.48,2.7,mm));
      float shape=crease*weight*smoothstep(154.,178.,p.z);
      dye*=1.-shape*vec3(.15,.21,.20);
      bump-=.000106*shape;
    }

    // The extensor tendons catch the actual light and taper into the knuckles.
    vec4 x=p.x-mix(vec4(-17.,-6.,3.,14.),heads,smoothstep(24.,114.,p.y));
    vec4 ridge=max(1.-x*x/42.,vec4(0.));
    float fan=smoothstep(21.,63.,p.y)*(1.-smoothstep(91.,121.,p.y));
    bump+=weight*back*(.00038*fan*dot(ridge*ridge,vec4(.42,.77,1.,.58))+.00031*root);
  }

  // The second plane stores height in luma and finish in the R-B difference.
  void castSkinFinish(vec3 texel,float weight,inout float rough,inout float bump){
    float height=(dot(texel,vec3(.299,.587,.114))*255.-128.)/72000.;
    bump+=weight*clamp(.54*height,-.00026,.00026);
    rough+=weight*clamp(.19*(texel.r-texel.b),-.035,.035);
  }

  #ifdef FEMALE_CAST
    uniform sampler2D legDetail;
  #endif

  vec3 skinSample(sampler2D plate,vec2 uv,vec2 gx,vec2 gy,float detailGain,float resolved,
                  out vec3 relief){
    // Restore fine contrast without sharpening the old studio light.
    vec3 dye=textureGrad(plate,uv,gx,gy).rgb;
    relief=textureGrad(plate,uv+vec2(0.,.5),gx,gy).rgb;
    vec3 delta=(255.*dye-128.)/150.;
    const vec3 weights=vec3(.27,.63,.10);
    float tone=dot(delta,weights);
    float band=0.;
    if(resolved>0.){
      vec3 local=textureLod(plate,uv,3.6).rgb;
      band=clamp(dot(dye-local,weights)*1.7,-.15,.11)*resolved;
    }
    delta+=detailGain*band-.14*tone;
    return delta;
  }

  void complexionAt(inout vec3 pigment,inout float rough,inout float bump){
    float side=vRest.z<0.?-1.:1.;
    float arm=smoothstep(.08,.86,vCut.z);
    vec3 handPoint=vec3(vArm.x,-vArm.y,side*vArm.z);
    float hand=arm*smoothstep(-.039,.077,handPoint.y);
    float finish=.496+.074*smoothstep(.58,.735,vRest.y);
    #ifdef FEMALE_CAST
      vec3 base=vec3(.571,.257,.151);
      float h=vArm.y;
      float cap=smoothstep(.32,.50,h);
      float elbow=1.-smoothstep(.005,.084,abs(h-.230));
      float forearm=1.-smoothstep(.10,.325,h);
      vec3 armTone=mix(vec3(.533,.241,.141),vec3(.481,.206,.125),forearm);
      armTone-=elbow*vec3(.012,.014,.008);
      base=mix(base,armTone,arm);
      vec3 palm=vec3(.518,.226,.135);
      const vec2 handOrigin=vec2(.727,.067);
      float coverage=smoothstep(.08,.85,vCut.w);
      float d=-vLeg.y;
      // Follow the calf behind the knee. Use the bind side even where the
      // unspread inner thigh crosses the midline.
      vec2 axis=vec2(.011-.038*smoothstep(.12,.56,d)+.023*smoothstep(.57,.87,d),
                     .076-.027*d-.013*smoothstep(.65,.87,d));
      vec2 radial=vec2(vLeg.x,side*vLeg.z)-axis;
      float front=radial.x*inversesqrt(max(dot(radial,radial),1.e-6));
      float knee=(1.-smoothstep(.010,.071,abs(d-.445)))*smoothstep(.24,.91,front);
      vec3 leg=mix(vec3(.502,.219,.133),vec3(.426,.181,.108),smoothstep(.22,.56,d));
      base=mix(base,mix(leg,vec3(.430,.174,.105),knee),coverage);
      finish+=.012*knee*coverage;
      // Stretch the top of the thigh only. The knee sits 296 mm into the plate.
      float along=(d-.149+.061*(1.-smoothstep(.09,.39,d)))/.676;
      // Keep the high-frequency detail on the patella. The reference chart
      // already has a darker complexion over this joint.
      float detailGain=.55;
      coverage*=smoothstep(.012,.10,along)*(1.-smoothstep(.88,.988,along));
      // The charts are disjoint. Choose the arm before differentiating
      // the cylinder, leaving the common texture filter seam-free.
      bool useLeg=arm<=0.;
      if(!useLeg){
        radial=vec2(vArm.x,side*vArm.z)-vec2(.009*elbow-.011*cap,.180+.010*cap);
        along=(.530-h+.049*smoothstep(.24,.56,h))/.580;
        detailGain=.52;
        coverage=arm*smoothstep(.012,.14,along)*(1.-smoothstep(.80,.987,along));
      }
    #else
      vec3 base=vec3(.534,.236,.126);
      vec3 palm=vec3(.453,.188,.116);
      const vec2 handOrigin=vec2(.727,.067);
      float coverage=arm;
      float h=vArm.y;
      float cap=smoothstep(.32,.50,h);
      float elbow=1.-smoothstep(0.,.115,abs(h-.230));
      vec2 axis=vec2(.009*elbow-.011*cap,.180+.010*cap);
      vec2 radial=vec2(vArm.x,side*vArm.z)-axis;
      float lateral=radial.y*inversesqrt(max(dot(radial,radial),1.e-6));
      float outside=smoothstep(-.82,.76,lateral);
      float forearm=1.-smoothstep(.15,.32,h);
      // The outer forearm is more exposed than the protected inner surface.
      vec3 forearmTone=mix(vec3(.395,.172,.097),vec3(.337,.141,.079),outside);
      vec3 upper=mix(vec3(.532,.246,.145),vec3(.528,.234,.122),cap);
      // The dorsal wrist darkens towards the hand. Keep the lighter
      // inner wrist and allow the transition to cross the joint.
      float wristTone=exp(-pow2((h-.008)/.084));
      forearmTone*=1.-wristTone*(.105+.046*outside);
      base=mix(base,mix(upper,forearmTone,forearm),arm);
      finish+=arm*forearm*(.009+.016*outside);
      // Extend the proximal plate over the cap without moving the elbow.
      // Let the bare inner wrist lose the forearm detail a little earlier.
      float along=(.530-h+.049*smoothstep(.24,.56,h))/.580;
      float detailGain=.52-.15*forearm;
      coverage*=smoothstep(.012,.148,along)*(1.-smoothstep(.764,.985,along+.027*(1.-outside)));
    #endif

    float inside=(1.-smoothstep(.155,.185,handPoint.z))*smoothstep(.035,.085,handPoint.y);
    palm+=inside*vec3(.024,.020,.014);
    base=mix(base,palm,hand);
    finish=mix(finish,.511+.012*inside,hand);
    float neck=(1.-smoothstep(.053,.110,abs(vRest.z)))*smoothstep(.534,.601,vRest.y);
    float body=1.-smoothstep(.611,.667,vRest.y);
    base-=neck*body*vec3(.031,.020,.014);
    float ear=smoothstep(.072,.088,abs(vRest.z))*(1.-smoothstep(.008,.055,vRest.x));
    base.r+=.021*ear*smoothstep(.677,.714,vRest.y)*(1.-smoothstep(.762,.808,vRest.y));

    vec3 dx=dFdx(vRest),dy=dFdy(vRest);
    float footprint=sqrt(max(dot(dx,dx),dot(dy,dy)));
    float resolved=1.-smoothstep(.0012,.0044,footprint);
    float flush=body*castSkinField(vRest*48.);
    float grain=0.;
    if(resolved>0.)grain=body*resolved*(1.-.22*hand)*castSkinField(vRest*312.);
    pigment=base*(1.+flush*vec3(.017,-.022,-.027)+(.038+.03*hand)*grain);
    rough=finish+.012*flush-.018*grain;
    bump=.000032*grain;

    // Carry a quiet inner upper-arm or shin sample across the wrist and
    // fingers, independent of the coarser cylindrical forearm chart.
    float wrist=arm*smoothstep(-.064,.049,handPoint.y);
    vec2 plane=handPoint.xy+vec2(.42,.21)*(handPoint.z-.18);
    vec2 handUV=handOrigin+vec2(.037*side,0.)+vec2(2.45,.53)*plane;
    vec2 hx=dFdx(handUV),hy=dFdy(handUV);
    if(wrist>0.){
      vec3 sampleRGB=textureGrad(complexion,handUV,hx,hy).rgb;
      vec3 finishRGB=textureGrad(complexion,handUV+vec2(0.,.5),hx,hy).rgb;
      vec3 detail=clamp((255.*sampleRGB-128.)/150.,vec3(-.19),vec3(.15));
      pigment*=1.+.88*wrist*detail;
      castSkinFinish(finishRGB,.71*wrist,rough,bump);
      castSkinHand(handPoint*1000.,hand,1000.*footprint,pigment,rough,bump);
      if(hand>.95)castNails(handPoint*1000.,1000.*footprint,pigment,rough,bump);
    }

    // Differentiate the cylinder before atan so the cut cannot select a coarser mip.
    vec3 chart=vec3(radial,.5*along);
    vec3 du=dFdx(chart),dv=dFdy(chart);
    if(coverage>0.){
      // Front / outside / back / inside. Offset opposite limbs slightly.
      float angle=atan(radial.y,abs(radial.x)<1.e-7?1.e-7:radial.x);
      vec2 uv=vec2(angle*.159154943+.016*side,chart.z);
      vec2 slope=vec2(-radial.y,radial.x)*(.159154943/max(dot(radial,radial),1.e-6));
      vec2 gx=vec2(dot(slope,du.xy),du.z),gy=vec2(dot(slope,dv.xy),dv.z);
      vec3 relief,delta;
      #ifdef FEMALE_CAST
        if(useLeg){
          delta=skinSample(legDetail,uv,gx,gy,detailGain,resolved,relief);
          delta*=1.-.29*knee;
        }else
      #endif
      {
        delta=skinSample(complexion,uv,gx,gy,detailGain,resolved,relief);
      }
      pigment*=exp(coverage*clamp(delta,vec3(-.55),vec3(.31)));
      castSkinFinish(relief,coverage,rough,bump);
    }
  }
`
