import {smoothstep as s,lerp} from 'three/src/math/MathUtils.js'
import {legProfile,legShape,refine} from '../../pose/rings.js'
import {fitLegs} from './legs.js'
import {sewPanel,sampling} from './drape.js'

const bell=(v,w)=>Math.exp(-v*v/(w*w))
const turn=Math.PI*2

// Cut the cloth before creating any Three objects. Use the same Float32
// ring positions and angles as the synchronous loft and fitting passes.
export function preparePanel(side,pelvis){
  const profile=legProfile(pelvis)
  const rows=refine(profile.rows,profile.spacing)
  const stride=profile.steps+1,n=rows.length*stride
  const px=new Float32Array(n),pz=new Float32Array(n)
  if(pelvis)return {fields:panelFields(rows,stride,side,n+profile.extension,px,pz,null)}

  const panel=sewPanel(side)
  const {sculpt,sectionZ}=legShape(side,true)
  // Keep the double precision intensity until it multiplies the yarn tint.
  const light=new Float64Array(n)
  for(let j=0;j<stride;j++){
    const a=turn*j/profile.steps,f=Math.cos(a),v=Math.sin(a)
    for(let i=0;i<rows.length;i++){
      const [d,depth,width,x=0]=rows[i]
      const k=i*stride+j
      const [offset,intensity]=sculpt(d,f,v)
      light[k]=intensity
      px[k]=x+(depth+offset)*f
      pz[k]=sectionZ(d,width+offset,v)
    }
  }
  panel.fields={light,...panelFields(rows,stride,side,n,px,pz,sampling(side,panel))}
  return panel
}

export function panelFields(rows,stride,side,n,px,pz,drape){
  const tucked=new Float32Array(n),piked=new Float32Array(n)
  const cut=new Float32Array(3*n),heights=new Float32Array(4*n)
  const occlusion=drape?new Float64Array(n):null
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
      cut[3*i]=d
      cut[3*i+1]=t
      cut[3*i+2]=s(d,.175,.315)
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
      heights[4*i]=offset(a,d,0)*slack
      heights[4*i+1]=offset(a,d,1)*slack
      heights[4*i+2]=offset(a,t,2)*slack
      heights[4*i+3]=offset(a,t,3)*slack
      const z=side*pz[i],inside=s(d,.055,.18)
      occlusion[i]=1-.39*inside*(1-s(z,-.004,.014))-.026*bell(d+.088,.006)
    }
  }
  const skin=drape?null:new Float32Array(rows.length*stride)
  if(skin)fitLegs(rows,stride,side,fixedX,fixedZ,tucked,piked,skin,cos,sin)
  return {tucked,piked,cut,heights,skin,occlusion,seat,bend,pressure,hipEnd,kneeStart,kneeEnd,fixedX,fixedZ,sin,cos}
}
