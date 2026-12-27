import {teamFabric,singletPrint} from './team-kit.js'

// Shader additions for the game only. The editor keeps its dye controls.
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
const parameters=reliefNormals+teamFabric+`
  uniform bool homeDesign;
  uniform sampler2D jersey;
  uniform vec2 shirtTension;
  float gauss(float d,float w) {float t=d/w;return exp(-t*t);}
  float roundedMin(float a,float b,float k){
    float t=max(k-abs(a-b),0.);
    return min(a,b)-t*t*.25/k;
  }
`
const opening=`
  float opening=mix(hemDistance,raised.w,overheadReach);
`
// Cut a continuous rear gusset around the ribcage. Its top disappears
// under the arm binding even when the arm is reaching for the calf.
// Broad bias tape at the armhole eases into a much finer neckline.
const trim=`mix(.006,.023,(1.-smoothstep(.001,.019,opening-scoop)))`
const panels=`
  float gusset=.14*abs(abs(angle)-(2.04-.205*smoothstep(.18,.428,h)));
  float width=.030+.005*sin(23.*h)-.021*smoothstep(.356,.433,h);
  flank=max(gusset-width,h-.438);
  // Connect the neckline to the yoke, keeping the centre back navy.
  float yoke=.537-.64*(az-.078)-h;
  shoulder=max(roundedMin(yoke,.154-az,.009),.420-h);
  float shoulderHigh=.477-.75*(raised.z-.066)-raised.y;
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
  coord.x+=.0025*min(sign(z),0.)*sin(38.*h+theta*11.)*smoothstep(-.052,.09,h);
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
  float elbow=gauss(h-.233,.035)*upper;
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
  float pit=h-.239-.42*x+.0018*sin(169.*x);
  float pinch=elbowBend*upper*smoothstep(-.003,.017,x)*smoothstep(.161,.209,az);
  float crook=pinch*(gauss(pit,.00197)+.40*gauss(pit-.006,.0075));
  float roll=pinch*gauss(pit+.008,.006);
  float elbowRidge=gauss(theta+.033-.27*(h-.181),.055)*gauss(h-.174,.073);
  float extensorSeam=gauss(theta+.064-.24*(h-.184),.021)*gauss(h-.172,.061);
  float headTop=gauss(h-.513,.031)*smoothstep(.122,.189,az);
  float capDip=gauss(h-.419-.13*x,.031)*gauss(theta-.067,.095);
  float neck=smoothstep(.523,.61,h)*(1.-smoothstep(.075,.112,az));
  float neckLine=gauss(az-.026-.43*(h-.556),.009)*smoothstep(.008,.043,x);
  float throat=gauss(az,.021)*gauss(h-.566,.023)*smoothstep(.01,.05,x);
  float armpit=gauss(az-.149,.021)*gauss(h-.385,.064)*gauss(x,.057);
  float lateralDimple=gauss(h-.389-.43*abs(x),.03)*lateral;
  float headSplit=gauss(theta-.037-.24*(h-.416),.014)*gauss(h-.443,.055);
  float capArc=gauss(theta+.036+.53*(h-.36),.046)*gauss(h-.426,.068);
  float insertion=gauss(theta-.017,.048)*gauss(h-.389,.049);
  float roundHead=gauss(h-.486,.044)*gauss(theta-.04,.29);
  float creaseUnder=gauss(h-.384-.36*abs(ax),.024)*gauss(theta,.182);
  float shoulderArea=armArea*smoothstep(.31,.431,h);
  float striation=(.018*tendons+.011*sin(205.*theta+31.*h))*deltoid;
  // The two muscles turn from the humerus in opposite directions at
  // the elbow. Flexion displaces the insertion under the skin.
  float bendLine=theta-.113+.48*(h-.34)-.022*elbowBend;
  float muscleLine=gauss(bendLine,.022)*gauss(h-.323,.069);
  float hump=gauss(bendLine-.058,.067)*gauss(h-.341,.053);
  float turnUnder=gauss(h-.394-.32*x,.016)*gauss(theta-.129,.092);
  float brachialis=gauss(theta-.082+.27*(h-.318),.046)*gauss(h-.333,.049);
  float distal=gauss(theta-.168-.18*(h-.294),.037)*gauss(h-.324,.054);
  float innerTendon=gauss(theta-.218-.32*(h-.31),.073)*gauss(h-.278,.042);
  float olecranon=gauss(theta+.187-.29*(h-.267),.119)*gauss(h-.231,.048);
  float medial=gauss(theta+.087-.31*(h-.286),.044)*gauss(h-.268,.073);
  float elbowPoint=gauss(h-.230,.021)*gauss(theta+.255,.103)*upper;
  // Broad planes around the elbow remain visible at game scale. The
  // narrow tendon and shallow groove resolve only in closer views.
  float elbowPlane=upper*gauss(h-.234,.033)*gauss(theta+.215,.118);
  float tendon=elbowPlane*gauss(theta+.216+.22*(h-.212),.056);
  float wristTendon=gauss(h-.016,.064)*gauss(theta-.047,.087)*upper;
  float clavicleLine=gauss(h-.535-.182*az-.004*sin(60.*az),.005)*smoothstep(.013,.052,x)
    *smoothstep(.003,.028,az)*(1.-smoothstep(.102,.153,az));
  float neckCord=gauss(az-.019-.49*(h-.55),.006)*smoothstep(.012,.049,x)*neck;
  float aboveCollar=gauss(h-.556-.08*az,.009)*smoothstep(.015,.049,x)*gauss(az-.064,.044);
  float triangle=gauss(h-.426,.056)*gauss(theta-.242,.058);
  float recess=gauss(h-.363+.12*x,.037)*gauss(theta-.229,.059);
  skinTone=vec3(.655,.302,.142)*clavicle;
  skinTone+=vec3(.022,.014,.009)*deltoid;
  skinTone*=1.+.059*pores+.019*variation+striation;
  #ifdef TRAMPED_HALL
  // Occlusion below the jaw continues onto the top of the moving neck.
  skinTone*=1.-.43*neck*smoothstep(.563,.637,h)*(.74+.26*smoothstep(-.04,.03,x));
  #endif
  skinTone*=1.-.065*neck+.222*neckLine*neck-.211*throat+.075*bicep-.317*armpit
    -.11*crease+.046*lateralDimple-.097*elbow-.57*crook+.24*roll+.221*headTop;
  skinTone*=1.+.26*tendon-.032*elbowPlane+.084*wristTendon+.355*clavicleLine-.219*aboveCollar+.221*neckCord;
  skinTone*=1.+armArea*(.104*hump-.196*muscleLine-.088*turnUnder
    -.092*headSplit+.159*capArc+.12*insertion-.29*recess+.113*triangle
    +.138*roundHead-.159*creaseUnder-.067*extensor-.108*capDip
    +elbowBend*(.151*elbowRidge-.288*extensorSeam)
    +elbowBend*(.135*brachialis-.174*distal-.133*olecranon+.172*medial-.137*innerTendon));
  skinTone*=mix(vec3(1.),vec3(1.29,1.12,1.017),elbowPoint);
  skinTone*=exp(contours*(1.25-.1*hands)+clamp((1.41-.76*armArea-.49*shoulderArea)*photo,-.205,.201));
  skinTone*=mix(vec3(1.),vec3(1.028,.92,.923),min(1.,.63*elbow+knuckles+.61*tips));
  skinTone*=mix(vec3(1.),vec3(1.045,1.013,1.),hands);
  // Tendons fan out from the wrist toward the four knuckles. The
  // dorsal side of the fist should pick up the elongated window lights.
  float metacarpals=cos((x-.004)*331./(1.-.33*smoothstep(-.115,-.015,h)));
  float backHand=hands*smoothstep(.163,.19,az);
  float gripBand=gauss(-h-.085,.048);
  float bone=backHand*(.193*gripBand+.17*knuckles)*metacarpals;
  float arc=-h-.132+.15*abs(x-.003);
  float joints=gauss(arc,.014)*smoothstep(.159,.185,az);
  float digits=.5+.5*cos((x-.005)*318.);
  float jointCrests=joints*digits;
  float spaces=smoothstep(.086,.142,-h)*(1.-smoothstep(.165,.20,-h))
    *smoothstep(.158,.184,az)*(1.-digits)*(1.-digits);
  skinTone*=1.+bone+.12*smoothstep(.011,.032,x)*knuckles+.28*jointCrests-.315*spaces;
  skinTone*=mix(vec3(1.),vec3(.96,.874,.824),hands);
  // A shallow branching ridge on the back of the hand. Taper toward
  // the knuckles and suppress the detail when it falls below a pixel.
  // Palm creases follow the metacarpals. Their short edges close
  // around the thumb pad as the fingers turn into a fist.
  float grasp=smoothstep(.055,.091,-h)*(1.-smoothstep(.123,.16,-h));
  float palmLine=.0;
  if(h>-.17&&h<-.016&&limb>.78){
    float t=-h;
    float sharp=1.-smoothstep(.0013,.0034,pixel);
    float inside=1.-smoothstep(.161,.18,az);
    float arch=gauss(t-.098-7.*x*x-.27*x,.00134)*gauss(x+.005,.034);
    float transverse=gauss(t-.115+.23*x-.004*cos(84.*x),.00096)*gauss(x+.013,.026);
    float root=gauss(x-.008-4.9*(t-.098)*(t-.098),.0015)*gauss(t-.08,.038);
    float wristLine=gauss(t-.047-.004*cos(52.*x),.0012)*gauss(x,.031);
    palmLine=sharp*inside*(grasp*(arch+.94*transverse+.68*root)+.48*wristLine);
    skinTone*=1.-.243*palmLine+.086*inside*gauss(x-.029,.016)*gauss(t-.072,.03);
  }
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
    skinTone*=1.+ridge*vec3(.139,.213,.221);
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
    skinTone*=1.-.391*cuticle-.21*creases;
  }
  // The print and the rolled binding sit on the same moving jersey.
  // Use the derivatives of angle, continuous through the rear wrap.
  vec2 chartPos=vec2(x-.01,z);
  vec2 chartSlope=vec2(-chartPos.y,chartPos.x)/max(.0004,dot(chartPos,chartPos)*6.2831853);
  vec2 coordinates=vec2(angle/6.2831853+.5/1024.,(h*1000.-79.5)/512.);
  vec2 along=vec2(dot(dFdx(chartPos),chartSlope),dFdx(h)*1.953125);
  vec2 down=vec2(dot(dFdy(chartPos),chartSlope),dFdy(h)*1.953125);
  float tuckPull=shirtTension.x*(.32-1.21*smoothstep(.025,.091,-x));
  float slack=shirtTension.y*(1.+tuckPull);
  float drape=(textureGrad(jersey,coordinates,along,down).r*255.-128.)/24000.;
  drape*=slack*smoothstep(.108,.136,h);
  float pec=gauss(h-.408+.04*az,.059)*gauss(az-.071,.069)*smoothstep(.057,.12,x);
  float stretchLine=gauss(h-.343-1.24*az*az,.012)*smoothstep(.044,.116,x);
  float back=smoothstep(.04,.093,-x);
  float blade=gauss(az-.084+.23*(h-.419),.048)*gauss(h-.422,.078)*back;
  float shoulderShade=gauss(az-.109,.026)*gauss(h-.359+.54*(az-.124),.026)*back;
  textile*=1.+.167*pec-.195*stretchLine+.21*blade-.215*shoulderShade;
  textile*=mix(vec3(.94,.954,.934),vec3(1.10,1.166,.385),max(ink,binding));
  textile*=1.-.18*smoothstep(.104,.157,az)*gauss(h-.373,.092);
  textile*=1.-.208*gauss(h-.335+.15*x,.024)*smoothstep(.04,.112,x);
  textile*=1.+.117*gauss(h-.417,.079)*smoothstep(.057,.12,x);
  float knitGrain=photo*(.53+.15*smoothstep(.27,.42,h))*mix(.035,.84,slack)*(1.-.73*max(ink,binding));
  float wrinkle=clamp(93.*min(drape,0.)+71.*max(drape,0.),-.58,.35);
  textile*=exp(clamp(knitGrain+wrinkle,-.61,.42));
  float seamWidth=max(.00051,aa*.95);
  float seamCoverage=armFinish*.00051/seamWidth;
  float hemLine=gauss(cut-trimWidth+.001,seamWidth)*seamCoverage;
  float hemRoll=gauss(cut-.0021,.0023)*armFinish;
  float stitch=.64+.36*thread((z+.71*h+1.08*x)*2140.);
  float topStitch=gauss(cut-trimWidth-.0018,seamWidth)*seamCoverage;
  float edgeShadow=gauss(cut+.00062,.00188)*armFinish;
  textile*=1.+.26*hemRoll-.26*stitch*topStitch-.19*hemLine;
  skinTone*=1.-.52*edgeShadow;
  float piping=.00138*hemRoll-.00044*hemLine-.00022*topStitch*stitch;
  float tendonRelief=.0024*tendon+.00115*wristTendon+.0014*clavicleLine+.001*neckCord-.001*aboveCollar;
  float height=(.63-.093*hands)*relief+.000082*pores+piping+fabric*.71*drape
    +.00045*photo+.0047*bone+.00173*jointCrests-.00081*spaces-.00051*palmLine
    +(1.-fabric)*tendonRelief+.00029*nail-.000106*creases+.00113*ridge
    -.00131*crook+.0012*roll+armArea*(.0034*hump-.0022*muscleLine-.0011*turnUnder
      -.00081*headSplit+.00186*capArc+.0019*insertion-.0025*recess+.0027*triangle
      -.00078*creaseUnder+.0013*elbowRidge-.00088*extensorSeam
      +elbowBend*(.0026*brachialis-.0024*distal-.0021*olecranon+.002*medial-.0014*innerTendon));
  // Under tension the biceps, elbow crease and axillary fold face
  // forward. Their surface coordinates follow the raised arm mesh.
  if(overheadReach>0.){
    float y=raised.y,lane=raised.z-.152+.055*(y-.72);
    float exposure=smoothstep(.006,.049,raised.x)*smoothstep(.084,.13,raised.z);
    float inner=gauss(lane+.014+.14*(y-.697),.021)*gauss(y-.677,.082);
    float line=gauss(lane-.013+.069*(y-.68),.0065)*gauss(y-.677,.09);
    float deltoidEnd=gauss(y-.587+.72*lane,.017)*gauss(lane-.019,.037);
    float elbowLine=gauss(y-.828-.34*lane,.0047)*gauss(lane,.028);
    float tendonLine=gauss(lane+.006+.143*(y-.873),.0087)*gauss(y-.862,.064);
    float triceps=gauss(lane-.034+.26*(y-.683),.012)*gauss(y-.678,.091);
    float axilla=gauss(raised.z-.143-.08*(y-.481),.014)*gauss(y-.464,.057);
    float pecLine=gauss(raised.z-.11-.238*(y-.421),.008)*gauss(y-.413,.09);
    float axillaEdge=gauss(raised.z-.156-.28*(y-.493),.008)*gauss(y-.473,.073);
    float flexor=gauss(lane-.006-.16*(y-.98),.013)*gauss(y-.969,.081);
    float shape=.33*inner-.2*line-.193*deltoidEnd-.23*elbowLine+.255*tendonLine
      +.194*triceps+.182*pecLine+.165*flexor-.249*axillaEdge;
    float pit=gauss(y-.485,.055)*gauss(raised.z-.157,.032)*gauss(raised.x,.047);
    skinTone*=1.+overheadReach*(shape*exposure-.37*pit-.31*axilla*exposure);
    height+=.011*(shape-.16*axilla)*overheadReach*exposure;
  }
`
const sheen=`
  float f=clamp(dot(normal,geometryViewDir),0.,1.);
  float rim=pow(1.-f,2.8);
  float spec=pow(max(0.,dot(normal,normalize(vec3(-.46,.54,.72)))),8.);
  // Broad grazing reflections on the stretch knit, narrow highlights
  // along the lower rolled edges. Keep near-black fabric richly dyed.
  float shine=pow(max(0.,dot(normal,normalize(vec3(.44,.53,.74)))),25.);
  float foldLight=clamp(drape*207.,0.,1.);
  float seamGloss=hemRoll*.025*(.43+spec)+hemLine*.005;
  vec3 satin=vec3(.94,.965,1.)*clamp(vColor.r,0.,1.)*(.014*shine+.011*foldLight+seamGloss);
  float edgeLight=(.149+.083*max(0.,normal.y)-.086*normal.x)*rim;
  float occlusion=clamp(vColor.r,0.,1.);
  vec3 skinEdge=vec3(1.,.879,.742)*occlusion*(edgeLight+.042*spec);
  vec3 jerseyEdge=vec3(.89,.9,1.)*(.024*rim+.0064*spec)*(1.-.72*ink);
  // Let the underside of the forearm occlude the studio key while the
  // warm floor contributes a little light to its lower contour.
  float lower=smoothstep(.05,.81,-normal.y)*upper;
  float forearm=smoothstep(-.067,.01,h)*(1.-smoothstep(.207,.282,h))*upper;
  outgoingLight+=mix(skinEdge*(1.-.38*hands),jerseyEdge+satin,fabric);
  outgoingLight*=mix(vec3(1.),vec3(.76,.68,.627),lower*(1.-fabric));
  outgoingLight*=1.-forearm*(.087+.158*smoothstep(-.26,.52,-normal.y)
    +elbowBend*(.057+.046*smoothstep(.1,.64,normal.y)));
  #include <opaque_fragment>
`
const roughness='roughnessFactor=mix(.52+.055*hands+.03*pores-.144*nail,.695,fabric)-.13*cord;'

export const skinSurface={parameters,opening,panels,detail,sheen,roughness,trim,waist:singletPrint('homeDesign'),armFinish:'1.'}
export const raiseSkin=`
  #include <normal_fragment_maps>
  normal=emboss(-vViewPosition,normal,height);
`
