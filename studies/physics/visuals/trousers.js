import {Euler,MathUtils} from 'three'
const {smoothstep:s,lerp}=MathUtils
const bell=(v,w)=>Math.exp(-v*v/(w*w))
const fold=(v,w)=>.57*bell(v-1.26*w,1.24*w)-bell(v,w)
const turn=Math.PI*2
const softInside=z=>z>.021?z:.0006+.0033*Math.log1p(Math.exp((z-.0006)/.0033))

// Cast a ray from the shin axis through the folded garment. Store just
// the local hand targets at rig creation. No runtime raycast or body
// collision is added to the simulation. Each leg has its own actual folds.
function gripSurface(rows,stride,fixedX,fixedZ,neutral,change,cos,sin,side,folded){
  const rings=[]
  for(let r=0;r<rows.length;r++){
    const d=rows[r][0]-.445
    if(d<.05||d>.35)continue
    const axis=.057-.016*s(d,0,.43),x=[],z=[]
    for(let j=0;j<stride;j++){
      const i=r*stride+j,fold=neutral[i]+change[i]*folded
      x.push(fixedX[i]+fold*cos[j]+.021)
      z.push(softInside(side*(fixedZ[i]+fold*sin[j]))-axis)
    }
    const radii=new Float32Array(stride)
    for(let j=0;j<stride;j++){
      const f=cos[j],u=sin[j]
      let result=0
      for(let i=1;i<stride;i++){
        const a=x[i-1],b=z[i-1],dx=x[i]-a,dz=z[i]-b
        const det=f*dz-u*dx
        if(Math.abs(det)<1e-10)continue
        const t=(u*a-f*b)/det
        if(t<0||t>1)continue
        result=Math.max(result,(a*dz-b*dx)/det)
      }
      radii[j]=result
    }
    rings.push({d,axis,radii})
  }
  return (d,a,pad)=>{
    const f=Math.cos(a),u=Math.sin(a)
    const phase=((a/turn)%1+1)%1*(stride-1)
    const j=Math.min(stride-2,Math.floor(phase))
    let r=1
    while(r+1<rings.length&&d>rings[r].d)r++
    const hit=({radii})=>lerp(radii[j],radii[j+1],phase-j)
    const left=rings[r-1],right=rings[r]
    const t=MathUtils.clamp((d-left.d)/(right.d-left.d),0,1)
    const radius=lerp(hit(left),hit(right),t)+pad
    const lateral=lerp(left.axis,right.axis,t)+u*radius
    return [-.021+f*radius,.0012+.003*Math.log1p(Math.exp((lateral-.0012)/.003))]
  }
}

// Pressed seams, topstitch and the woven surface follow the unwrapped
// cloth, including the rings that appear during knee and hip flexion.
const threads=`
  float h=clothUV.y, phi=6.2831853*clothUV.x;
  float front=cos(phi), lateral=sin(phi)*legSign;
  float band=1.-smoothstep(-.104,-.098,h);
  float cuff=smoothstep(.835,.841,h);
  float sewn=smoothstep(-.093,-.089,h)*(1.-smoothstep(.833,.838,h));
  // Move the seam round the outer radius of a deep bend. The bone axis
  // itself collapses to a point and would leave a sharp V in the thread.
  float route=.284*jointFold.y*exp(-pow(abs(h-.445)/.098,2.))
    -.196*jointFold.x*exp(-pow(abs(h)/.103,2.));
  float welt=front-.011-.025*sin(9.*h)-route;
  float stitches=.84+.16*rib(h*1910.);
  float along=seam(welt-.016,.019)*.112-.185*seam(welt+.016,.016)
    -.112*seam(welt-.049,.009)*stitches;
  along*=1.-.84*jointFold.x*(1.-smoothstep(.034,.179,h));
  along*=1.-.76*jointFold.y*(1.-smoothstep(.012,.063,abs(h-.445)));
  float hem=seam(h+.121,.00074)+seam(h+.103,.00075)+seam(h-.843,.00063)+seam(h-.856,.001);
  float edge=seam(h+.096,.00116)+seam(h-.838,.00136);
  float press=lateral-.108-.029*cos(6.4*h)-.40*(1.-smoothstep(.026,.158,h));
  float crease=(.159*seam(press-.023,.019)-.139*seam(press+.004,.022))
    *max(smoothstep(-.1,.45,front),smoothstep(.101,.197,h));
  float crotch=seam(fit.z,.00105)*smoothstep(-.103,-.098,h)*(1.-smoothstep(.05,.142,h));
  float shade=1.+sewn*(along*smoothstep(.32,.84,lateral)+crease)
    -.48*hem*stitches-.35*edge-.148*crotch+.18*seam(h+.094,.0014)
    +.184*seam(h-.836,.0015)+.132*seam(h+.123,.001);
  shade+=.085*rib(phi*151.+2.*cos(25.*h))*(band+cuff);
  float yarn=phi*89.+h*1264.;
  shade+=.032*rib(yarn)+.027*rib(phi*113.-h*2040.)+.017*rib(2180.*h)*rib(phi*22.);
  vec2 mesh=floor(vec2(cos(phi)*49.+sin(phi)*55.,h*735.+phi*6.));
  float fuzz=fract(52.982*fract(dot(mesh,vec2(.06711,.005837))))-.5;
  shade+=.082*fuzz*(1.-smoothstep(.001,.004,fwidth(h)));
  diffuseColor.rgb*=shade;
`

