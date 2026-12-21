import {MathUtils} from 'three'
import {refreshNormals} from '../../pose/normals.js'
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
const hinge=[[-42,106],[-31,110],[-14,120],[7,124],[26,119],[40,114]]
const knuckle=[[-44,-5],[-25,1],[0,4],[23,1],[39,-3]]
const thumbX=[[44,33],[86,40],[106,41],[123,43],[144,42],[161,41]]
const thumbZ=[[44,172],[86,164],[106,157],[123,151],[144,147],[161,146]]

// The extended index finger lies directly beside the thumb. Find the
// connected thumb beyond the web first, then blend just its base into
// the palm. A position threshold would also bend the index fingernail.
function thumbWeights(g){
  const b=g.attributes.bindPoint,ix=g.index.array
  const n=b.count,values=new Float32Array(n),links=new Map()
  for(let i=0;i<n;i++){
    const x=b.getX(i),t=-b.getY(i),z=Math.abs(b.getZ(i))
    if(t<=.046||x<.007||b.getW(i)<.7)continue
    links.set(i,[])
    if(t<.119)values[i]=s(x,.010,.038)*s(t,.046,.108)*(1-s(z,.155,.187))
    else if(x>.038&&t>.137)values[i]=1
  }
  for(let i=0;i<ix.length;i+=3)for(let j=0;j<3;j++)
    links.get(ix[i+j])?.push(ix[i+(j+1)%3])
  const queue=[...links.keys()].filter(i=>values[i]===1&&b.getY(i)<-.119)
  for(const i of queue)for(const j of links.get(i)){
    if(b.getY(j)>-.119||values[j]===1||!links.has(j))continue
    values[j]=1;queue.push(j)
  }
  const tmp=values.slice()
  for(let pass=0;pass<10;pass++){
    for(const [i,row] of links){
      if(b.getY(i)<-.131)continue
      let v=0
      for(const j of row)v+=values[j]
      tmp[i]=.42*values[i]+.58*v/row.length
    }
    values.set(tmp)
  }
  return values
}

function fist(x,t,z,thumb){
  const start=curve(hinge,x)
  const length=1-.206*(1-s(x,-33,-17))
  const travel=(t-start)/length
  let depth=180+curve(knuckle,x),d=Math.min(start,t)
  // Integrate a path down the finger centre. Three smooth bends replace
  // the metacarpal and two interphalangeal creases. The same cross-
  // section is transported along this path, retaining fingertip volume.
  const angle=u=>rad*(87*s(u,-4,29)+92*s(u,41,63)+56*s(u,75,99))
  for(let i=0;i<travel;i+=2){
    const step=Math.min(2,travel-i)*length,a=angle(i+.9)
    d+=step*Math.cos(a);depth-=step*Math.sin(a)
  }
  const a=angle(travel)
  const cap=Math.cos((x-5.7)*.326)
  const ridge=bell(t-start-10,17)
  const tendon=bell(t-81,34)
  const bone=Math.cos((x-4)*.331/(1-.33*s(115-t,0,100)))
  const back=s(z,167,196)
  const pad=(z-curve(axis,t)-curve(knuckle,x)*.46)*(1.03+.07*ridge)
    +back*((2*cap+3.2)*ridge+(.92*bone+.62)*tendon)
  const hand=s(t,44,start+6)
  const f=lerp(x,x*1.134+1.2*s(t,80,184),hand)
  // The small finger curls against the outer pad. The index has less
  // room over the ball of the thumb, so its last joint folds higher.
  const short=1-s(x,-27,-21),index=s(x,14,19)
  const finish=s(t,183,222)
  const lift=finish*index
  const u=lerp(t,d+Math.sin(a)*pad+2.04*cap*ridge*back,hand)+14.6*lift
  const w=lerp(z,depth+Math.cos(a)*pad*1.13,hand)
    -5.35*finish-7.7*lift-8.6*short*s(t,139,170)
  // Oppose the thumb across the second and third fingers. Swing the
  // first joint out around the index and let the pad return to rest
  // on the curled digits, clear of their folded tips.
  if(!thumb)return [f,u,w]
  const dx=x-curve(thumbX,t),dz=z-curve(thumbZ,t)
  const fold=s(t,103,142),turn=1.24*s(t,98,138)
  const tx=curve(thumbX,t)+5.2*s(t,84,118)-1.31*(t-128)*s(t,106,140)
  const ty=t-26*s(t,64,119)-.48*(t-115)*fold
  const tz=curve(thumbZ,t)-27.8*s(t,70,124)-8.5*s(t,119,141)+5.7*s(t,138,157)
  const span=dx*(1.14+.64*fold+.21*bell(t-146,10))
  // Transport the round section around both bends, including the root
  // of the thumb where it turns away from the palm.
  const roll=1.08*bell(t-110,25),across=dz*Math.sin(roll)
  return [lerp(f,tx+Math.cos(turn)*span-Math.sin(turn)*across,thumb),
    lerp(u,ty+Math.sin(turn)*span+Math.cos(turn)*across,thumb),
    lerp(w,tz+dz*.90*Math.cos(roll),thumb)]
}

