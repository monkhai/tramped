import {MathUtils} from 'three'
const {lerp,smoothstep:s}=MathUtils
const rad=Math.PI/180
const bell=(x,w)=>Math.exp(-((x/w)**2))
function curve(samples,t){
  if(t<=samples[0][0])return samples[0][1]
  for(let i=1;i<samples.length;i++){
    const [a,v]=samples[i-1],[b,w]=samples[i]
    if(t<b)return lerp(v,w,(t-a)/(b-a))
  }
  return samples.at(-1)[1]
}
// Distances in mm on the fitted hand. The fingers already curve gently
// in the neutral mesh. Locate each joint relative to this curve.
const axis=[[0,192],[35,189],[68,182],[98,177],[127,176],[154,178],[175,171],[202,153],[221,143],[235,140]]
const palm=[[0,158],[60,149],[95,152],[135,159],[157,163],[169,161],[180,155],[193,145],[209,136],[220,134],[233,134]]
const thumbPad=[[40,159],[66,152],[98,145],[115,142],[130,136],[145,132],[160,132]]
const hinge=[[-42,125],[-31,126],[-14,139],[7,145],[26,140],[40,137]]
const knuckle=[[-44,-4],[-25,1],[0,4],[23,1],[39,-2]]

function fist(x,t,z,thumb){
  const start=curve(hinge,x)-19
  const length=1-.16*(1-s(x,-33,-17))
  const travel=(t-start)/length
  let depth=181+curve(knuckle,x),d=start
  // Integrate a path down the finger centre. Three smooth bends replace
  // the metacarpal and two interphalangeal creases. The same cross-
  // section is transported along this path, retaining fingertip volume.
  const angle=u=>rad*(81*s(u,0,29)+93*s(u,44,66)+57*s(u,75,94))
  for(let i=0;i<travel;i+=2){
    const step=Math.min(2,travel-i)*length,a=angle(i+.9)
    d+=step*Math.cos(a);depth-=step*Math.sin(a)
  }
  const a=angle(travel)
  const pad=(z-curve(axis,t)-curve(knuckle,x)*.46)*.92
  const hand=s(t,44,start+6)
  const f=lerp(x,x*.96,hand)
  const u=lerp(t,d+Math.sin(a)*pad,hand)
  const w=lerp(z,depth+Math.cos(a)*pad,hand)
  // Oppose the thumb across the second and third fingers.
  const opposition=s(t,47,152)
  return [lerp(f,x-39*opposition,thumb),lerp(u,65+(t-65)*.38,thumb*opposition),
    lerp(w,z-16*opposition-8*bell(t-108,26),thumb)]
}

function grip(x,t,z,thumb){
  const pinky=1-s(x,-34,-19)
  const finger=t+pinky*s(t,87,156)*15
  const pad=lerp(curve(palm,finger),curve(thumbPad,t),thumb)
  const thickness=(z-pad)*.89+1.5*bell(t-146,14)+1.5
  const d=127-x-6*thumb+.08*(t-130)
  const angle=lerp(89-(finger-20)*.548,73-(t-55)*.49,thumb)
  const a=rad*angle
  const taper=s(d,139,308)
  const radius=72-7*taper+thickness,side=70-8*taper+thickness
  const front=-20+7*taper+radius*Math.cos(a)
  const lateral=Math.max(.8,57-.036*d+side*Math.sin(a))
  return [d,front,lateral]
}