// Two fitted patterns, measured from the waistband. Tension changes with
// the joint. A tucked gymnast stretches the seat and front of the knee,
// gathering the surplus at the hip crease and the back of the knee.
function sculpt(d,t,u,f,side,folded){
  const face=Math.max(f,0),back=Math.max(-f,0)
  const flank=s(u,.13,.83),inside=s(-u,.26,.77)
  const panel=bell(u-.40,.68)*face
  const skew=side*.005
  let relief=0
  if(d<.31){
    const pleat=s(d,-.099,-.088)*(1-s(d,.021,.115))
    const gather=.0010*bell(d+.088,.014)*Math.sin(35*u+f*23-51*d+.69*side)
    const pulls=(.0051*fold(u-.575-1.94*(d+.063)+.58*d*d,.059)
      +.0041*fold(u-.410+1.68*(d+.071),.061)
      +.0027*fold(u-.201+1.81*(d+.059),.073)
      +.0030*fold(u-.772+1.02*(d+.080),.053))*face
    relief+=gather+pulls*pleat
    // Tension from the fork to the outer thigh. Keep the uninterrupted
    // satin on the front of the quadriceps between the fold families.
    const fork=(.0062*fold(d-.095+.129*u-.025*u*u+skew,.009)
       +.0035*fold(d-.124+.083*u+.023*u*u,.009)
       +.0026*fold(d-.158+.080*u-skew,.012))*bell(u-.05,.54)*face*bell(d-.09,.09)
    if(folded){
      // Several short creases leave the same pinch at the outside hip.
      // Their different slopes let them open across the side panel,
      // then vanish where the cloth is taut over the seat.
      const fan=(.0049*fold(t-.072-.098*f-.024*f*f+skew,.0067)
        +.0041*fold(t-.091-.060*f+.019*f*f,.0061)
        +.0059*fold(t-.112-.021*f+.014*f*f-skew,.0064)
        +.0037*fold(t-.133+.021*f-.009*f*f,.0076)
        +.0021*fold(t-.166+.066*f,.011))*flank*bell(f+.13,.461)*bell(t-.108,.086)
      const wrap=.0016*fold(t+.009+.087*f,.014)*flank*bell(t-.026,.063)
      relief+=.30*fork+fan*(1-s(f,.175,.434))+wrap+.0022*fold(t-.158+.076*u,.015)*panel
    }else{
      relief+=.42*fork+.0037*fold(d-.044+.078*u-.036*u*u,.013)*back
        +.0019*fold(d-.038+.048*f,.008)*flank+.0017*fold(d-.109-.076*f,.011)*flank
    }
  }
  if(d>.219&&d<.671){
    if(folded){
      // Fan out from the back of the knee. The front remains taut.
      const pinch=bell(f+.11,.57)*(.96*flank+.43*inside)
      relief+=pinch*(.0045*fold(t-.382-.071*f+.05*f*f,.0068)
        +.0059*fold(t-.404-.023*f,.0064)
        +.0042*fold(t-.454-.055*f-.031*f*f,.007)
        +.0047*fold(t-.492-.085*f,.0081)
        +.0028*fold(t-.518-.165*f,.009))
      relief+=back*(.003*fold(t-.426+.038*u,.009)+.004*fold(t-.464+.025*u,.008))
    }else{
      const bias=.036*u*u+.063*u
      relief+=face*bell(u-.36,.57)*(.0036*fold(d-.439-bias+skew,.011)
        +.0017*fold(d-.487-.057*u+.019*u*u,.011))
      relief+=face*bell(u+.65,.41)*(.0029*fold(d-.431+.084*u+skew,.009)
        +.0019*fold(d-.461+.061*u-.024*u*u,.012))
      relief+=flank*bell(d-.455,.096)*(.0042*fold(d-.419+.059*f+.022*f*f,.008)
        +.0023*fold(d-.451+.075*f+skew,.011)+.0029*fold(d-.478-.032*f-.013*f*f,.008))
      relief+=back*(.0048*fold(d-.416-.058*u,.009)+.0036*fold(d-.459+.033*u,.010))
    }
  }
  if(d>.481&&d<.839){
    const lower=.0022*fold(d-.649-.122*u-.034*u*u,.012)*face*bell(u+.42,.49)
      +.0026*fold(d-.702-.071*u+.017*f,.014)*bell(u+.03,.62)*face
      +.0033*fold(d-.697+.078*f+.05*f*f+skew,.009)*flank
      +.0021*fold(d-.638+.076*f-.01*f*f,.009)*flank
      +.0023*fold(d-.638+.087*u+skew,.013)*back
    const cuff=(.0031*fold(d-.760+.052*f-.011*u+skew+.034*f*f,.009)*(.18+.74*flank)
      +.0044*fold(d-.786-.043*f+.025*u,.008)*bell(u+.07,.62)*face
      +.0042*fold(d-.812+.016*f-.002*u,.0067)
      +.0039*fold(d-.789+.035*f-.011*u+.014*f*f,.007)*flank)
    relief+=(lower*(folded?.23:.71)+.83*cuff)*(1-s(d,.819,.838))
  }
  return Math.max(-.0085,Math.min(.0055,relief))
}

