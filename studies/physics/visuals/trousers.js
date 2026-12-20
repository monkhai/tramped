import {MathUtils} from 'three'
const {smoothstep:s,lerp}=MathUtils
const bell=(v,w)=>Math.exp(-v*v/(w*w))
const fold=(v,w)=>.6*bell(v-1.3*w,1.4*w)-bell(v,w)
const turn=Math.PI*2
const softInside=z=>z>.021?z:.0006+.0033*Math.log1p(Math.exp((z-.0006)/.0033))

// Both halves of each raised seam are filtered at screen pixel size.
// Fit and wrinkles follow the garment, including across the bend rings.
const threads=`
  float h=clothUV.y, phi=6.2831853*clothUV.x;
  float front=cos(phi), lateral=sin(phi)*legSign;
  float band=1.-smoothstep(-.104,-.098,h);
  float cuff=smoothstep(.832,.841,h);
  float sewn=smoothstep(-.093,-.089,h)*(1.-smoothstep(.833,.838,h));
  float welt=front-.014-.028*sin(10.*h);
  float along=seam(welt,.025)*.20-.17*seam(welt-.034,.020);
  float stitches=.78+.22*rib(h*1720.);
  float hem=seam(h+.121,.00085)+seam(h+.103,.00075)+seam(h-.843,.00075)+seam(h-.856,.001);
  float edge=seam(h+.096,.001)+seam(h-.838,.001);
  float press=lateral-.076-.028*cos(8.*h);
  float crease=.18*seam(press-.047,.034)-.20*seam(press,.039);
  float crotch=seam(fit.z,.0013)*(1.-smoothstep(.02,.135,h));
  float shade=1.+sewn*(along*smoothstep(.31,.84,lateral)+crease*smoothstep(.14,.25,h))
    -.38*hem*stitches-.35*edge-.33*crotch+.19*seam(h+.094,.0012)
    +.16*seam(h-.836,.0014)+.12*seam(h+.123,.001);
  shade+=.056*rib(phi*137.+2.*cos(25.*h))*(band+cuff);
  shade+=.021*rib(phi*108.+h*1561.)+.023*rib(phi*61.-h*1830.);
  float side=max(0.,lateral);
  float nearHip=exp(-pow(abs(h+.075)*25.,2.));
  float gather=seam(.01*cos(9.*phi+20.*h)+h+.079,.0017);
  shade-=.077*gather*side*nearHip;
  diffuseColor.rgb*=shade;
`