export function hands(mesh,sides,state){
  const {bindPoint:b,position:p}=mesh.geometry.attributes
  const verts=[[],[]]
  for(let i=0;i<p.count;i++){
    const x=b.getX(i)*1000,t=-b.getY(i)*1000,z=Math.abs(b.getZ(i))*1000
    if(t<0||b.getW(i)<.5)continue
    const plus=b.getZ(i)>0
    const thumb=s(x,23,35)*(1-s(z,155,176))*s(t,31,64)
    const [a,d,w]=fist(x,t,z,thumb)
    const [u,y,f]=grip(x,t,z,thumb)
    const sign=plus?1:-1
    verts[plus?0:1].push({
      i,strength:s(t,6,85),close:s(t,13,63),support:s(t,-2,55),t,
      x:.001*a,y:.001*(25-d),z:.001*sign*(w-188),
      straight:.001*sign*(188-curve(axis,t))*s(t,63,199),
      u:u*.001,f:f*.001*sign,b:y*.001,sign,thumb,
      pad:Math.max(0,z-lerp(curve(palm,t),curve(thumbPad,t),thumb))*.00083
    })
  }
  function onLeg(v,k,weight,d,f,z){
    const x=k[12]-k[4]*d+k[0]*f,y=k[13]-k[5]*d+k[1]*f
    const i=3*v.i,a=p.array
    a[i]=lerp(a[i],x,weight)
    a[i+1]=lerp(a[i+1],y,weight)
    a[i+2]=lerp(a[i+2],z,weight)
  }
  function underCalf(v,k,weight){
    const {i,sign,thumb,pad}=v
    const x=p.getX(i)-k[12],y=p.getY(i)-k[13]
    const d=-k[4]*x-k[5]*y
    const narrow=s(d,.15,.314)
    const front=-.021+.013*narrow,outer=.057-.036*d
    const f=k[0]*x+k[1]*y-front,z=p.getZ(i)*sign-outer
    const angle=Math.atan2(z,-f)+.46*thumb
    const radius=.074-.014*narrow+pad
    onLeg(v,k,weight,d,front-radius*Math.cos(angle),
      sign*Math.max(.001,outer+radius*Math.sin(angle)))
  }
  // A weighted seat contact follows the actual webbing under EACH hand.
  // Transform a vertical world offset back into the unscaled rig frame.
  state.plantHands=(heightAt,weight)=>{
    if(!weight||!state.sit)return
    const m=mesh.matrixWorld.elements
    for(const side of verts)for(const {i,support,pad} of side){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      const ax=m[0]*x+m[4]*y+m[8]*z+m[12],az=m[2]*x+m[6]*y+m[10]*z+m[14]
      const ay=m[1]*x+m[5]*y+m[9]*z+m[13]
      const dy=(heightAt(ax,az)+.001+pad-ay)*weight*support
      p.setXYZ(i,x+m[1]*dy,y+m[5]*dy,z+m[9]*dy)
    }
    p.needsUpdate=true
    mesh.geometry.computeVertexNormals()
  }
  return ()=>{
    const {hold=0,grab=0,cradle=0,reach=0,sit=0}=state
    if(!(hold||grab||cradle||reach||sit))return
    for(let j=0;j<2;j++){
      const {wrist,knee}=sides[j],m=wrist.matrixWorld.elements,k=knee.matrixWorld.elements
      for(const v of verts[j]){
        const {i,x,y,z}=v
        if(reach){
          const d=v.straight*reach
          p.setXYZ(i,p.getX(i)+m[8]*d,p.getY(i)+m[9]*d,p.getZ(i)+m[10]*d)
        }
        if(grab)onLeg(v,k,grab*v.strength,v.u,v.b,v.f)
        if(cradle)underCalf(v,k,cradle*v.strength)
        if(sit>.75)p.setY(i,lerp(p.getY(i),-.109+v.pad,s(sit,.75,1)*v.support))
        if(hold){
          const weight=hold*v.close
          p.setXYZ(i,
            lerp(p.getX(i),m[12]+m[0]*x+m[4]*y+m[8]*z,weight),
            lerp(p.getY(i),m[13]+m[1]*x+m[5]*y+m[9]*z,weight),
            lerp(p.getZ(i),m[14]+m[2]*x+m[6]*y+m[10]*z,weight))
        }
      }
    }
  }
}