function grip(x,t,z,thumb,surface){
  const pinky=1-s(x,-34,-19)
  const finger=t+pinky*s(t,87,156)*15
  const pad=lerp(curve(palm,finger),curve(thumbPad,t),thumb)
  // The line of knuckles is an arc. Tighten the little finger into the
  // curve and let the thumb oppose the hand over the outside of the shin.
  const ridge=bell(t-139,16)*s(z,169,194)
  const knuckle=bell(t-174+16*pinky,8)*s(z,156,181)
  const wrap=s(t,62,139)*(1-s(t,153,225))
  const thickness=Math.max(.85,(z-pad)*1.28+(7+5.6*Math.cos(.329*(x-5)))*ridge-.91)
    +5.3*bell(t-64,20)+thumb*bell(t-115,14)*4.6+knuckle*4.8
    +5.5*wrap*s(z,156,184)
  const curl=s(t,124,208)
  const arc=4.1*bell(t-144,24)-1.45*bell(t-190,19)+1.36*bell(t-224,17)
  // The pads broaden under pressure and the gaps between neighbouring
  // fingers narrow. Taper at the tips so the four contours stay distinct.
  const pads=1.99*Math.sin((x-5)*.318)*s(t,126,167)*(1-s(finger,216,237))
  const along=159.5-(1.41-.238*curl)*x+.013*(t-130)-pinky*3.25*s(t,76,150)+arc-pads
  // The tip of the thumb folds down toward the index finger. Keep the
  // web high enough for the two pads to remain separate in profile.
  const opposed=121.8-.167*(t-57)-1.71*(x-curve(thumbX,t))-20.1*bell(t-121,26)+7.4*s(t,126,154)
  const d=.001*(15.1+lerp(along,opposed,thumb))
  const angle=lerp(96-(finger-16)*.625-10.1*wrap,74-(t-55)*.702-6.6*s(t,93,145),thumb)
  const [front,lateral]=surface(d,rad*angle,thickness*.001)
  return [d,front,lateral]
}

