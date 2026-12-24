import {MathUtils} from 'three'
const {smoothstep:s}=MathUtils
const bell=(d,w)=>Math.exp(-d*d/(w*w))

// Distances are millimetres in the skinned upper body's rest frame.
// Evaluate muscle insertions only once. At playback the displacement
// vectors rotate with the arm and the belly moves up on elbow flexion.
// Keep the reference coordinates of the pores, veins and print intact.
export function armVolumes(geometry,sides,state,bind){
  const {bindPoint:b,position:p}=geometry.attributes
  const arms=sides.map(()=>[])
  for(let i=0;i<b.count;i++){
    const w=b.getW(i),h=b.getY(i)*1000
    if(w<.015||h>563||h<-34)continue
    const x=b.getX(i)*1000,z=b.getZ(i)*1000,az=Math.abs(z),side=z>0?1:-1
    // The taut sleeve bridges the individual heads of the deltoid.
    const sleeve=state.female?1-.54*s(h,246,410):1
    const weight=s(w,.018,.79)*s(h,-34,18)*(1-s(h,503,563))*sleeve
    const axisZ=185-13*bell(h-343,71)
    const axisX=-9*bell(h-146,80)-13*bell(h-373,91)+6*bell(h-239,54)
    const a=x-axisX,c=az-axisZ,r=Math.hypot(a,c)
    if(r<12)continue
    const f=a/r,u=c/r
    const theta=Math.atan2(f,u)
    const band=(center,size)=>bell(theta-center,size)
    const lateral=s(u,-.01,.86),inner=s(-u,.02,.79)
    const front=s(f,.12,.83),back=s(-f,.07,.83)
    // The cap curves diagonally into the lateral humerus. Separate its
    // three heads with very shallow furrows where the tendons converge.
    const shoulder=bell(h-483,62)
    const delta=bell(h-370-6*f-68*f*f,25)
    const heads=band(.24+(h-396)*.006,.12)+band(-.28-(h-397)*.005,.17)
    const cap=shoulder*(2.6*band(.38,.56)+4.7*band(-.91,.76)-2.8*heads)
      +5.1*bell(h-412-5*f,47)*band(.03,.73)
      +6.4*bell(h-497,51)*lateral-5.8*bell(h-391-18*f,26)*lateral+2.81*bell(h-342,39)*band(-.1,.95)
      -delta*(4.91*band(1.04,.39)+4.56*band(-.96,.45))
    // The two heads of the biceps narrow to a tendon at the elbow.
    // The brachialis remains visible to either side of that tendon.
    const outer=band(.91+(h-310)*.0026,.44),short=band(1.79,.52)
    const peak=bell(h-331,58)
    const distal=bell(h-286,43)
    const biceps=peak*(1.6*outer+2.3*short-2.0*band(1.37,.16))
       +distal*(4.9*front+2.7*inner)-2.3*bell(h-246-13*u,17)*front
    const brachial=bell(h-304,56)*(3.4*band(.17,.37)-3.6*band(.545,.18))
    // The triceps has two distinct fleshy margins above a flatter
    // tendon. Its inside edge is visible from behind the shoulder.
    const split=-1.24+.007*(h-293)
    const triceps=bell(h-343,68)*(3.4*band(-.62,.55)+4.7*band(-2.02,.53)
      -3.5*band(split,.22)-2.7*band(-.167,.17))
      +bell(h-293,37)*(6.9*back+1.7*lateral)
      -3.7*bell(h-284,44)*band(-1.3,.24)
      -5*inner*bell(h-366,48)-4.3*back*bell(h-368,55)
    const tip=bell(h-226,21)
    const elbow=tip*(9.2*back+2.5*inner)+bell(h-254,31)*(3.21+2.14*inner)
    // The thumb-side muscle originates above the lateral epicondyle
    // and runs towards the radius. The wrist bones stay narrower.
    const radial=band(.29+.004*(221-h),.42)
    const extensor=band(-.41+.0043*(200-h),.33)
    const ridge=bell(h-154,77)*(4.3*radial+2.8*extensor
      -1.95*band(.007+.0037*(200-h),.16))
    const lower=bell(h-110,87)*(1.4+2.4*inner+1.3*lateral+2.43*front)
      +bell(h-54,43)*(2.7*band(1.5,.7)+1.7)
      +bell(h-177,51)*(2.1*inner-2.5*back)+ridge
    const stretch=bell(h-270,57)*(2.2*front+2.21*inner+1.55*lateral)
    const contraction=bell(h-337,55)*(3.8*outer+4.9*front+3.4*band(-.57,.54))
      +bell(h-352,49)*(7.45*short+2.44*front)+1.9*bell(h-299,38)*front
      +bell(h-174,76)*2.9*band(.31,.56)
      +bell(h-305,48)*(4.7*band(.42,.43)+3.6*band(-.8,.53))
      -bell(h-354,39)*band(1.02,.54)*5.44
      -bell(h-228-8*u,11)*s(f,.16,.86)*5.4
      +bell(h-224,19)*(3.7*back+1.4*lateral)
    // The cap narrows to a long V on the outside of the humerus.
    // Blend its lower edge into the brachialis rather than making a
    // circumferential groove at the top of the biceps.
    const support=bell(h-445,54)*(.57*lateral+2.1*front+3.8*back)
    const taper=bell(h-314,72)*(3.6+1.2*lateral+2.1*inner)
      +2.6*bell(h-158,52)*lateral+1.84*bell(h-124,58)*inner
    const bridge=bell(h-391-20*f,39)*(3.9*lateral-6.9*front+2.6*back)
    const width=(cap+biceps+brachial+triceps+elbow+lower+bridge-taper)*weight
    const inward=bell(h-366,64)*5.5
    const elbowRest=bell(h-260,46)*.0038*back
    const vec=side*weight*.001
    const arm=arms[side>0?0:1]
    arm.push({i:3*i,f:f*.001,u:u*.001*side,weight,width,stretch,contraction,
      shorten:.0067*weight*front*peak-elbowRest*weight,cap:support*weight,inward:inward*vec,blend:s(h,195,269),
      lateral:vec*(.6*bell(h-272,36)+1.54*bell(h-84,85)),
      relax:1-s(h,178,295)})
  }
  if(bind)bind.arms=arms
  const a=p.array
  return ()=>{
    const {grab=0,cradle=0,reach=0}=state
    const guard=Math.max(grab,cradle)
    for(let k=0;k<2;k++){
      const shoulder=sides[k].shoulder.matrixWorld.elements
      const elbow=sides[k].elbow.matrixWorld.elements
      const flex=s(sides[k].elbow.rotation.z,.12,1.95)
      const close=1-s(Math.abs(sides[k].shoulder.rotation.x),.015,.117)
      const flexed=Math.max(grab,cradle*.58,state.hold??0)
      for(const v of arms[k]){
        const release=1-v.relax*guard
        const gain=release*(1-(.71+.14*v.relax)*reach)
        const depth=gain*(v.width+v.cap*flexed+v.weight*(v.stretch*(1-flex)+v.contraction*flex))
        const x=v.f*depth,z=v.u*depth+gain*(v.lateral*(1-.64*flex)+v.inward*(close*(1-flex)-.28))
        const y=v.shorten*flex*gain
        const A=v.blend,B=1-A,i=v.i
        a[i]+=A*(x*shoulder[0]+y*shoulder[4]+z*shoulder[8])+B*(x*elbow[0]+z*elbow[8])
        a[i+1]+=A*(x*shoulder[1]+y*shoulder[5]+z*shoulder[9])+B*(x*elbow[1]+z*elbow[9])
        a[i+2]+=A*(x*shoulder[2]+y*shoulder[6]+z*shoulder[10])+B*(x*elbow[2]+z*elbow[10])
      }
    }
  }
}
