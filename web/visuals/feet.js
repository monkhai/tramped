import {MathUtils,Color} from 'three'
import {refreshNormals,refreshBounds} from '../../pose/normals.js'
import {bindGeometry} from './buffers.js'
import {math} from '../../engine/runtime.js'
import {footPacket} from '../../engine/packets.js'
const {smoothstep:s,lerp}=MathUtils
const bell=(x,w)=>Math.exp(-(x*x)/(w*w))
const turn=2*Math.PI
const radians=Math.PI/180
const sine=Math.sin(73*radians),cosine=Math.cos(73*radians)

// The point is a second sock shape in the shin's frame. Columns in mm
// are original knitting course, distance below the ankle, heel-side and
// instep contours, half breadth and lateral offset from the ankle axis.
// The first rows tuck inside the cuff. The heel leads into an arch on
// the sole while the instep follows the shin all the way into the toes.
const point=[
  [-59,-47,  0,  1, .1,  0],[-57,-43,-25, 23,20, 0],
  [-49,-34,-32, 35,28,  0],[-40,-24,-38, 40,32, 0],
  [-24, -9,-49, 44,35,  0],[ -8,  5,-60, 48,37, 0],
  [ 10, 20,-67, 51,37,  0],[ 24, 32,-66, 52,36, 0],
  [ 41, 48,-54, 52,34,  1],[ 65, 68,-34, 51,35, 2],
  [ 85, 88,-22, 48,38,  3],[111,115,-14, 43,41, 4],
  [128,132,-13, 41,42,  3],[147,151,-13, 38,42, 2],
  [166,169,-12, 34,40, -2],[178,180,-10, 30,36,-5],
  [190,193, -8, 26,31,-11],[198,202, -6, 22,25,-17],
  [204,210, -3, 18,18,-22],[208,215,  2, 13,11,-25],
  [209,217.046,7,7.3,.1,-25]
]

// Hermite interpolation follows the measured inflections at the heel
// and toe, rather than putting a straight cone between two sections.
function section(u){
  const z=point.length-1
  let k=0
  while(k<z-1&&point[k+1][0]<u)k++
  const a=point[k],b=point[k+1],l=point[Math.max(0,k-1)],r=point[Math.min(z,k+2)]
  const w=b[0]-a[0],t=MathUtils.clamp((u-a[0])/w,0,1)
  return a.slice(1).map((v,i)=>{
    const j=i+1,da=(b[j]-l[j])/(b[0]-l[0]),db=(r[j]-v)/(r[0]-a[0])
    return .001*(lerp(v,b[j],t*t*(3-2*t))+t*(1-t)*w*((1-t)*da-t*db))
  })
}

// Inside surfaces flatten against the other sock. A smooth maximum
// preserves the round shoulder of the big toe either side of the gap.
const inner=z=>.00055+.0024*Math.log1p(Math.exp((z-.00055)/.0024))
// Under a stretched sock the ball of the foot takes most of the width.
// The little toes finish earlier and the knit bridges the shallow gaps.
const digits=[[-.024,.214,.014],[-.002,.206,.009],[.016,.194,.008],
  [.031,.183,.0074],[.044,.173,.0068]]