export function fitLeg(thigh,knee,ankle,side,state){
  return (g,rows,stride,material,px,pz)=>{
    material.userData.threads=threads
    material.roughness=.66
    material.bumpScale=.00013
    const {uv,color,position}=g.attributes
    const n=uv.count
    const seat=new Float32Array(n),bend=new Float32Array(n),pressure=new Float32Array(n)
    const fixedX=px.slice(),fixedZ=pz.slice(),neutral=seat.slice(),change=seat.slice()
    const sin=new Float32Array(stride),cos=new Float32Array(stride)
    for(let j=0;j<stride;j++){
      cos[j]=Math.cos(turn*j/(stride-1));sin[j]=Math.sin(turn*j/(stride-1))
    }
    for(let r=0;r<rows.length;r++){
      const [d,,,,,fan]=rows[r]
      const spread=fan!==undefined?fan-.5:0
      const hip=d===0?spread:Math.sign(d)*.5*(1-s(Math.abs(d),0,d<0?.096:.215))
      const cap=d===.445?spread:Math.sign(d-.445)*.5*(1-s(Math.abs(d-.445),0,.179))
      for(let j=0;j<stride;j++){
        const i=r*stride+j,u=side*sin[j],f=cos[j]
        const flank=s(u,.21,.89),back=Math.max(0,-f),front=Math.max(0,f)
        const axis=.078-.021*s(d,.12,.445)-.016*s(d,.445,.875)
        seat[i]=.128*hip*(.54+.46*back)
        bend[i]=.151*cap*(.36+.64*front)
        const cuff=s(d,.705,.849)*(1-s(d,.856,.899))
        const seam=.00083*bell(f,.064)*flank*s(d,-.096,-.081)*(1-s(d,.818,.838))
        const waist=s(d,-.106,-.073)*(1-s(d,.055,.204))
        const tuck=.0035*waist*flank
        // Pull the hidden cap inside the knit where it exits the cuff.
        const inset=1-.18*s(d,.858,.865)
        fixedX[i]=(lerp(px[i],px[i]*.77-.008,cuff)+seam*f)*inset
        fixedZ[i]=side*axis+(pz[i]-side*axis)*(1-.02*cuff)*inset+seam*sin[j]+tuck*side
        neutral[i]=sculpt(d,d,u,f,side,false)
        const t=d+seat[i]+bend[i]
        // In a deep tuck the back of the thigh compresses into the
        // calf. Keep the folded, inner fan underneath the shin surface.
        const pinch=.014*bell(t-.402,.049)*s(-f,.0,.36)*s(u,.27,.79)
        change[i]=sculpt(d,t,u,f,side,true)-neutral[i]-pinch
        pressure[i]=.014*bell(t-.402,.046)*s(-f,.0,.53)*(1-s(t,.41,.446))*(1-.52*s(u,.27,.79))
        const z=side*pz[i],inside=s(d,.055,.18)
        const ao=1-.39*inside*(1-s(z,-.004,.014))-.026*bell(d+.088,.006)
        color.setXYZ(i,color.getX(i)*1.135*ao,color.getY(i)*1.171*ao,color.getZ(i)*1.204*ao)
      }
    }
    const base=color.array.slice()
    state.shins??={}
    const profile=folded=>gripSurface(rows,stride,fixedX,fixedZ,neutral,change,cos,sin,side,folded)
    state.shins[side]={round:profile(1),straight:profile(0)}
    const start=rows.findIndex(([d])=>d>.399)*stride*3
    const end=rows.findIndex(([d])=>d>.518)*stride*3
    const scratch=new Float32Array(end-start),step=stride*3
    let lastHip=-1,lastKnee=-1,lastPressure=-1
    function finish(){
      if(lastKnee>0){
        const p=position.array,f=.30*lastKnee
        for(let pass=0;pass<18;pass++){
          for(let i=start;i<end;i++)scratch[i-start]=p[i]+f*(p[i-step]+p[i+step]-2*p[i])
          p.set(scratch,start)
        }
      }
      if(state.sit>.84){
        const a=-state.lean*Math.PI/180,x=Math.sin(a),y=Math.cos(a)
        const p=position.array,pressing=s(state.sit,.84,1)
        for(let i=0;i<p.length;i+=3){
          const h=x*p[i]+y*p[i+1]
          if(h>-.077)continue
          const dy=pressing*.004*Math.log1p(Math.exp((-.110-h)/.004))
          p[i]+=dy*x;p[i+1]+=dy*y
        }
      }
    }
    const hipRotation=new Euler(),kneeRotation=new Euler()
    let previousLean,previousSit
    finish.beforeBend=()=>{
      // This mesh is in pelvis space. Moving the whole gymnast or changing
      // the arms does not affect it. Seat contact also depends on the lean.
      const sit=state.sit??0,lean=sit>.84?state.lean:0
      if(sit===previousSit&&lean===previousLean&&hipRotation.equals(thigh.rotation)&&
          kneeRotation.equals(knee.rotation))return false
      hipRotation.copy(thigh.rotation)
      kneeRotation.copy(knee.rotation)
      previousSit=sit;previousLean=lean
      const hip=s(thigh.rotation.z,.12,1.78),kneeFlex=s(-knee.rotation.z,.18,2.38)
      const tight=s(-knee.rotation.z,2.13,2.61)
      if(hip===lastHip&&kneeFlex===lastKnee&&tight===lastPressure)return
      for(let r=0;r<rows.length;r++){
        const d=rows[r][0],mix=d<.244?hip:kneeFlex,inside=s(d,.082,.194)
        for(let j=0;j<stride;j++){
          const i=r*stride+j,w=neutral[i]+change[i]*mix-pressure[i]*tight
          const z=side*(fixedZ[i]+w*sin[j])
          px[i]=fixedX[i]+w*cos[j]
          pz[i]=side*lerp(z,softInside(z),inside)
          uv.array[2*i+1]=d+seat[i]*hip+bend[i]*kneeFlex
          const tone=1+Math.min(0,w)*63+Math.max(0,w)*26
          color.setXYZ(i,base[3*i]*tone,base[3*i+1]*tone,base[3*i+2]*tone)
        }
      }
      uv.needsUpdate=color.needsUpdate=true
      lastHip=hip;lastKnee=kneeFlex;lastPressure=tight
    }
    // The inseam is closed above the fork. Both trouser halves should
    // share a tangent here even though they have distinct UV charts.
    finish.finishNormals=normal=>{
      for(let r=0;rows[r][0]<.05;r++){
        const fade=1-s(rows[r][0],-.01,.05)
        for(const j of [0,(stride-1)/2,stride-1]){
          const i=r*stride+j,z=normal.getZ(i)*(1-fade)
          const x=normal.getX(i),y=normal.getY(i),length=Math.hypot(x,y,z)||1
          normal.setXYZ(i,x/length,y/length,z/length)
        }
      }
    }
    return finish
  }
}