export function hands(mesh,sides,state,bind){
  const {bindPoint:b,position:p}=mesh.geometry.attributes
  const verts=[[],[]]
  const opposed=thumbWeights(mesh.geometry)
  for(let i=0;i<p.count;i++){
    const x=b.getX(i)*1000,t=-b.getY(i)*1000,z=Math.abs(b.getZ(i))*1000
    if(t<0||b.getW(i)<.5)continue
    const plus=b.getZ(i)>0
    const thumb=s(x,23,35)*(1-s(z,155,176))*s(t,31,64)
    const [a,d,w]=fist(x,t,z,opposed[i])
    const sign=plus?1:-1
    const [u,y,f]=grip(x,t,z,opposed[i],state.shins[sign].round)
    verts[plus?0:1].push({
      i,strength:s(t,6,85),close:s(t,13,63),support:s(t,-2,55),sweep:s(t,34,179),t,
      x:.001*a,y:.001*(25-d),z:.001*sign*(w-188),
      straight:.001*sign*(188-curve(axis,t))*s(t,63,199),
      u,f:f*sign,b:y,sign,opposed:opposed[i],
      pocket:Math.max(0,z-lerp(curve(palm,t),curve(thumbPad,t),opposed[i]))*.00106,
      pad:Math.max(0,z-lerp(curve(palm,t),curve(thumbPad,t),thumb))*.00083
    })
  }
  if(bind)bind.hands=verts
  function onLeg(v,k,weight,d,f,z){
    const x=k[12]-k[4]*d+k[0]*f,y=k[13]-k[5]*d+k[1]*f
    const i=3*v.i,a=p.array
    a[i]=lerp(a[i],x,weight)
    a[i+1]=lerp(a[i+1],y,weight)
    a[i+2]=lerp(a[i+2],z,weight)
  }
  // Store only the difference from the natural palm, expressed in the
  // wrist frame. The arm can then open without sliding along the leg.
  function pinCalf(v,k,m){
    const {i,sign,opposed,pocket,t}=v
    const x=p.getX(i)-k[12],y=p.getY(i)-k[13]
    const d=-k[4]*x-k[5]*y
    const outer=.057-.016*s(d,0,.43)
    const f=k[0]*x+k[1]*y+.021,z=p.getZ(i)*sign-outer
    const angle=Math.atan2(z,-f)+(.13+.135*s(t,79,154))*opposed
    const [forward,lateral]=state.shins[sign].straight(d,Math.PI-angle,.001+pocket)
    const dx=-k[4]*d+k[0]*forward-x,dy=-k[5]*d+k[1]*forward-y,dz=sign*lateral-p.getZ(i)
    return {x:dx*m[0]+dy*m[1]+dz*m[2],y:dx*m[4]+dy*m[5]+dz*m[6],z:dx*m[8]+dy*m[9]+dz*m[10]}
  }
  // A weighted seat contact follows the actual webbing under EACH hand.
  // Transform a vertical world offset back into the unscaled rig frame.
  state.plantHands=(heightAt,weight)=>{
    if(!weight||!state.sit)return
    const m=mesh.matrixWorld.elements
    if(!bind?.plant?.(p.array,m,heightAt,weight)){
      for(const side of verts)for(const {i,support,pad} of side){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
        const ax=m[0]*x+m[4]*y+m[8]*z+m[12],az=m[2]*x+m[6]*y+m[10]*z+m[14]
        const ay=m[1]*x+m[5]*y+m[9]*z+m[13]
        const dy=(heightAt(ax,az)+.001+pad-ay)*weight*support
        p.setXYZ(i,x+m[1]*dy,y+m[5]*dy,z+m[9]*dy)
      }
    }
    p.needsUpdate=true
    refreshNormals(mesh.geometry)
  }
  return ()=>{
    const {hold=0,grab=0,cradle=0,reach=0,sit=0}=state
    if(!(hold||grab||cradle||reach||sit))return
    const arc=state.gripArc*4*(1-grab)
    for(let j=0;j<2;j++){
      const {wrist,knee}=sides[j],m=wrist.matrixWorld.elements,k=knee.matrixWorld.elements
      for(const v of verts[j]){
        const {i,x,y,z}=v
        if(reach){
          const d=v.straight*reach
          p.setXYZ(i,p.getX(i)+m[8]*d,p.getY(i)+m[9]*d,p.getZ(i)+m[10]*d)
        }
        if(grab){
          // Bow the approach in front of the shin. A straight segment
          // between the two palms would pass through the fabric.
          const bow=arc*v.sweep
          onLeg(v,k,grab*v.strength,v.u,v.b+.042*bow,v.f+v.sign*.019*bow)
        }
        if(cradle){
          const pin=v.calf??=pinCalf(v,k,m),grip=v.strength*cradle
          const a=3*i,vp=p.array
          vp[a]+=grip*(m[0]*pin.x+m[4]*pin.y+m[8]*pin.z)
          vp[a+1]+=grip*(m[1]*pin.x+m[5]*pin.y+m[9]*pin.z)
          vp[a+2]+=grip*(m[2]*pin.x+m[6]*pin.y+m[10]*pin.z)
        }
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
