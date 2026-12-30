import {BufferAttribute,Euler,MathUtils,Quaternion,Vector3} from 'three'
import source from '../../pose/assets/pelvis.json' with {type:'json'}
import {waistSection} from './female.js'
import {legPoint} from './legs.js'

const {smoothstep:s,lerp}=MathUtils
const {steps,blendRows,vertices,quads}=source
export const pelvis={steps,join:.242,count:vertices.length}

// The two halves of the MPFB mesh share a boundary down the centre of
// the suit. The first 80 indices point directly into the uppermost ring
// of each leg. Reverse the winding when mirroring the second half.
function attach(g,side,start){
  const index=i=>i>=steps?start+i-steps:side===1?i:(steps-i)%steps
  const source=g.index.array
  const Index=g.attributes.position.count>65535?Uint32Array:Uint16Array
  const triangles=new Index(source.length+6*quads.length)
  triangles.set(source)
  let at=source.length
  for(const face of quads){
    const a=index(face[0]),b=index(face[1]),c=index(face[2]),d=index(face[3])
    triangles[at++]=a
    triangles[at++]=side===1?c:b
    triangles[at++]=side===1?b:c
    triangles[at++]=a
    triangles[at++]=side===1?d:c
    triangles[at++]=side===1?c:d
  }
  g.setIndex(new BufferAttribute(triangles,1))
}

export function fitPelvis(g,side,thigh,state){
  const {position,cutPoint,uv,color}=g.attributes
  const start=g.userData.rings.count
  attach(g,side,start)
  state.hips??={}
  state.hips[side]=thigh
  const skin=new Float64Array(7*vertices.length),seam=[]
  for(let j=0;j<vertices.length;j++){
    const [forward,depth,width,weight,row,col]=vertices[j]
    const i=start+j
    let x=forward*.00001,d=depth*.00001,z=width*.00001,w=weight*.0001
    // Tension over the abdomen, then the same waist as the torso.
    const panel=s(x,.005,.064)*(1-s(z,.018,.102))*(1-s(d,.04,.091))
    x=lerp(x,.093-.059*d-5.7*Math.max(0,d-.024)**2-1.55*z*z,.78*panel)
    x+=.012*s(-x,.044,.121)*(1-s(z,0,.064))*(1-s(d,-.012,.08))
    const waist=s(-d,.019,.103),section=waistSection(-d)
    const t=Math.atan2(.652*z,x-.010),inset=1-.17*s(-d,.098,.129)
    x=lerp(x,section.center+section.depth*Math.cos(t)*inset,waist)
    z=width?lerp(z,section.width*Math.sin(t)*inset,waist):0
    // The outer hip rolls into the fold. Keep the waist fixed to the
    // pelvis and retain volume over the back of a deeply flexed thigh.
    const back=s(-x,.014,.09)*(1-s(d,.08,.151))
    w=lerp(w,s(d,-.113,.112),s(z,.081,.155)*.64)*(1-waist)
    w=Math.min(1,w+.119*back*(1-s(z,.022,.083))*(1-s(-d,.014,.078)))
    if(row<=blendRows){
      const angle=col*2*Math.PI/steps,blend=1-s(row,1,blendRows+1)
      d=lerp(d,pelvis.join-row*.0081,blend)
      const [px,pz]=legPoint(d,Math.cos(angle),Math.sin(angle))
      x=lerp(x,px,blend)
      const inside=pz>.021?pz:.0006+.0033*Math.log1p(Math.exp((pz-.0006)/.0033))
      z=lerp(z,lerp(pz,inside,s(d,.082,.194)),blend)
      w=lerp(w,1,blend)
    }
    const turn=Math.atan2(side*(z-.075),x-.012)/(2*Math.PI)
    const u=turn<0?1+turn:turn
    cutPoint.setXYZ(i,d,d,0)
    uv.setXY(i,u,d)
    const light=1-.14*(1-s(z,.003,.035))*s(d,.069,.142)
    color.setXYZ(i,light,light,light)
    const relief=.010*back*Math.exp(-(((d-.024)/.072)**2))*s(z,.009,.048)
    // Each centre vertex sees both femurs equally, including on the
    // runway when one knee is lifting and the other leg is extended.
    const share=.5*(1-s(z,0,.045))*(1-s(d,.092,.133))
    if(!width)seam.push(i)
    skin.set([x,-d,side*z,w,share,relief,u],j*7)
  }

  const v=new Vector3(),q=new Quaternion(),last=new Euler()
  function bend(j,offset,bone,flex){
    const w=skin[j+3]
    q.set(bone.x*w,bone.y*w,bone.z*w,1+(bone.w-1)*w).normalize()
    v.set(skin[j]-skin[j+5]*flex,skin[j+1],skin[j+2]-offset).applyQuaternion(q)
    v.z+=offset
    return v
  }
  function draw(){
    const a=thigh.quaternion,b=(state.hips[-side]??thigh).quaternion
    const flex=s(a.z,.1,.77),other=s(b.z,.1,.77),offset=thigh.position.z
    for(let j=0,i=start;j<skin.length;j+=7,i++){
      const {x,y,z}=bend(j,offset,a,flex),share=skin[j+4]
      if(share){
        bend(j,-offset,b,other)
        position.setXYZ(i,lerp(x,v.x,share),lerp(y,v.y,share),lerp(z,v.z,share))
      }else position.setXYZ(i,x,y,z)
    }
  }
  function changed(){
    const other=state.hips[-side]?.rotation
    if(!other||last.equals(other))return false
    last.copy(other)
    return true
  }
  return {skin,draw,changed,seam}
}
