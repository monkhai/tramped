import {MathUtils,Matrix3} from 'three'
import {refreshNormals} from '../../pose/normals.js'
import {stillPose} from '../../web/visuals/stills.js'
import {handPath} from './grip.js'

const {smoothstep:s,lerp}=MathUtils
export const anchors=['straight','takeoff','tuck','pike','standing','twist','front','back','seat']
const supporting=anchors.slice(4).map(stillPose)
export const precision=32000

// A patch's local frame follows the underlying skeleton. The two end
// sculpts supply only small residuals on top of the *current* skinned
// position. No vertex ever travels on a chord between distant poses.
export function bones(rig){
  const {lumbar,middle,chest,neck}=rig.joints
  return [lumbar.parent,lumbar,middle,chest,neck,...rig.sides.flatMap(
    ({shoulder,elbow,wrist,thigh,knee,ankle})=>[shoulder,elbow,wrist,thigh,knee,ankle])]
}
const [body,arm,hand]=[0,1,2]
function frame(mesh,i,side){
  const {bindPoint:b,cutPoint}=mesh.geometry.attributes
  const base=side===1?5:11
  if(!b){
    if(mesh.material.name.startsWith('Rib'))return [base+5,base+5,0]
    if(cutPoint){
      const d=cutPoint.getX(i)
      if(d<.22)return [0,base+3,s(d,0,.22)]
      return [base+3,base+4,s(d,.341,.55)]
    }
    return [4,4,0]
  }
  const h=b.getY(i),w=b.getW(i)
  // Match both the bone basis and the pose weight on either side of
  // each junction. A categorical change leaves a ring on a moving arm
  // even when each of the three endpoint meshes is perfectly smooth.
  if(h<.35&&w>.82){
    if(h<.116)return [base+1,base+2,1-s(h,-.01,.089),hand,s(h,.015,.116)]
    return [base,base+1,1-s(h,.158,.298),arm,s(h,.236,.350)]
  }
  if(h<.26)return [0,1,s(h,.075,.243)]
  if(h<.35)return [1,3,s(h,.26,.35)]
  if(h<.52)return [3,base,s(w,.13,.82)*(1-s(h,.47,.52))]
  return [3,4,s(h,.52,.66)]
}

export function influences(p){
  const knee=s(p.knee??0,32,144),hip=s(p.hip??0,42,125)
  const fold=hip*knee
  const up=s(p.shoulder??0,74,180)
  const grip=s(p.knee??0,106,144)*s(p.hip??0,87,126)
  const reach=s(p.elbow??0,12,101)*fold
  const pike=s(p.hip??0,51,101.9)*s(p.elbow??0,35,103.6)*(1-s(p.knee??0,0,88))
  const weights=anchors.map(()=>[0,0,0])
  // Independent of playback time, direction and camera. The extended
  // pike releases the knee compression before the palms take the calf.
  for(const [part,tuck] of [fold,reach,grip].entries()){
    const extended=(1-tuck)*(1-pike)
    weights[0][part]=extended*(1-up)
    weights[1][part]=extended*up
    weights[2][part]=tuck
    weights[3][part]=(1-tuck)*pike
  }
  // Compact support for the five additional studies. They cannot bleed
  // into unrelated clips, e.g. the planted sock into straight flight.
  for(const [k,q] of supporting.entries()){
    let d=0
    for(const key of ['hip','knee','ankle','shoulder','spread','elbow','lumbar','neck'])
      d+=((p[key]??0)-(q[key]??0))**2
    if(d>=24**2)continue
    const amount=1-s(Math.sqrt(d),0,24)
    for(const row of weights)for(let i=0;i<3;i++)row[i]*=1-amount
    weights[k+4].fill(amount)
  }
  return weights
}

function weld(g){
  const {stride,count}=g.userData.rings??{}
  if(!stride)return
  const p=g.attributes.normal.array
  for(let i=0;i<count;i+=stride){
    const l=i*3,r=(i+stride-1)*3
    const x=p[l]+p[r],y=p[l+1]+p[r+1],z=p[l+2]+p[r+2]
    const length=Math.sqrt(x*x+y*y+z*z)||1
    p[l]=p[r]=x/length;p[l+1]=p[r+1]=y/length;p[l+2]=p[r+2]=z/length
    const h=g.attributes.cutPoint?.getX(i)
    if(h<.05)for(const j of [l,r,(l+r)/2]){
      const d=p[j+2]*s(h,-.01,.05)
      const len=Math.hypot(p[j],p[j+1],d)||1
      p[j]/=len;p[j+1]/=len;p[j+2]=d/len
    }
  }
}