function toeBox(z,d){
  let shape=0
  for(const [x,end,w] of digits){
    const q=(z-x)/w,weight=bell(d-end+.012,.024)
    shape+=(1.55*bell(q,.91)-.79*bell(q,1.5))*weight
  }
  return shape
}
export function fitSock(mesh,ankle,side,state){
  const {geometry:g,material}=mesh
  const {position:p,uv,color}=g.attributes
  const flat=p.array.slice(),extended=p.array.slice(),loaded=p.array.slice()
  const squeeze=new Float32Array(p.count),rise=squeeze.slice()
  const knit=new Color(0xe5e2ef)
  let t0,profile
  for(let i=0;i<p.count;i++){
    const t=uv.getY(i),phi=turn*uv.getX(i),u=Math.sin(phi)*side,f=Math.cos(phi)
    if(t!==t0){t0=t;profile=section(t*1000)}
    const [d,rear,front,width,offset]=profile
    const sole=Math.max(f,0),top=Math.max(-f,0)
    const z=offset+u*width-.0038*s(d,.04,.16)
    const arch=.007*bell(d-.086,.041)*s(-u,-.2,.79)*sole
    const tendon=.0019*bell(d-.054,.061)*bell(u+.15,.29)*top
    const hollow=.0023*bell(d-.064,.027)*bell(u-.52,.36)*top
    const gathered=bell(d-.001,.024)
    const crease=.58*Math.sin(d*374+u*3.1)+.42*Math.cos(d*576-u*2.4)
    const pad=d>.103?toeBox(z,d):0
    const nail=s(d,.124,.16)*(1-s(d,.20,.217))
    const toes=.0023*nail*pad*top+.0015*bell(d-.149,.013)*top-.0013*bell(d-.171,.007)*top
    const archBand=.0015*bell(d-.048-.028*u,.006)-.0012*bell(d-.041-.028*u,.008)
    const x=lerp(front,rear,.5+.5*f)+arch+tendon-hollow+toes-.0009*gathered*crease*f+archBand*sole
    const depth=d+.0018*(pad-.43)*nail*s(d,.144,.208)
    // Return the profile to the sock's bind axes, preserving all of the
    // rig's mirror, ankle roll and leg rotation when the parent moves.
    extended[i*3]=-sine*x+cosine*depth
    extended[i*3+1]=cosine*x+sine*depth
    extended[i*3+2]=side*(inner(.041+z+.0006*u*gathered*crease)-.041)
    // Closing into the tuck presses the inner ankle line together.
    // Roll from the little toe toward the big toe under the sock,
    // retaining a slight separation between the two big toes.
    const outer=s(u,-.68,.77)
    const contactLine=.041+extended[i*3+2]*side
    const compressed=contactLine-.0118*(1-s(d,.157,.201))*(1-outer)-
      .012*outer*s(d,.068,.17)+.0038*s(d,.192,.217)
    squeeze[i]=side*(inner(compressed)-contactLine)
    rise[i]=.0048*s(u,-.3,.72)*s(d,.113,.198)*s(contactLine,.012,.061)+.0061*s(d,.177,.213)
    // When standing, lift only the top of the knit over the digits.
    // Preserve the loaded sole and the ankle used for contact.
    const ball=s(t,.124,.160)*(1-s(t,.20,.209))
    const restPad=ball?toeBox(side*flat[i*3+2],t+.006):0
    flat[i*3]-=.0033*restPad*ball*top+.0018*bell(t-.156,.014)*top
    flat[i*3+1]+=.0033*(restPad-.38)*ball*s(t,.131,.199)
    flat[i*3+2]=side*(inner(.041+side*flat[i*3+2])-.041)
    const contact=1-s(.041+z,0,.015)
    const shade=1-.26*contact-.2*bell(d+.019,.026)-.048*sole+
      .032*gathered*crease+.122*pad*nail*top-.07*bell(d-.169,.007)*top
    color.setXYZ(i,knit.r*shade,knit.g*shade,knit.b*shade)
  }
  material.roughness=.79
  material.bumpScale=.00012
  // A curved toe seam, heel cup, and alternating ribs of the elastic.
  material.userData.threads=`
    float phi=clothUV.x*6.2831853, x=clothUV.y;
    float course=92.*phi+1.35*sin(18.*x+2.*sin(phi));
    float toe=x-.169+.013*sin(phi)*legSign;
    float knit=.054*rib(course)+.031*rib(2070.*x)*rib(course+.8);
    float sole=smoothstep(.03,.82,cos(phi));
    diffuseColor.rgb*=1. + knit*(1.-.66*smoothstep(-.004,.005,toe))
      -.108*seam(toe,.00093)-.10*sole+.066*seam(toe+.0018,.001)
      +(.033*rib(42.*phi+.7*sin(22.*x))+.017*rib(x*411.+sin(phi)*4.))*(1.-smoothstep(.066,.154,x))
      -.075*seam(x-.025-.023*cos(phi),.0014)*sole;
  `
  const stride=p.count/pointCount(uv)
  const job=math?.bindMesh&&bindGeometry(g,footPacket({flat,extended,squeeze,rise}),2*p.count)
  const xyz=p.array
  let previous=-1,lastSqueeze=-1,wasPlanted=false
  return ()=>{
    const k=s(-ankle.rotation.z,9*radians,73*radians)
    const close=(state.grab??0)*k
    // The landing solver rolls the original sock against the mat.
    // Preserve its exact contact patch even as the heel rises.
    const planted=!!state.planted
    if(planted===wasPlanted&&(planted||k===previous&&lastSqueeze===close))return
    wasPlanted=planted
    previous=k;lastSqueeze=close
    if(planted)xyz.set(loaded)
    else if(job){
      job.data[2]=k;job.data[3]=close
      job.run()
    }
    else for(let i=0;i<xyz.length;i++)xyz[i]=flat[i]+(extended[i]-flat[i])*k
    if(close&&(!job||planted))for(let i=0;i<p.count;i++){
      xyz[i*3]-=cosine*close*rise[i]
      xyz[i*3+1]-=sine*close*rise[i]
      xyz[i*3+2]+=close*squeeze[i]
    }
    p.needsUpdate=true
    // The cast uses this hidden sock only to place the visible foot.
    if(state.contactOnly)return
    refreshNormals(g)
    const n=g.attributes.normal
    for(let i=0;i<p.count;i+=stride){
      const j=i+stride-1
      const x=n.getX(i)+n.getX(j),y=n.getY(i)+n.getY(j),z=n.getZ(i)+n.getZ(j)
      const inv=1/(Math.sqrt(x*x+y*y+z*z)||1)
      n.setXYZ(i,x*inv,y*inv,z*inv)
      n.setXYZ(j,x*inv,y*inv,z*inv)
    }
    refreshBounds(g)
  }
}

function pointCount(uv){
  let count=0
  for(let i=0;i<uv.count;i++)if(uv.getX(i)===0)count++
  return count
}