// The cloth is tailored in the original ring coordinates, before the
// leg bends. W is a wrinkle depth in metres, not a post-lighting stripe.
export function fitLeg(thigh,knee,ankle,side,state){
  return (g,rows,stride,material,px,pz)=>{
    material.userData.threads=threads
    material.roughness=.74
    material.bumpScale=.00031
    const {uv,color,position}=g.attributes
    const n=uv.count
    const seat=new Float32Array(n),bend=new Float32Array(n)
    const sin=new Float32Array(stride),cos=new Float32Array(stride)
    for(let j=0;j<stride;j++){
      cos[j]=Math.cos(turn*j/(stride-1));sin[j]=Math.sin(turn*j/(stride-1))
    }
    for(let r=0;r<rows.length;r++){
      const [d,,,,,fan]=rows[r]
      const spread=fan!==undefined?fan-.5:0
      // Maintain textile coordinates over the curved patella and rump.
      // The rings coincide at rest and unroll on the outside of the bend.
      const hip=d===0?spread:Math.sign(d)*.5*(1-s(Math.abs(d),0,d<0?.096:.215))
      const cap=d===.445?spread:Math.sign(d-.445)*.5*(1-s(Math.abs(d-.445),0,.179))
      for(let j=0;j<stride;j++){
        const i=r*stride+j,u=side*sin[j],f=cos[j]
        const flank=s(u,.21,.89),back=Math.max(0,-f),front=Math.max(0,f)
        const axis=.078-.021*s(d,.12,.445)-.016*s(d,.445,.875)
        seat[i]=.107*hip*(.26+.74*back)
        bend[i]=.155*cap*(.16+.84*front)
        const t=d+seat[i]+bend[i]
        const cuff=s(d,.71,.855)*(1-s(d,.86,.9))
        // Loose fold over a fitted elastic cuff. Bring the forward edge
        // down over the sock to continue the line of the extended shin.
        px[i]=lerp(px[i],px[i]*.77-.008,cuff)
        pz[i]=lerp(pz[i],side*axis+(pz[i]-side*axis)*.95,cuff)
        const gather=bell(d+.078,.021)*Math.sin(u*31+f*9+46*d+side)
        const hipPleat=(.0032*fold(t-.037+.09*f-.025*f*f,.010)+
          .0023*fold(t-.074+.047*f,.009)+.0023*fold(t-.029+.119*f,.008))*
            flank*bell(t-.045,.083)
        const crease=.0023*fold(t-.173+.081*u,.011)*front*bell(t-.112,.075)
        const seam=.00068*bell(f,.085)*flank*s(d,-.096,-.081)*(1-s(d,.818,.838))
        const shin=.0024*fold(t-.602-.14*u,.018)*bell(u,.52)*front
          +.0026*fold(t-.710+.057*f,.012)*flank
          +.0014*fold(t-.634+.073*f,.012)*flank
        const kneeFold=(.0032*fold(t-.415+.048*u+.022*f,.009)
          +.0026*fold(t-.456+.045*f-.027*u,.009)
          +.0021*fold(t-.473-.030*f,.010))*(.25+.65*flank+.15*back)
        const gathered=(.0034*fold(t-.785+.033*f-.025*u,.012)
          +.0022*fold(t-.802-.014*f+.016*u,.009)
          +.0019*fold(t-.823-.011*u,.007))*(1-s(t,.817,.838))
        const w=hipPleat+crease+seam+shin+kneeFold+gathered+.0017*gather
        px[i]+=w*f
        pz[i]+=w*sin[j]
        const z=side*pz[i],inside=s(d,.082,.194)
        pz[i]=side*lerp(z,softInside(z),inside)
        // A soft occlusion line where the two calves meet. Tint stays
        // neutral in warm gym light and cooler on the outside of a fold.
        const ao=1-.34*inside*(1-s(z,-.004,.014))-.20*bell(z,.003)*(1-inside)
        const value=ao*(1+w*31-.03*bell(d+.088,.006))
        color.setXYZ(i,color.getX(i)*1.14*value,color.getY(i)*1.175*value,color.getZ(i)*1.221*value)
      }
    }
    // In full tuck the two tangents entering the kneecap rotate by
    // more than two radians. Blend their slopes over the bend rings.
    const start=rows.findIndex(([d])=>d>.399)*stride*3
    const end=rows.findIndex(([d])=>d>.487)*stride*3
    const scratch=new Float32Array(end-start),step=stride*3
    let lastHip=-1,lastKnee=-1
    return ()=>{
      const hipFlex=s(thigh.rotation.z,.12,1.78),kneeFlex=s(-knee.rotation.z,.18,2.38)
      if(hipFlex!==lastHip||kneeFlex!==lastKnee){
        for(let i=0;i<n;i++)uv.array[2*i+1]=rows[(i/stride)|0][0]+seat[i]*hipFlex+bend[i]*kneeFlex
        uv.needsUpdate=true
        lastHip=hipFlex;lastKnee=kneeFlex
      }
      if(kneeFlex>0){
        const p=position.array,f=.30*kneeFlex
        for(let pass=0;pass<7;pass++){
          for(let i=start;i<end;i++)scratch[i-start]=p[i]+f*(p[i-step]+p[i+step]-2*p[i])
          p.set(scratch,start)
        }
      }
      // Compress the underside against the bed in the seated reference.
      // Work in the pelvis frame so the central seam stays continuous.
      if(state.sit>.84){
        const a=-state.lean*Math.PI/180,x=Math.sin(a),y=Math.cos(a)
        const p=position.array
        const pressing=s(state.sit,.84,1)
        for(let i=0;i<p.length;i+=3){
          const h=x*p[i]+y*p[i+1]
          if(h>-.077)continue
          const dy=pressing*.004*Math.log1p(Math.exp((-.110-h)/.004))
          p[i]+=dy*x;p[i+1]+=dy*y
        }
      }
    }
  }
}