function patch(mesh,joints,offset,data,inverses){
  const g=mesh.geometry
  const {position,normal,bindPoint:b}=g.attributes
  const saved=position.array.slice(),normals=normal.array.slice()
  const n=position.count,first=new Uint8Array(n),second=first.slice(),regions=first.slice()
  const blends=new Float32Array(n),crossfade=new Float32Array(n)
  const side=mesh.material.name.startsWith('Rib')?(mesh.parent.parent===joints[10]?1:-1):
    Math.sign(position.getZ(position.count-1))
  for(let i=0;i<n;i++){
    const sign=b?Math.sign(b.getZ(i)):side
    const [a,c,w,part=body,t=0]=frame(mesh,i,sign)
    first[i]=a
    second[i]=c
    regions[i]=part
    blends[i]=w
    crossfade[i]=t
  }
  const basis=new Matrix3(),relative=new Matrix3()
  const transforms=inverses.map(row=>row.map(()=>new Matrix3()))
  const rings=g.userData.rings
  const seam=mesh.material.name.startsWith('Silver')?rings:null
  const press=new Float32Array(n)
  if(seam){
    const uv=g.attributes.uv
    for(let i=0;i<n;i++){
      const back=-Math.cos(uv.getX(i)*Math.PI*2)
      const d=g.attributes.cutPoint.getX(i)
      press[i]=s(back,-.15,.87)*Math.exp(-(((d-.040)/.092)**2))*s(d,-.097,-.038)
    }
  }
  function save(){
    saved.set(position.array)
    normals.set(normal.array)
  }
  function apply(weights,active,fit){
    const out=position.array
    const mid=s(fit.knee,38,75)*s(fit.hip,26,81)*(1-s(fit.hip,92,143))*(1-fit.sit)
    const angle=fit.lean*Math.PI/180
    const moveX=-.019*Math.sin(angle)*mid,moveY=.019*Math.cos(angle)*mid
    basis.setFromMatrix4(mesh.matrixWorld).transpose()
    for(let j=0;j<joints.length;j++){
      relative.setFromMatrix4(joints[j].matrixWorld).premultiply(basis)
      for(const k of active)transforms[k][j].multiplyMatrices(relative,inverses[k][j])
    }
    for(let i=0,j=0;i<n;i++,j+=3){
      const region=regions[i],next=Math.max(0,region-1)
      let u=0,v=0,d=0
      for(let aIndex=0;aIndex<active.length;aIndex++){
        const k=active[aIndex]
        const gain=lerp(weights[k][region],weights[k][next],crossfade[i])
        if(!gain)continue
        const t=transforms[k],a=t[first[i]].elements,c=t[second[i]].elements
        const f=blends[i],field=data[k],at=j+offset
        const x=field[at]*gain,y=field[at+1]*gain,z=field[at+2]*gain
        u+=lerp(a[0]*x+a[3]*y+a[6]*z,c[0]*x+c[3]*y+c[6]*z,f)
        v+=lerp(a[1]*x+a[4]*y+a[7]*z,c[1]*x+c[4]*y+c[7]*z,f)
        d+=lerp(a[2]*x+a[5]*y+a[8]*z,c[2]*x+c[5]*y+c[8]*z,f)
      }
      out[j]+=u/precision+moveX*press[i]
      out[j+1]+=v/precision+moveY*press[i]
      out[j+2]+=d/precision
    }
    position.needsUpdate=true
    refreshNormals(g)
    weld(g)
  }
  function reset(){
    position.copyArray(saved)
    normal.copyArray(normals)
    position.needsUpdate=normal.needsUpdate=true
  }
  return {apply,reset,save}
}

export function bindSculpt(rig,{fields,frames}){
  rig.applyPose({spread:9})
  const joints=bones(rig)
  const inverses=frames.map(row=>row.map(m=>new Matrix3().fromArray(m).transpose()))
  const patches=[]
  let start=0,dirty=false
  rig.root.traverse(m=>{
    if(!m.isMesh)return
    patches.push(patch(m,joints,start,fields,inverses))
    start+=3*m.geometry.attributes.position.count
    m.frustumCulled=false
  })
  if(fields.some(field=>field.length!==start))throw Error('The sculpt and rig topologies differ')
  const grip=handPath(rig)
  return (p,enabled=true)=>{
    // Both the JS and Wasm rig cache unchanged limbs. Give each its
    // original buffers back before asking it for a new pose.
    if(dirty)for(const part of patches)part.reset()
    const result=rig.applyPose(p)
    if(enabled){
      const weights=influences(p)
      const active=weights.map((_,k)=>k).filter(k=>weights[k].some(x=>x>0))
      for(const part of patches)part.save()
      grip(p,result)
      for(const part of patches)part.apply(weights,active,result)
    }
    dirty=enabled
    return result
  }
}
