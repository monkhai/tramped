// Unrolled arm relief in millimetres. The outside of the elbow sits at
// u=0, inner arm at ±168, biceps at +84. The height field and diffuse
// variation occupy the last two cells in the existing surface texture.
// The real-time material lights these details in the deformed frame.
import {armStudy} from './arms.mjs'
import {MathUtils} from 'three'
const {lerp,clamp,smoothstep:s}=MathUtils
const bell=(v,w)=>Math.exp(-v*v/(w*w))

export function relief(size){
  const count=size*size
  const height=new Float32Array(count),light=new Float32Array(count)
  const len=size-12,dx=336/len,dy=792/len
  const pixel=x=>(x+168)/dx+6
  // Monotone in the vertical direction only. Shared end tangents hide
  // joins on the long curves from the wrist to the outside of the elbow.
  function track(shape,w,depth,shade,points){
    const start=points[0][0],end=points.at(-1)[0]
    for(let y=6;y<size-6;y++){
      const h=572-(y-6)*dy
      if(h<=start||h>=end)continue
      let j=0
      while(h>points[j+1][0])j++
      const l=points[Math.max(j-1,0)],a=points[j],b=points[j+1],r=points[Math.min(j+2,points.length-1)]
      const span=b[0]-a[0],t=(h-a[0])/span
      const left=(b[1]-l[1])/(b[0]-l[0]),right=(r[1]-a[1])/(r[0]-a[0])
      let center=lerp(a[1],b[1],t*t*(3-2*t))+span*t*(1-t)*(left*(1-t)-right*t)
      const slope=(b[1]-a[1])/span
      const hairline=shape==='vein'
      const irregular=hairline?.34*Math.sin(h*.15+center*.12)+.14*Math.sin(h*.48):0
      center+=irregular
      const taper=lerp(a[2]??1,b[2]??1,t)
      const width=w*Math.sqrt(1+slope*slope)*(.62+.38*taper)
      const fade=Math.min(27,(end-start)*.30)
      const f=taper*s(h,start,start+fade)*(1-s(h,end-fade,end))
      const x0=Math.max(0,Math.floor(pixel(center-width*4))),x1=Math.min(size,Math.ceil(pixel(center+width*4)))
      for(let x=x0;x<x1;x++){
        const i=y*size+x,u=((x-6)*dx-168-center)/width
        const m=bell(u,1),broad=bell(u,2.1)
        const ring=bell(u-.83,.71)-bell(u+.83,.78)
        if(hairline){
          height[i]+=depth*f*(m-.11*broad)*.72
          light[i]+=shade*f*(.42*m-.254*broad-.92*ring)*.62
        }else{
          height[i]+=depth*f*m
          light[i]+=shade*f*(.90*m+.22*ring)
        }
      }
    }
  }
  // Deltoid heads, brachialis, biceps and the groove to the long triceps.
  const plane=(w,d,light,points)=>track('muscle',w,d,light,points)
  const vein=(w,d,light,points)=>track('vein',w,d,light,points)
  plane(12,2.36,.154,[[351,11,.34],[402,24],[458,36],[491,47],[545,42]])
  plane(7,-1.54,-.147,[[357,17],[394,29],[425,46],[456,58],[499,61],[539,49]])
  plane(10,1.78,.119,[[349,3],[403,4],[457,3],[492,-5],[564,-16]])
  plane(4.5,-.55,-.044,[[362,6],[413,13],[468,23],[514,28]])
  plane(7,-1.45,-.070,[[373,-6],[416,-24],[467,-30],[523,-29]])
  plane(13,1,.068,[[386,-17],[446,-50],[478,-50],[553,-42]])
  plane(9,-1.52,-.145,[[230,3],[278,11],[320,23],[351,28],[392,27]])
  plane(13,1.48,.076,[[230,24],[273,32],[325,44],[398,49]])
  plane(13,1.1,.059,[[262,61],[308,64],[352,76],[408,75],[487,58]])
  plane(7,-1.13,-.11,[[226,-48],[279,-26],[315,-18],[380,-31]])
  plane(10,1.45,.07,[[224,-37],[267,-14],[318,-3],[382,-14]])
  plane(6.8,-.92,-.076,[[186,82],[223,68],[239,62],[247,51],[260,48]])
  // As the arm turns away the two triceps heads emerge on either side
  // of a broad, flatter tendon, tapering down toward the olecranon.
  plane(12,1.72,.124,[[246,-85],[283,-96],[317,-104],[350,-101],[407,-88],[464,-86]])
  plane(8.2,-1.85,-.171,[[246,-82],[294,-82],[326,-80],[360,-76],[404,-60]])
  plane(9.8,1.04,.037,[[264,-37],[301,-46],[344,-54],[383,-40],[430,-30]])
  plane(7.2,-.89,-.064,[[260,-66],[311,-61],[352,-60],[391,-47]])
  plane(11.5,1.46,.079,[[294,34],[322,45],[363,56],[420,59]])
  plane(6,-1.04,-.072,[[259,35],[290,26],[345,23],[383,12]])
  // Long flexors, wrist tendons and the cords across the closed hand.
  plane(11,1.5,.108,[[-14,68],[51,60],[146,46],[189,36],[264,18]])
  plane(7,-1.03,-.10,[[0,49],[72,42],[133,31],[213,13]])
  plane(10,1.29,.082,[[11,-25],[73,-23],[128,-15],[186,5],[227,-7]])
  plane(5,-1.04,-.086,[[-12,-36],[74,-32],[128,-23],[180,-11],[234,-11]])
  plane(8,1.04,.060,[[16,105],[108,97],[165,83],[244,76]])
  plane(8,-.77,-.10,[[-10,120],[61,109],[151,101],[230,126]])
  plane(6,1.1,.074,[[-56,5],[4,9],[37,6],[148,-2],[178,5]])
  for(const [start,x] of [[-57,-43],[-25,-16],[10,6],[48,31]]){
    plane(4,.79,.111,[[-151,start],[-112,start],[-71,x],[-17,x*.68],[37,x*.57]])
    plane(4.5,-.4,-.064,[[-143,start+9],[-101,start+7],[-59,x+7],[-6,x*.63+5]])
  }
  // Vessels have a raised centre, a fine highlight and a softer valley.
  // The subtle secondary branches diverge and merge into a larger ridge.
  vein(1.43,.55,.188,[[184,59,.32],[235,46],[254,44],[271,46],[284,42],[315,44],[339,43],[371,49],[399,53],[431,48,.84],[465,53,.48],[511,68,.21]])
  vein(1.06,.39,.129,[[282,43],[303,54],[319,59],[350,79,.75],[365,85,.29]])
  vein(1.14,.44,.155,[[-93,15,.34],[-71,28],[-46,37],[-19,34],[11,38],[43,33],[65,29],[109,16],[135,19],[153,20],[175,29],[198,40],[237,46,.7],[251,47,.41]])
  vein(1.52,.60,.208,[[-135,-49,.44],[-114,-33],[-82,-15],[-62,-12],[-49,-16],[-13,-10],[10,-2],[44,4],[91,6],[121,17],[147,18,.66]])
  vein(1.21,.44,.159,[[-77,-26,.25],[-43,-17],[-10,-22],[19,-19],[47,-26],[74,-24],[96,-18],[127,-3],[136,4,.36]])
  vein(1.03,.37,.122,[[-92,30,.26],[-68,23],[-51,6],[-22,-10]])
  vein(1.18,.60,.165,[[21,71,.47],[62,73],[87,70],[127,58],[135,50],[171,41],[190,41],[218,44,.45]])
  vein(1.13,.36,.153,[[31,107,.39],[96,92],[136,86],[169,75],[187,77,.65],[215,65,.21]])
  vein(1.53,.55,.162,[[47,-66,.17],[81,-57],[109,-55],[146,-38],[173,-37],[213,-21,.4]])
  vein(.96,.34,.150,[[75,-25],[86,-47],[106,-56],[145,-86,.15]])
  vein(1.28,.35,.112,[[308,-50,.19],[344,-37],[376,-37],[393,-33],[437,-43,.15]])
  // Taper away at the back seam, hand tips and collar. Store mm and
  // log exposure separately, so relief responds even in raking light.
  const skin=armStudy(size)
  const a=Buffer.alloc(count),b=Buffer.alloc(count)
  for(let i=0;i<count;i++){
    a[i]=clamp(Math.round(128+(height[i]+skin.height[i])*40),0,255)
    b[i]=clamp(Math.round(128+(light[i]*1.15+skin.light[i])*361),0,255)
  }
  return [a,b]
}
