// A single chart for the right leg, mirrored for the left. Weight each
// study by its facing angle here, never by the camera during a routine.
import {MathUtils} from 'three'
import {displayRig} from '../../web/visuals/rig.js'
import {tile} from './art.mjs'
import pelvis from '../../pose/assets/pelvis.json' with {type:'json'}

const {lerp,clamp,smoothstep:s}=MathUtils
const bell=(n,w)=>Math.exp(-n*n/(w*w))
const turn=Math.PI*2

function study(photo,column,bearing){
  const {W,H,lum,type,layers,average}=tile(photo,column,0,5,1)
  const light=new Float32Array(W*H),height=light.slice()
  const left=new Int32Array(H).fill(W),right=new Int32Array(H)
  for(let y=3;y<H-3;y++)for(let x=3;x<W-3;x++){
    const i=y*W+x
    if(type[i]!==1)continue
    left[y]=Math.min(left[y],x)
    right[y]=Math.max(right[y],x)
    // Reject skin/shorts, skin/sock and skin/paper boundaries. Extract
    // pore and tendon scale variation separately from the studio light.
    if(type[i-3]!==1||type[i+3]!==1||type[i-3*W]!==1||type[i+3*W]!==1)continue
    const near=average(layers[0],x,y,2,17)
    const mid=average(layers[0],x,y,8,120)
    const low=average(layers[0],x,y,26,700)
    const base=average(layers[0],x,y,64,2500)
    if(!near||!mid||!low||!base)continue
    const inv=1/Math.max(91,mid)
    const pore=(lum[i]-near)*inv,detail=(near-mid)*inv
    const form=(mid-low+.49*(low-base))*inv
    light[i]=clamp(.85*pore+1.13*detail+.94*form,-.24,.23)
    height[i]=clamp(.58*pore+1.3*detail+3.1*form,-.53,.53)
  }
  const a=bearing*Math.PI/180
  return {W,H,left,right,light,height,dx:Math.sin(a),dz:Math.cos(a)}
}

// Rows are not evenly spaced. Match the actual silhouette on each scan
// line, including the changing width at the knee and pressed inner thigh.
function register(photo){
  const rig=displayRig('female')
  rig.applyPose({})
  const leg=rig.root.getObjectsByProperty('isMesh',true).find(m=>m.material.userData.leotard)
  const {position:p,cutPoint}=leg.geometry.attributes
  const {stride,count}=leg.geometry.userData.rings
  // The imported thigh loops run diagonally. Intersect each column
  // with the same horizontal scan line before measuring its silhouette.
  const {blendRows}=pelvis
  const columns=Array.from({length:stride-1},(_,i)=>[i])
  pelvis.vertices.forEach((v,i)=>{
    const row=v[4],col=v[5]
    if(row<=blendRows)columns[col][row]=count+i
  })
  const top=cutPoint.getX(0)
  const above=blendRows*stride
  const depths=new Float32Array(above+count)
  const px=depths.slice(),pz=depths.slice()
  for(let i=0;i<count;i++){
    depths[above+i]=cutPoint.getX(i)
    px[above+i]=p.getX(i)
    pz[above+i]=p.getZ(i)
  }
  for(let i=0;i<above;i++){
    const column=columns[(i%stride)%(stride-1)]
    const d=depths[i]=lerp(.102,top,Math.floor(i/stride)/blendRows)
    let k=1
    while(k+1<column.length&&cutPoint.getX(column[k])>d)k++
    const a=column[k-1],b=column[k]
    const t=clamp((cutPoint.getX(a)-d)/(cutPoint.getX(a)-cutPoint.getX(b)),0,1)
    px[i]=lerp(p.getX(a),p.getX(b),t)
    pz[i]=lerp(p.getZ(a),p.getZ(b),t)
  }
  const views=[90,45,0,-90,180].map((a,i)=>study(photo,i,a))
  for(const view of views){
    const {dx,dz}=view
    const x=new Float32Array(depths.length)
    for(let i=0;i<x.length;i+=stride){
      let lo=Infinity,hi=-Infinity
      for(let j=i;j<i+stride;j++){
        x[j]=px[j]*dz-pz[j]*dx
        lo=Math.min(lo,x[j]);hi=Math.max(hi,x[j])
      }
      for(let j=i;j<i+stride;j++)x[j]=(x[j]-lo)/Math.max(.0001,hi-lo)
    }
    view.x=x
  }
  let row=0
  return (d,phi,texel)=>{
    if(d<=depths[0]){texel.height=texel.light=0;return}
    while(row+2*stride<depths.length&&depths[row+stride]<d)row+=stride
    const t=(d-depths[row])/Math.max(1.e-6,depths[row+stride]-depths[row])
    const j=(stride-1)*((phi/turn+1)%1),k=Math.floor(j),i=row+k
    const f=Math.cos(phi),u=Math.sin(phi)
    let sum=0,value=0,depth=0
    for(const {W,H,left,right,light,height,dx,dz,x} of views){
      const w=Math.max(0,dx*f+dz*u)**6
      if(w<.0001)continue
      const y=clamp(Math.round((d-.032)*H/.84-.5),0,H-1)
      if(right[y]<=left[y])continue
      const a=lerp(x[i],x[i+1],j-k),b=lerp(x[i+stride],x[i+stride+1],j-k)
      const h=lerp(left[y],right[y],lerp(a,b,t))
      const l=Math.floor(h),n=l+y*W
      value+=w*lerp(light[n],light[n+1],h-l)
      depth+=w*lerp(height[n],height[n+1],h-l)
      sum+=w
    }
    const gain=s(d,.102,.145)*(1-s(d,.765,.801))/Math.max(.01,sum)
    texel.height=depth*gain
    texel.light=value*gain
  }
}

