import {MathUtils} from 'three'
const {smoothstep:s,lerp}=MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// Distances and radii are in millimetres. The first column runs down
// the leg from the hip, followed by front/back radius, half breadth
// and fore/aft offset. The final sections close inside the sock.
const sections=[
  [70,118,88,4],[116,108,86,10],[168,101,82,12],
  [218,96,78,12],[280,87,70,11],[335,77,61,8],
  [374,69,55,6],[409,62,50,3],[445,59,48,0],
  [473,55,47,-6],[499,54,48,-12],[543,59,54,-19],
  [576,60,55,-21],[615,56,51,-20],[669,47,43,-17],
  [725,37,35,-13],[769,32,31,-10],[797,31,30,-8],
  [813,32,31,-7],[818,34,33,-7],[847,37,34,-6],
  [872,39,35,-4],[887,36,33,-3],[904,24,26,-3],[915,1,1,0]
]
function section(d){
  let k=0
  while(k<sections.length-2&&d>sections[k+1][0])k++
  const a=sections[k],b=sections[k+1],l=sections[Math.max(0,k-1)],r=sections[Math.min(k+2,sections.length-1)]
  const span=b[0]-a[0],t=MathUtils.clamp((d-a[0])/span,0,1)
  return [1,2,3].map(j=>{
    const m=(b[j]-l[j])/(b[0]-l[0]),n=(r[j]-a[j])/(r[0]-a[0])
    return .001*(a[j]*(1-t)**2*(1+2*t)+b[j]*t*t*(3-2*t)+span*t*(1-t)*((1-t)*m-t*n))
  })
}

// Fit before the fingers sample either shin. The hinge rings and the
// grip compression stay live, but there is no waistband or trouser cuff.
export function fitLegs(rows,stride,side,x,z,tucked,piked,color,cos,sin){
  for(let r=0;r<rows.length;r++){
    const d=rows[r][0],axis=.078-.021*s(d,.12,.445)-.016*s(d,.445,.875)
    const [depth,width,offset]=section(d*1000)
    const hip=s(d,-.105,.050),join=s(d,.042,.145)
    const innerLip=1-s(d,-.125,-.110)
    const foot=s(d,.790,.82)
    for(let j=0;j<stride;j++){
      const i=r*stride+j,f=cos[j],u=side*sin[j],front=Math.max(0,f),back=Math.max(0,-f)
      // Continue the fitted waist into the hip. The upper edge nests
      // inside the bodice, even when the abdomen folds forward.
      const rear=.080+.052*hip
      const pelvis=.011*(1-hip)+f*(.087+.04*hip)
      const topX=(f<0?rear*f+.012*(1-hip):pelvis)*(1-.19*innerLip)
      const topZ=(.116+.063*hip)*u*(1-.155*innerLip)
      const seat=back*(.009*bell(u-.35,.32)-.0032*bell(u,.136))*bell(d-.036,.061)
      const hipX=topX-seat,hipZ=u>0?topZ:.041*u*s(d,-.045,.026)
      // Shape each head of the quadriceps, the patella and the two
      // offset calf bellies. The tibial ridge continues to the instep.
      const quad=.0067*bell(d-.195,.124)*bell(u-.16,.45)*front
        +.0082*bell(d-.352,.051)*bell(u+.47,.29)*front
        +.0041*bell(d-.242,.102)*s(u,.36,.91)
      const knee=.0063*bell(d-.44,.033)*bell(f-1,.115)
        +.0044*bell(d-.436,.028)*bell(f-.18,.39)-.003*bell(d-.457,.027)*back
      const calf=back*(.0053*bell(d-.568,.056)*bell(u+.28,.36)
        +.0031*bell(d-.554,.067)*bell(u-.47,.31))
      const shin=.0026*bell(d-.627,.129)*bell(u+.115,.175)*front
      const ankle=.0037*bell(d-.805-.008*u,.019)*bell(f+.12,.43)
      const relief=quad+knee+calf+shin+ankle
      const limbX=offset+(depth+relief)*f
      const limbZ=axis+(width+relief)*u
      x[i]=lerp(hipX,limbX,join)
      z[i]=side*lerp(hipZ,limbZ,join)
      // Bare skin gives under a palm without pulling folds down the calf.
      tucked[i]=-.00265*bell(d-.623,.056)*bell(Math.atan2(u,f)-.29,.92)
      piked[i]=-.00335*bell(d-.662,.053)*bell(Math.atan2(.53*f+.85*u,-.85*f+.53*u),.86)
      const inside=s(d,.057,.182)*(1-s(side*z[i],-.002,.015))
      const light=(1-.21*inside)*(1-.075*back*bell(d-.446,.047))*(1+.046*foot)
      color.setXYZ(i,light,light,light)
    }
  }
}

// The side of the leg opening stretches across the hip fan in a deep
// bend. Continue the elastic onto the thigh as those rings unfold.
export const legSurface=`
  float d=clothUV.y;
  float phi=6.2831853*clothUV.x;
  float forward=cos(phi),outside=sin(phi)*legSign;
  float sideWidth=abs(fit.z);
  float frontSide=smoothstep(-.04,.051,fit.x);
  float lower=.133-.153*smoothstep(.034,.184,sideWidth);
  float upper=.115-.146*smoothstep(.009,.177,sideWidth);
  float line=mix(lower,upper,frontSide);
  float flex=jointFold.x;
  float folded=.139-.057*smoothstep(.006,.174,sideWidth);
  float cut=mix(-fit.y-line,d-folded,flex);
  float aa=max(.0004,.54*fwidth(cut));
  float brief=1.-smoothstep(-aa,aa,cut);
  float ankle=d-.808-.0035*forward;
  float top=max(.0003,.55*fwidth(ankle));
  float sock=smoothstep(-top,top,ankle);
  legSkin=1.-brief-sock;
  float pressure=seam(cut,.002);
  float elastic=seam(cut+.004,.0031);
  vec3 suit=vec3(.008,.021,.079);
  suit=mix(suit,vec3(.038,.113,.311),elastic*.75);
  suit*=1.-.24*seam(cut+.008,.0008);
  float kneecap=exp(-pow(abs(d-.442)/.055,2.));
  float blush=kneecap*(.38+.62*max(0.,forward));
  float instep=exp(-pow(abs(ankle+.015)/.018,2.));
  float ridge=exp(-pow(abs(outside+.15)/.19,2.))*smoothstep(.15,.95,forward);
  float tendon=exp(-pow(abs(d-.629)/.123,2.))*ridge;
  float grain=fract(52.982*fract(dot(floor(vec2(phi*55.,d*795.)),vec2(.06711,.005837))))-.5;
  vec3 tone=vec3(.646,.302,.15);
  tone*=vec3(1.+.022*blush,1.-.089*blush,1.-.096*blush);
  tone*=1.+.035*tendon-.048*instep+.059*grain*(1.-smoothstep(.0015,.004,fwidth(d)));
  tone*=1.-.063*seam(cut-.003,.004)-.07*seam(ankle+.002,.003);
  vec3 knit=vec3(.97,.958,1.)*(1.+.055*rib(phi*79.)+.036*rib(d*1610.));
  knit*=1.-.21*seam(ankle,.001)-.117*seam(ankle-.006,.00078);
  diffuseColor.rgb*=mix(mix(tone,suit,brief),knit,sock)*(1.-.12*pressure);
`
