import {Euler,MathUtils,Float32BufferAttribute,Vector4} from 'three'
import {cutPattern} from './drape.js'
import {fitLegs,legSurface} from './legs.js'
import {fitPelvis} from './pelvis.js'
import {math} from '../../engine/runtime.js'
import {legPacket,updateLeg} from '../../engine/packets.js'
const {smoothstep:s,lerp}=MathUtils
const bell=(v,w)=>Math.exp(-v*v/(w*w))
const turn=Math.PI*2
// The height coefficients travel with the material into the shader.
// Interpolate them along the thigh so folds can run across both joints.
function weights(out,pointed,closed,tight){
  out.set((1-pointed)*(1-closed),pointed*(1-closed),closed*(1-tight),closed*tight)
}

const softInside=z=>z>.021?z:.0006+.0033*Math.log1p(Math.exp((z-.0006)/.0033))

// Cast a ray from the shin axis through the folded garment. Store just
// the local hand targets at rig creation. No runtime raycast or body
// collision is added to the simulation. Each leg has its own actual folds.
function gripSurface(rows,stride,fixedX,fixedZ,heights,cos,sin,side,folded,pull){
  const rings=[]
  for(let r=0;r<rows.length;r++){
    const d=rows[r][0]-.445
    if(d<.05||d>.35)continue
    const axis=.057-.016*s(d,0,.43),x=[],z=[]
    for(let j=0;j<stride;j++){
      const i=r*stride+j,fold=(folded?heights.getW(i):heights.getY(i))+pull[i]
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
  float along=seam(welt-.016,.021)*.239-.291*seam(welt+.016,.016)
    -.112*seam(welt-.049,.009)*stitches;
  along*=1.-.84*jointFold.x*(1.-smoothstep(.034,.179,h));
  along*=1.-.76*jointFold.y*(1.-smoothstep(.012,.063,abs(h-.445)));
  float hem=seam(h+.121,.00074)+seam(h+.103,.00075)+seam(h-.843,.00063)+seam(h-.856,.001);
  float edge=seam(h+.096,.00116)+seam(h-.838,.00136);
  float press=lateral-.108-.029*cos(6.4*h)-.40*(1.-smoothstep(.026,.158,h));
  float crease=(.182*seam(press-.023,.019)-.194*seam(press+.004,.015)
     -.089*seam(press-.051,.009)*stitches)
    *max(smoothstep(-.1,.45,front),smoothstep(.101,.197,h));
  float crotch=seam(fit.z,.00105)*smoothstep(-.103,-.098,h)*(1.-smoothstep(.05,.142,h));
  float shade=1.+sewn*(along*smoothstep(.32,.84,lateral)+crease)
    -.48*hem*stitches-.35*edge-.148*crotch+.18*seam(h+.094,.0014)
    +.184*seam(h-.836,.0015)+.132*seam(h+.123,.001);
  shade+=.086*rib(phi*151.+2.*cos(25.*h))*(band+.47*cuff);
  shade+=.083*rib(2108.*h)*band+.093*seam(h+.111,.0054)*band;
  shade-=.165*seam(h+.096,.00103)*stitches+.138*seam(h-.838,.00087);
  float yarn=phi*89.+h*1264.;
  shade+=.029*rib(yarn)+.027*rib(phi*113.-h*2040.)+.017*rib(2180.*h)*rib(phi*22.);
  vec2 mesh=floor(vec2(cos(phi)*49.+sin(phi)*55.,h*735.+phi*6.));
  float fuzz=fract(52.982*fract(dot(mesh,vec2(.06711,.005837))))-.5;
  shade+=.082*fuzz*(1.-smoothstep(.001,.004,fwidth(h)));
  diffuseColor.rgb*=shade;
`

export function fitLeg(thigh,knee,ankle,side,state){
  return (g,rows,stride,material,px,pz,hinges)=>{
    material.userData.threads=state.female?legSurface():threads
    material.userData.leotard=state.female
    if(state.female)material.bumpMap=null
    const drape=state.female?null:cutPattern(side)
    if(drape)material.userData.drape=drape.map
    material.roughness=.61
    material.bumpScale=.00013
    const {uv,color,position}=g.attributes
    const n=uv.count
    const tucked=new Float32Array(n),piked=new Float32Array(n)
    const cut=new Float32BufferAttribute(new Float32Array(3*n),3)
    const heights=new Float32BufferAttribute(new Float32Array(4*n),4)
    const hipMix=new Vector4(),kneeMix=new Vector4(),rowMix=new Vector4()
    Object.assign(material.userData,{hipMix,kneeMix})
    g.setAttribute('cutHeight',heights)
    g.setAttribute('cutPoint',cut)
    const seat=new Float32Array(n),bend=new Float32Array(n),pressure=new Float32Array(n)
    let hipEnd=0,kneeStart=n,kneeEnd=0
    const fixedX=px.slice(),fixedZ=pz.slice()
    const sin=new Float32Array(stride),cos=new Float32Array(stride)
    for(let j=0;j<stride;j++){
      cos[j]=Math.cos(turn*j/(stride-1));sin[j]=Math.sin(turn*j/(stride-1))
    }
    for(let r=0;r<rows.length;r++){
      const [d,,,,,fan]=rows[r]
      const spread=fan!==undefined?fan-.5:0
      const hip=d===0?spread:Math.sign(d)*.5*(1-s(Math.abs(d),0,d<0?.096:.215))
      const cap=d===.445?spread:Math.sign(d-.445)*.5*(1-s(Math.abs(d-.445),0,.179))
      if(hip)hipEnd=(r+1)*stride
      if(cap){
        kneeStart=Math.min(kneeStart,r*stride)
        kneeEnd=(r+1)*stride
      }
      for(let j=0;j<stride;j++){
        const i=r*stride+j,u=side*sin[j],f=cos[j]
        const flank=s(u,.21,.89),back=Math.max(0,-f),front=Math.max(0,f)
        seat[i]=.128*hip*(.54+.46*back)
        bend[i]=.151*cap*(.36+.64*front)
        const t=d+seat[i]+bend[i],a=j/(stride-1)
        cut.setXYZ(i,d,t,s(d,.175,.315))
        // Compress the inner knee and the outside of the thigh as the
        // calf and forearm meet them in the final part of a tuck.
        const pinch=.014*bell(t-.402,.049)*s(-f,.0,.36)*s(u,.27,.79)
        const armPress=.0074*bell(d-.177,.068)*bell(f-.16,.74)*flank
        pressure[i]=pinch+armPress+.014*bell(t-.402,.046)*s(-f,.0,.53)*(1-s(t,.41,.446))*(1-.52*s(u,.27,.79))
        if(!drape)continue
        const {offset,pikePull,tuckPull}=drape
        const axis=.078-.021*s(d,.12,.445)-.016*s(d,.445,.875)
        const cuff=s(d,.705,.849)*(1-s(d,.856,.899))
        const seam=.00083*bell(f,.064)*flank*s(d,-.096,-.081)*(1-s(d,.818,.838))
        const waist=s(d,-.106,-.073)*(1-s(d,.055,.204))
        const tuck=.0031*waist*flank
        // The hip hinge needs several coincident rings to open when
        // folded. Round the base profile across those rings or an
        // artificial horizontal crease catches light across the seat.
        const rear=px[r*stride+(stride-1)/2]
        const curve=.129-2.85*(d-.005)**2
        const smoothSeat=back*(rear+curve)*s(d,-.096,-.058)*(1-s(d,.072,.142))
        const z0=side*pz[i],cover=s(d,-.097,-.06)*(1-s(d,.088,.165))*back
        const glute=cover*(.015*bell(z0-.063,.049)*bell(d-.022,.074)
          -.007*bell(z0,.026)*bell(d-.014,.062)-.0038*bell(d-.115,.031))
        // Subtle relief in the satin over the quadriceps, kneecap
        // and calf. Let the fabric hang away from the ankle ribbon.
        const quad=front*(.0057*bell(d-.185,.116)*bell(u-.21,.43)
          +.0069*bell(d-.356,.062)*bell(u+.44,.34))
        const calf=back*bell(d-.582,.071)*(.0038+.0043*bell(u+.31,.39))
        const outerThigh=.0056*bell(d-.193,.106)*flank-.0026*bell(d-.364,.051)*flank
        const lower=.0083*bell(d-.746,.070)*s(d,.577,.713)*(1-s(d,.775,.838))
        const contour=seam+quad+calf+outerThigh+lower*(.31+.69*flank)
        // Pull the hidden cap inside the knit where it exits the cuff.
        const inset=1-.18*s(d,.858,.865)
        fixedX[i]=(lerp(px[i],px[i]*.77-.008,cuff)+contour*f-smoothSeat-glute)*inset
        fixedZ[i]=side*axis+(pz[i]-side*axis)*(1-.02*cuff)*inset+contour*sin[j]+tuck*side
        // Give the silhouette the broad component of the folds. Preserve
        // the full-resolution map for the normals and the shadowed troughs.
        const slack=.76-.28*s(d,.56,.68)*(1-s(d,.732,.824))+.13*bell(d-.768,.082)
        tucked[i]=tuckPull(a,d)
        piked[i]=pikePull(a,d)
        heights.setXYZW(i,offset(a,d,0)*slack,offset(a,d,1)*slack,offset(a,t,2)*slack,offset(a,t,3)*slack)
        const z=side*pz[i],inside=s(d,.055,.18)
        const ao=1-.39*inside*(1-s(z,-.004,.014))-.026*bell(d+.088,.006)
        color.setXYZ(i,color.getX(i)*1.135*ao,color.getY(i)*1.171*ao,color.getZ(i)*1.204*ao)
      }
    }
    if(state.female)fitLegs(rows,stride,side,fixedX,fixedZ,tucked,piked,color,cos,sin)
    const joint=state.female?fitPelvis(g,side,thigh,state):null
    const packet=()=>legPacket({side,heights:heights.array,fixedX,fixedZ,tucked,piked,
      pressure,seat,bend,cut:cut.array,sin,cos,skin:joint?.skin},hinges)
    const base=color.array.slice()
    state.shins??={}
    const profile=folded=>gripSurface(rows,stride,fixedX,fixedZ,heights,cos,sin,side,folded,folded?tucked:piked)
    state.shins[side]={round:profile(1),straight:profile(0)}
    const step=stride*3
    // Fair the junctions between the rotating and stationary rings.
    // The leg centreline and the length of each segment stay untouched.
    const smoothHinge=(low,high,passes)=>{
      const start=rows.findIndex(([d])=>d>low)*step,end=rows.findIndex(([d])=>d>high)*step
      const scratch=new Float32Array(end-start),p=position.array
      return amount=>{
        if(!amount)return
        for(let pass=0;pass<passes;pass++){
          for(let i=start;i<end;i++)scratch[i-start]=p[i]+amount*(p[i-step]+p[i+step]-2*p[i])
          p.set(scratch,start)
        }
      }
    }
    const pelvis=joint?null:smoothHinge(-.068,.076,14)
    const cap=smoothHinge(.399,.518,18)
    let lastHip=-1,lastKnee=-1,lastPoint=-1
    function finish(){
      if(joint)joint.draw()
      else pelvis(.315*lastHip)
      cap(.30*s(lastKnee,.18,2.38))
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
    let previousLean,previousSit,lastTuck,lastPike
    let uvFrom,uvTo,recolor
    if(math?.bindMesh&&hinges){
      const job=math.bindMesh(packet(),7*n)
      const xyz=job.floats(0,3*n),tex=job.floats(3*n,2*n),rgb=job.floats(11*n,3*n)
      job.floats(8*n,3*n).set(base)
      job.data[22]=1
      finish.bend=()=>{
        updateLeg(job.data,thigh,knee,ankle,state,true)
        job.run()
        position.array.set(xyz)
        if(uvFrom<uvTo){
          uv.array.set(tex.subarray(uvFrom,uvTo),uvFrom)
          uv.addUpdateRange(uvFrom,uvTo-uvFrom)
          uv.needsUpdate=true
        }
        if(recolor){
          color.array.set(rgb)
          color.needsUpdate=true
        }
      }
    }
    finish.beforeBend=()=>{
      // Seat contact depends on lean. The two shin grips contribute only
      // in the last part of a closure, as the fingers meet the cloth.
      const tuck=s(state.grab??0,.90,1),pike=s(state.cradle??0,.965,1)
      const samePull=tuck===lastTuck&&pike===lastPike
      const sit=state.sit??0,lean=sit>.84?state.lean:0
      const pointed=s(-ankle.rotation.z,.18,1.12)
      if(!joint?.changed()&&samePull&&pointed===lastPoint&&sit===previousSit&&lean===previousLean&&hipRotation.equals(thigh.rotation)&&
          kneeRotation.equals(knee.rotation))return false
      hipRotation.copy(thigh.rotation)
      kneeRotation.copy(knee.rotation)
      previousSit=sit;previousLean=lean
      const a=thigh.rotation.z,b=-knee.rotation.z
      const hip=s(a,.12,1.78),kneeFlex=s(b,.18,2.38)
      const tight=s(b,2.13,2.61)
      if(finish.bend){
        // In the kernel only the seat and knee rings change UVs. A stride
        // can turn the whole leg without moving either fold. Initialize all
        // coordinates once, including the fixed part of the pelvis.
        const first=lastHip<0,movedHip=hip!==lastHip,movedKnee=kneeFlex!==s(lastKnee,.18,2.38)
        uvFrom=movedHip?0:2*kneeStart
        uvTo=2*(first?n:movedKnee?kneeEnd:movedHip?hipEnd:0)
        // Only the trousers carry the four drape weights. Both fits have
        // the pressure and grip fields used in a deep tuck or pike.
        recolor=first||!samePull||tight!==s(lastKnee,2.13,2.61)||
          (drape&&(movedHip||b!==lastKnee||pointed!==lastPoint))
      }
      if(samePull&&hip===lastHip&&b===lastKnee&&pointed===lastPoint)return
      weights(hipMix,pointed,s(a,.12,1.32),s(a,1.36,1.78))
      weights(kneeMix,pointed,s(b,.18,1.55),s(b,1.6,2.59))
      lastHip=hip;lastKnee=b;lastPoint=pointed;lastTuck=tuck;lastPike=pike
      if(finish.bend)return
      const relief=heights.array
      for(let r=0;r<rows.length;r++){
        const d=rows[r][0],inside=s(d,.082,.194)
        const {x,y,z:half,w:full}=rowMix.lerpVectors(hipMix,kneeMix,cut.getZ(r*stride))
        for(let j=0;j<stride;j++){
          const i=r*stride+j,k=i*4
          const w=relief[k]*x+relief[k+1]*y+relief[k+2]*half+relief[k+3]*full-pressure[i]*tight
            +tucked[i]*tuck+piked[i]*pike
          const z=side*(fixedZ[i]+w*sin[j])
          px[i]=fixedX[i]+w*cos[j]
          pz[i]=side*lerp(z,softInside(z),inside)
          uv.array[2*i+1]=d+seat[i]*hip+bend[i]*kneeFlex
          const tone=1+Math.min(0,w)*18+Math.max(0,w)*9
          color.setXYZ(i,base[3*i]*tone,base[3*i+1]*tone,base[3*i+2]*tone)
        }
      }
      uv.needsUpdate=color.needsUpdate=true
    }
    // The inseam is closed above the fork. Both trouser halves should
    // share a tangent here even though they have distinct UV charts.
    finish.finishNormals=normal=>{
      if(joint){
        for(const i of joint.seam){
          const x=normal.getX(i),y=normal.getY(i),length=Math.hypot(x,y)||1
          normal.setXYZ(i,x/length,y/length,0)
        }
        return
      }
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