// Soft ridges follow the long axis of the muscle. The height field is
// in mm and the diffuse contribution is in log light, as on the arms.
// Each path is described by [distance from hip in mm, angle in degrees].
function anatomy(height,light){
  function ridge(width,mm,tone,path){
    for(let y=0;y<1024;y++){
      const d=32+(y+.5)*840/1024
      const start=path[0][0],end=path.at(-1)[0]
      if(d<=start||d>=end)continue
      let i=1
      while(path[i][0]<d)i++
      const a=path[i-1],b=path[i],l=path[Math.max(0,i-2)],r=path[Math.min(path.length-1,i+1)]
      const span=b[0]-a[0],t=(d-a[0])/span
      const m=(b[1]-l[1])/(b[0]-l[0]),n=(r[1]-a[1])/(r[0]-a[0])
      const center=lerp(a[1],b[1],t*t*(3-2*t))+span*t*(1-t)*(m*(1-t)-n*t)
      const falloff=Math.min(62,(end-start)*.38)
      const w=s(d,start,start+falloff)*(1-s(d,end-falloff,end))
      for(let x=0;x<768;x++){
        const angle=360*(x-8)/751
        const delta=(angle-center+540)%360-180
        if(Math.abs(delta)>3.6*width)continue
        const j=y*768+x,shape=bell(delta,width)*w
        height[j]+=mm*shape
        light[j]+=tone*shape
      }
    }
  }
  // Rectus femoris, outer sweep and medial teardrop above the patella.
  ridge(18,1.4,.087,[[109,25],[208,12],[294,5],[382,0]])
  ridge(8,-1.25,-.089,[[138,43],[211,31],[292,24],[371,13],[414,24]])
  ridge(20,1.68,.082,[[137,72],[245,58],[330,42],[398,32]])
  ridge(14,2.1,.115,[[273,-43],[332,-36],[384,-29],[412,-18]])
  ridge(7,-1.1,-.105,[[285,-27],[361,-18],[392,-10],[414,0]])
  ridge(13,-1.3,-.074,[[186,109],[282,99],[363,83],[424,83]])
  // Side of the knee, patellar tendon and tibial tuberosity.
  for(const side of [-1,1]){
    ridge(9,-1.28,-.137,[[380,42*side],[420,30*side],[450,34*side],[483,17*side],[515,14*side]])
    ridge(15,1.2,.092,[[389,58*side],[433,62*side],[467,48*side]])
    ridge(10,1.14,.085,[[314,149*side],[379,143*side],[444,129*side],[482,124*side]])
  }
  ridge(17,1.2,.128,[[402,4],[433,1],[458,1],[482,-5]])
  ridge(10,1.34,.117,[[462,-4],[506,-7],[555,-12],[709,-11],[803,-3]])
  ridge(8,-.94,-.077,[[489,13],[559,6],[656,9],[742,14]])
  ridge(15,1.3,.085,[[480,54],[526,37],[635,35],[726,24]])
  // Gastrocnemius heads end at different heights. Their common tendon
  // narrows and runs down the back of the ankle into the heel.
  ridge(20,1.83,.093,[[473,142],[529,151],[597,154],[676,169]])
  ridge(21,1.87,.111,[[467,210],[531,219],[593,213],[688,183]])
  ridge(10,-.96,-.068,[[514,183],[579,178],[625,180]])
  ridge(11,-1.15,-.098,[[482,105],[572,99],[662,117],[761,142]])
  ridge(12,1.15,.083,[[619,182],[704,180],[808,177]])
  ridge(9,-1,-.085,[[609,233],[705,215],[792,219]])
}

export function legStudy(photo,out){
  const sample=register(photo),texel={}
  const height=new Float32Array(768*1024),light=height.slice()
  for(let y=0;y<1024;y++)for(let x=0;x<768;x++){
    const i=y*768+x
    sample(.032+.84*(y+.5)/1024,turn*(x-8)/751,texel)
    height[i]=texel.height
    light[i]=texel.light
  }
  anatomy(height,light)
  for(let i=0;i<height.length;i++){
    const j=1536*(1024+Math.floor(i/768))+i%768
    out[j]=clamp(Math.round(128+40*height[i]),0,255)
    out[j+768]=clamp(Math.round(128+361*light[i]),0,255)
  }
}
