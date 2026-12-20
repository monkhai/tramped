// Shader additions for the game only. The dyes, printed sweep and their
// coordinates still come from the editable kit in pose/leotard.js.
export const reliefNormals=`
  // A height gradient in metres, transported in the triangle's current
  // frame. Derivatives are of height rather than unwrapped UV, so the
  // seam and the inside of the elbow cannot flip the highlight.
  vec3 emboss(vec3 point,vec3 n,float h){
    vec3 a=dFdx(point),b=dFdy(point);
    vec3 r=cross(b,n),s=cross(n,a);
    float det=dot(a,r);
    vec3 delta=(r*dFdx(h)+s*dFdy(h))*sign(det)/max(abs(det),1.e-9);
    return normalize(n-delta*inversesqrt(1.+5.*dot(delta,delta)));
  }
`
const parameters=reliefNormals+`
  float gauss(float d,float w) {float t=d/w;return exp(-t*t);}
  float roundedMin(float a,float b,float k){
    float t=max(k-abs(a-b),0.);
    return min(a,b)-t*t*.25/k;
  }
`
const opening=`
  // Continuous armholes follow the deltoid, widening into the side
  // seam below the armpit. Never extend the singlet onto the biceps.
  float edgeLine=.158-.044*smoothstep(.332,.467,h)+.020*smoothstep(.478,.551,h);
  float cutSide=.351-h+.74*sqrt(x*x+.00028)+.33*smoothstep(.371,.467,h);
  float opening=roundedMin(edgeLine-az,cutSide,.034);
  opening=roundedMin(opening,(.42-limb)*.20,.022);
  opening=mix(opening,min(.044,(.39-limb)*.22),1.-smoothstep(.299,.349,h));
  opening=mix(opening,min(raised.w,(.56-limb)*.16),overheadReach);
`
// Cut a continuous rear gusset around the ribcage. Its top disappears
// under the arm binding even when the arm is reaching for the calf.
const panels=`
  float gusset=.14*abs(abs(angle)-(2.04-.205*smoothstep(.18,.428,h)));
  float width=.030+.005*sin(23.*h)-.021*smoothstep(.356,.433,h);
  flank=max(gusset-width,h-.438);
  // Connect the neckline to the yoke, keeping the centre back navy.
  float yoke=.533-.98*(az-.079)-h;
  shoulder=max(roundedMin(yoke,.154-az,.009),.420-h);
  float shoulderHigh=.50-.94*(raised.z-.074)-raised.y;
  shoulder=mix(shoulder,shoulderHigh,overheadReach);
`
const detail=`
  float tricep=smoothstep(.229,.362,h)*(1.-smoothstep(.398,.494,h));
  float extensor=gauss(h-.127,.084);
  float ax=x+.002+.014*tricep+.007*extensor-.004*(1.-smoothstep(-.086,-.042,h));
  float lat=az-.186+.016*tricep+.010*(1.-smoothstep(-.083,.009,h));
  float theta=atan(ax,lat)/6.2831853;
  float upper=smoothstep(.25,.77,limb)*(1.-smoothstep(.508,.56,h));
  float armArea=upper*smoothstep(-.158,-.122,h)*(1.-fabric);
  vec2 coord=vec2(.5+theta,(.572-h)/.792);
  coord.y=clamp(coord.y,0.,1.);
  coord.x+=.006*sign(z)*sin(38.*h+theta*11.)*smoothstep(-.052,.09,h);
  vec2 detailUV=(vec2(1542.5)+756.*coord)/vec2(3072.,2304.);
  float relief=(texture2D(fabricDetails,detailUV).r-.50196)*.006375*armArea;
  float contours=(texture2D(fabricDetails,detailUV+vec2(.25,0.)).r-.50196)*.7064*armArea;
  float photo=skinSample(fit,normalize(fitNormal),smoothstep(.28,.77,limb));

  // Separate the diffuse red in a warm joint from the much less
  // saturated overhead reflection. Pores disappear below a pixel.
  vec2 metric=vec2((x+.8*z),h-.16*x);
  float pixel=length(fwidth(metric));
  float visibility=1.-smoothstep(.0013,.0037,pixel);
  float pores=(noiseAt(floor(metric*895.))-.5)*visibility;
  float variation=.50*sin(32.*z+31.*x+67.*h)+.26*sin(104.*x+56.*h+3.*sin(58.*z));
  float elbow=gauss(h-.233,.031)*upper;
  float bicep=smoothstep(.008,.061,x)*gauss(h-.35,.078)*upper;
  float lateral=smoothstep(.168,.224,az);
  float deltoid=gauss(h-.481,.079)*smoothstep(.125,.211,az);
  float tendons=sin(94.*theta+2.*sin(12.*h-3.*theta));
  float hands=1.-smoothstep(-.114,-.034,h);
  float knuckles=gauss(h+.125,.019)*hands;
  float tips=smoothstep(.187,.231,-h);
  float crease=gauss(h-.235-.12*x,.006)*smoothstep(.022,.053,x);
  // The inside elbow folds across the biceps insertion. A narrow seam
  // sits just above the fuller wrist extensor as the arm closes.
  float pit=h-.227-.21*x+.11*(az-.19)+.003*sin(84.*x);
  float pinch=elbowBend*upper*smoothstep(.005,.041,x)*smoothstep(.16,.19,az);
  float crook=pinch*(gauss(pit,.0026)+.43*gauss(pit-.006,.008));
  float roll=pinch*gauss(pit+.011,.009);
  float neck=smoothstep(.523,.61,h)*(1.-smoothstep(.075,.112,az));
  float neckLine=gauss(az-.026-.43*(h-.556),.009)*smoothstep(.008,.043,x);
  float throat=gauss(az,.021)*gauss(h-.566,.023)*smoothstep(.01,.05,x);
  float armpit=gauss(az-.149,.021)*gauss(h-.385,.064)*gauss(x,.057);
  float lateralDimple=gauss(h-.393+.47*x,.021)*lateral;
  float striation=(.024*tendons+.011*sin(205.*theta+31.*h))*deltoid;
  // Broad planes around the elbow remain visible at game scale. The
  // narrow tendon and shallow groove resolve only in closer views.
  float elbowPlane=upper*gauss(h-.234,.033)*gauss(theta+.215,.118);
  float tendon=elbowPlane*gauss(theta+.216+.22*(h-.212),.056);
  float wristTendon=gauss(h-.016,.064)*gauss(theta-.047,.087)*upper;
  float clavicleLine=gauss(h-.549-.129*az,.005)*smoothstep(.013,.052,x)
    *(1.-smoothstep(.109,.179,az));
  skinTone=vec3(.674,.317,.145)*clavicle;
  skinTone+=vec3(.022,.014,.009)*deltoid;
  skinTone*=1.+.071*pores+.023*variation+striation;
  skinTone*=1.-.065*neck+.222*neckLine*neck-.211*throat+.075*bicep-.317*armpit
    -.11*crease-.026*lateralDimple-.097*elbow-.45*crook+.18*roll;
  skinTone*=1.+.295*tendon-.056*elbowPlane+.088*wristTendon+.136*clavicleLine;
  skinTone*=exp(contours*(1.38-.11*hands)+clamp(1.52*photo,-.212,.201));
  skinTone*=mix(vec3(1.),vec3(1.028,.92,.923),min(1.,.63*elbow+knuckles+.61*tips));
  skinTone*=mix(vec3(1.),vec3(1.045,1.013,1.),hands);
  // Tendons fan out from the wrist toward the four knuckles. The
  // dorsal side of the fist should pick up the elongated window lights.
  float metacarpals=cos((x-.004)*331./(1.-.33*smoothstep(-.115,-.015,h)));
  float backHand=hands*smoothstep(.162,.193,az);
  float gripBand=gauss(-h-.085,.048);
  float bone=backHand*(.152*gripBand+.187*knuckles)*metacarpals;
  float arc=-h-.132+.15*abs(x-.003);
  float joints=gauss(arc,.011)*smoothstep(.159,.185,az);
  float digits=.5+.5*cos((x-.005)*318.);
  float jointCrests=joints*digits;
  float spaces=smoothstep(.086,.142,-h)*(1.-smoothstep(.165,.20,-h))
    *smoothstep(.158,.184,az)*(1.-digits)*(1.-digits);
  skinTone*=1.+bone+.12*smoothstep(.011,.032,x)*knuckles+.223*jointCrests-.245*spaces;
  skinTone*=mix(vec3(1.),vec3(.95,.853,.816),hands);
  // A shallow branching ridge on the back of the hand. Taper toward
  // the knuckles and suppress the detail when it falls below a pixel.
  float ridge=.0;
  if(h<.065 && h>-.146 && limb>.8){
    float side=sign(z);
    float band=smoothstep(.179,.194,az)*smoothstep(-.146,-.111,h)*(1.-smoothstep(.021,.065,h));
    float line=x+.002+.0035*sin(h*73.+side*.59)+.008*sin(h*28.-.62);
    float bridge=x-.009+.41*(h+.092)+.003*cos(94.*h);
    float branch=x+.017-.38*(h+.109)+.003*sin(h*77.+side);
    float v=gauss(line,.0024)*(1.-smoothstep(.02,.035,abs(x)));
    v=max(v,gauss(bridge,.0021)*gauss(h+.086,.036));
    v=max(v,gauss(branch,.002)*gauss(h+.089,.034));
    ridge=v*band*(1.-smoothstep(.0019,.0059,pixel));
    skinTone*=1.+ridge*vec3(.125,.181,.196);
  }
  // The last phalanges already curve inward in the relaxed mesh.
  // Work in their bind frame so the nail beds follow each grip.
  float nail=.0,cuticle=.0,creases=.0;
  if(h<-.129 && limb>.8){
    float shortFinger=1.-smoothstep(-.028,-.021,x);
    float ring=smoothstep(-.027,-.019,x)*(1.-smoothstep(-.007,-.001,x));
    float index=smoothstep(.013,.019,x);
    float axis=.0054-.0382*shortFinger-.0196*ring+.0202*index;
    float end=.224-.039*shortFinger-.008*ring-.006*index;
    float cap=.15+.012*shortFinger+.003*ring;
    float tip=-h-end;
    float dorsal=smoothstep(cap-.005,cap-.001,az+.58*tip);
    vec2 coord=vec2((x-axis)/(.00585-.001*shortFinger),tip/.0071);
    float distanceToNail=length(coord*coord);
    nail=(1.-smoothstep(.78,1.21,distanceToNail))*dorsal;
    cuticle=gauss(distanceToNail-1.15,.31)*dorsal;
    // The thumbnail turns perpendicular to the other four nail beds.
    vec2 thumb=vec2((az-.145-.17*(h+.151))/.0072,(h+.151)/.0077);
    float plate=length(thumb*thumb),top=smoothstep(.0428,.0451,x);
    nail+=top*(1.-smoothstep(.80,1.17,plate));
    cuticle+=top*gauss(plate-1.18,.29);
    float j=-h-.165+.015*shortFinger+.16*abs(x-axis);
    creases=(gauss(j,.00081)+.7*gauss(j+.003,.00062)+.8*gauss(tip+.017,.00061))
      *smoothstep(.154,.173,az);
    skinTone*=mix(vec3(1.),vec3(1.13,1.28,1.43),nail);
    skinTone*=1.-.31*cuticle-.155*creases;
  }
  // Shallow transverse gathers tie the jersey to the rolled waist.
  float tension=h+.016*cos(23.*z+.5+9.*h)+.008*sin(38.*x-22.*z);
  float fold=(gauss(tension-.191,.004)-.78*gauss(tension-.183,.006))+
    (gauss(tension-.23,.006)-.82*gauss(tension-.222,.008))*.7;
  textile*=1.+.13*fold+.05*gauss(h-.337,.015);
  textile*=mix(vec3(.94,.954,.934),vec3(1.10,1.166,.385),max(ink,binding));
  textile*=1.-.18*smoothstep(.104,.157,az)*gauss(h-.373,.092);
  textile*=1.-.27*gauss(h-.335+.15*x,.024)*smoothstep(.04,.112,x);
  textile*=1.+.16*gauss(h-.417,.079)*smoothstep(.057,.12,x);
  textile*=exp(clamp(1.41*photo,-.30,.24));
  float piping=.00069*gauss(cut-.0026,.0021)*armFinish;
  float tendonRelief=.0019*tendon+.00083*wristTendon+.00074*clavicleLine;
  float height=(.63-.093*hands)*relief+.000025*pores+piping+fabric*.00063*fold
    +.00039*photo+.0039*bone+.0012*jointCrests-.00064*spaces
    +(1.-fabric)*tendonRelief+.00029*nail-.000106*creases+.00074*ridge
    -.00131*crook+.0012*roll;
  // Under tension the biceps, elbow crease and axillary fold face
  // forward. Their surface coordinates follow the raised arm mesh.
  if(overheadReach>0.){
    float y=raised.y,lane=raised.z-.156+.045*(y-.72);
    float exposure=smoothstep(.006,.049,raised.x)*smoothstep(.084,.13,raised.z);
    float inner=gauss(lane+.014+.14*(y-.697),.021)*gauss(y-.677,.082);
    float line=gauss(lane-.013+.069*(y-.68),.0065)*gauss(y-.677,.09);
    float deltoidEnd=gauss(y-.587+.72*lane,.017)*gauss(lane-.019,.037);
    float elbowLine=gauss(y-.828-.34*lane,.0047)*gauss(lane,.028);
    float tendonLine=gauss(lane+.006+.143*(y-.873),.0087)*gauss(y-.862,.064);
    float shape=.207*inner-.131*line-.122*deltoidEnd-.17*elbowLine+.174*tendonLine;
    float pit=gauss(y-.485,.055)*gauss(raised.z-.157,.032)*gauss(raised.x,.047);
    skinTone*=1.+overheadReach*(shape*exposure-.42*pit);
    height+=.009*shape*overheadReach*exposure;
  }
`
const sheen=`
  float f=clamp(dot(normal,geometryViewDir),0.,1.);
  float rim=pow(1.-f,2.8);
  float spec=pow(max(0.,dot(normal,normalize(vec3(-.46,.54,.72)))),8.);
  float edgeLight=(.21+.11*max(0.,normal.y)-.12*normal.x)*rim;
  float occlusion=clamp(vColor.r,0.,1.);
  vec3 skinEdge=vec3(1.,.879,.742)*occlusion*(edgeLight+.063*spec);
  vec3 jerseyEdge=vec3(.89,.9,1.)*(.029*rim+.0094*spec)*(1.-.72*ink);
  // Let the underside of the forearm occlude the studio key while the
  // warm floor contributes a little light to its lower contour.
  float lower=smoothstep(.05,.81,-normal.y)*upper;
  float forearm=smoothstep(-.067,.01,h)*(1.-smoothstep(.207,.282,h))*upper;
  outgoingLight+=mix(skinEdge*(1.-.38*hands),jerseyEdge,fabric);
  outgoingLight*=mix(vec3(1.),vec3(.69,.622,.59),lower*(1.-fabric));
  outgoingLight*=1.-forearm*(.086+.178*smoothstep(-.26,.52,-normal.y)
    +elbowBend*(.105+.065*smoothstep(.1,.64,normal.y)));
  #include <opaque_fragment>
`
const roughness='roughnessFactor=mix(.52+.055*hands+.03*pores-.144*nail,.695,fabric)-.13*cord;'

export const skinSurface={parameters,opening,panels,detail,sheen,roughness}
export const raiseSkin=`
  #include <normal_fragment_maps>
  normal=emboss(-vViewPosition,normal,height);
`
