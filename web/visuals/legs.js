import {MathUtils} from 'three'
import {waistRise} from '../../pose/trousers.js'
import {waistSection} from './female.js'
const {smoothstep:s,lerp}=MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// Distances and radii are in millimetres. The first column runs down
// the leg from the hip, followed by front/back radius, half breadth
// and fore/aft offset. The final sections close inside the sock.
const sections=[
  [70,117,89,3],[116,107,87,9],[168,100,81,11],
  [218,93,76,12],[280,84,67,11],[331,75,59,9],
  [373,67,53,7],[405,59,48,4],[430,57,48,2],
  [451,56,47,-1],[474,52,46,-6],[498,51,46,-10],
  [536,56,51,-17],[571,58,53,-19],[607,56,50,-19],
  [658,48,44,-17],[718,37,34,-13],[770,31,29,-10],
  [797,30,28,-8],[813,31,29,-7],[818,34,33,-7],[847,37,34,-6],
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
    // Bridge the two thighs just below the pivot, then follow each
    // quadriceps independently. Tuck the high edge inside the bodice.
    const join=s(d,.021,.14)
    const ring=waistSection(-d)
    const foot=s(d,.790,.82)
    for(let j=0;j<stride;j++){
      const i=r*stride+j,f=cos[j],u=side*sin[j],front=Math.max(0,f),back=Math.max(0,-f)
      // Continue the fitted waist into the hip. The upper edge nests
      // inside the bodice, even when the abdomen folds forward.
      const h=waistRise(d,f)-d
      const sectionAtHip=h===-d?ring:waistSection(h)
      const inset=1-.17*s(h,.098,.129)
      const topX=sectionAtHip.center+sectionAtHip.depth*f*inset
      const topZ=sectionAtHip.width*u*inset
      const seat=back*(.008*bell(u-.35,.34)-.0032*bell(u,.136))*bell(d-.024,.062)
      const hipX=topX-seat-.019*front*s(d,-.006,.088)
      const hipZ=u>0?topZ:.052*u*s(d,-.045,.026)
      // Shape each head of the quadriceps, the patella and the two
      // offset calf bellies. The tibial ridge continues to the instep.
      const quad=front*(.009*bell(d-.219,.115)*bell(u-.21,.45)
        +.010*bell(d-.354,.052)*bell(u+.49,.29))
        +.0074*bell(d-.246,.094)*s(u,.42,.95)
      const hamstring=back*(.0045*bell(d-.257,.108)*bell(u+.3,.39)
        +.0036*bell(d-.356,.082)*bell(u-.64,.22))
      const knee=.0087*bell(d-.435,.029)*bell(u,.392)*front
        +.0047*bell(d-.433,.026)*bell(f-.22,.34)
        -.0041*bell(d-.451,.025)*back
      const calf=back*(.0072*bell(d-.572,.056)*bell(u+.36,.38)
        +.0044*bell(d-.544,.062)*bell(u-.45,.31))
        +.0037*bell(d-.579,.054)*s(-u,.39,.95)
      const shin=.0036*bell(d-.618,.116)*bell(u+.13,.19)*front
      const ankle=.0043*bell(d-.803-.008*u,.016)*bell(f+.12,.43)
        +.0037*bell(d-.743,.064)*bell(u,.28)*back
      const relief=quad+hamstring+knee+calf+shin+ankle
      const limbX=offset+(depth+relief)*f
      const limbZ=axis+(width+relief)*u
      z[i]=side*lerp(hipZ,limbZ,join)
      // The front stretches smoothly across the tops of both thighs.
      // Allow the two surfaces to separate below the leg bindings.
      const bridge=s(d,.02,.052)*(1-s(d,.086,.114))*s(f,.08,.46)
        *(1-s(Math.abs(z[i]),.003,.051))
      const panel=.095-10.4*Math.max(0,d-.052)**2
      x[i]=lerp(lerp(hipX,limbX,join),panel,bridge)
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
export const legSurface=(panel='')=>`
  float d=clothUV.y;
  float phi=6.2831853*clothUV.x;
  float forward=cos(phi),outside=sin(phi)*legSign;
  // The inner edges overlap in the bind pose. Keep the signed width so
  // the binding stays level through the overlap as the feet move apart.
  float sideWidth=fit.z*legSign;
  float frontSide=smoothstep(-.04,.051,fit.x);
  // A diagonal front opening and a fuller back meet at the side seam.
  float rearCut=.119-.136*smoothstep(.029,.176,sideWidth);
  float frontCut=.102-.119*smoothstep(-.012,.155,sideWidth);
  float line=mix(rearCut,frontCut,frontSide);
  float flex=jointFold.x;
  float folded=mix(.128,.106,frontSide)-mix(.064,.05,frontSide)*smoothstep(.012,.173,sideWidth);
  float cut=mix(-fit.y-line,d-folded,flex);
  float aa=max(.0004,.54*fwidth(cut));
  float brief=1.-smoothstep(-aa,aa,cut);
  float ankle=d-.808-.0035*forward;
  float top=max(.0003,.55*fwidth(ankle));
  float sock=smoothstep(-top,top,ankle);
  legSkin=1.-brief-sock;
  float pressure=seam(cut,.002);
  float elastic=seam(cut+.004,.0031);
  vec3 suitPoint=fit;
  suitPoint.y=mix(fit.y,-d,.86*flex*(1.-smoothstep(0.,.07,fit.y)));
  vec4 printDye=competitionPrint(suitPoint);
  hipDye=mix(printDye.rgb,vec3(.66,.79,.975),.75*printDye.a);
  ${panel}
  vec3 suit=hipDye;
  float gather=cut+.012+.004*sin(33.*fit.z+18.*fit.x);
  float folds=seam(gather,.005)-seam(gather+.005,.004);
  suit*=1.+.048*folds+.045*rib(2024.*fit.y)*rib(1451.*fit.z);
  suit=mix(suit,vec3(.011,.024,.052),elastic*.9);
  suit*=1.-.24*seam(cut+.008,.0008);
  // Use the rest angle and a fraction of the opening hinge. Material
  // stretches over the cap without sliding the calf as the knee flexes.
  float across=mix(1.-clothUV.x,clothUV.x,.5+.5*legSign);
  float along=mix(-fit.y,d,.37);
  vec2 st=vec2(8.5+751.*across,1024.+1024.*clamp((along-.032)/.84,.001,.999))/vec2(1536.,2048.);
  float height=(texture2D(fiber,st).r-.50196)*.006375;
  float contour=(texture2D(fiber,st+vec2(.5,0.)).r-.50196)*.7064;
  float kneecap=exp(-pow(abs(along-.44)/.052,2.));
  float bent=jointFold.y;
  float blush=kneecap*(.32+.68*max(0.,forward));
  float instep=exp(-pow(abs(ankle+.015)/.017,2.));
  float ridge=exp(-pow(abs(outside+.15)/.19,2.))*smoothstep(.15,.95,forward);
  float tendon=exp(-pow(abs(d-.63)/.124,2.))*ridge;
  float taut=1.-.54*bent*kneecap;
  float pit=smoothstep(.24,.88,-forward);
  float fold=along-.449+.006*outside+.002*sin(6.*outside);
  float hollow=pit*exp(-pow(abs(fold)/.019,2.));
  float crease=pit*seam(fold,.00185)*(.58+.42*bent);
  float grain=fract(52.982*fract(dot(floor(vec2(phi*55.,d*795.)),vec2(.06711,.005837))))-.5;
  grain*=1.-smoothstep(.0015,.004,fwidth(d));
  vec3 tone=vec3(.655,.302,.142);
  tone*=vec3(1.+.037*blush,1.-.136*blush,1.-.101*blush);
  tone*=exp(contour*1.24*taut+.065*grain);
  tone*=1.+.045*tendon-.064*instep-.12*hollow-.24*crease;
  tone*=1.-.116*seam(cut-.002,.0038)-.085*seam(ankle+.002,.003);
  legRelief=legSkin*(height*taut+.00012*grain-.0012*crease-.0016*hollow)
    +.00026*folds+.0014*elastic-.00064*pressure+.00075*seam(ankle-.004,.003);
  vec3 knit=vec3(.97,.958,1.)*(1.+.055*rib(phi*79.)+.036*rib(d*1610.));
  knit*=1.-.21*seam(ankle,.001)-.117*seam(ankle-.006,.00078);
  diffuseColor.rgb*=mix(mix(tone,suit,brief),knit,sock)*(1.-.12*pressure);
`
