import {MathUtils,Color} from 'three'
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
  [ 85, 88,-22, 48,38,  3],[111,115,-14, 44,41, 4],
  [128,132,-13, 42,44,  5],[147,151,-13, 38,46, 6],
  [166,169,-11, 33,45,  5],[178,180, -9, 30,42, 2],
  [190,193, -7, 26,36, -5],[198,202, -5, 22,28,-12],
  [204,210, -2, 18,20,-18],[208,215,  2, 13,11,-21],
  [209,217.046,7,7.3,.1,-21]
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
export function fitSock(mesh,ankle,side){
  const {geometry:g,material}=mesh
  const {position:p,uv,color}=g.attributes
  const xyz=p.array,flat=xyz.slice(),extended=xyz.slice()
  const knit=new Color(0xe5e2ef)
  let t0,profile
  for(let i=0;i<p.count;i++){
    const t=uv.getY(i),phi=turn*uv.getX(i),u=Math.sin(phi)*side,f=Math.cos(phi)
    if(t!==t0){t0=t;profile=section(t*1000)}
    const [d,rear,front,width,offset]=profile
    const sole=Math.max(f,0),top=Math.max(-f,0)
    const z=offset+u*width
    const arch=.007*bell(d-.086,.041)*s(-u,-.2,.79)*sole
    const tendon=.0019*bell(d-.054,.061)*bell(u+.15,.29)*top
    const hollow=.0023*bell(d-.064,.027)*bell(u-.52,.36)*top
    const gathered=bell(d-.001,.024)
    const crease=.58*Math.sin(d*374+u*3.1)+.42*Math.cos(d*576-u*2.4)
    const nail=bell(d-.191,.02)
    const toes=.00067*nail*Math.cos((z+.020)*304)*top
    const x=lerp(front,rear,.5+.5*f)+arch+tendon-hollow+toes-.0009*gathered*crease*f
    const depth=d-.00135*nail*(1-Math.cos((z+.020)*304))*s(d,.18,.201)*(1-s(d,.2,.213))
    // Return the profile to the sock's bind axes, preserving all of the
    // rig's mirror, ankle roll and leg rotation when the parent moves.
    extended[i*3]=-sine*x+cosine*depth
    extended[i*3+1]=cosine*x+sine*depth
    extended[i*3+2]=side*(inner(.041+z+.0006*u*gathered*crease)-.041)
    flat[i*3+2]=side*(inner(.041+side*flat[i*3+2])-.041)
    const contact=1-s(.041+z,0,.015)
    const shade=1-.26*contact-.2*bell(d+.019,.026)-.048*sole+
      .032*gathered*crease+.029*nail*Math.cos((z+.020)*304)*top
    color.setXYZ(i,knit.r*shade,knit.g*shade,knit.b*shade)
  }
  material.roughness=.76
  // A curved toe seam, heel cup, and alternating ribs of the elastic.
  material.userData.threads=`
    float phi=clothUV.x*6.2831853, x=clothUV.y;
    float course=92.*phi+1.35*sin(18.*x+2.*sin(phi));
    float toe=x-.171+.009*sin(phi)*legSign;
    float knit=.066*rib(course)+.036*rib(2070.*x)*rib(course+.8);
    float sole=smoothstep(.03,.82,cos(phi));
    diffuseColor.rgb*=1. + knit*(1.-.66*smoothstep(-.004,.005,toe))
      -.15*seam(toe,.0009)-.10*sole+.072*seam(toe+.002,.001)
      +(.033*rib(42.*phi+.7*sin(22.*x))+.017*rib(x*411.+sin(phi)*4.))*(1.-smoothstep(.066,.154,x))
      -.075*seam(x-.025-.023*cos(phi),.0014)*sole;
  `
  const stride=p.count/pointCount(uv)
  let previous=-1
  return ()=>{
    const k=s(-ankle.rotation.z,9*radians,73*radians)
    if(k===previous)return
    previous=k
    for(let i=0;i<xyz.length;i++)xyz[i]=flat[i]+(extended[i]-flat[i])*k
    p.needsUpdate=true
    g.computeVertexNormals()
    const n=g.attributes.normal
    for(let i=0;i<p.count;i+=stride){
      const j=i+stride-1
      const x=n.getX(i)+n.getX(j),y=n.getY(i)+n.getY(j),z=n.getZ(i)+n.getZ(j)
      const inv=1/(Math.sqrt(x*x+y*y+z*z)||1)
      n.setXYZ(i,x*inv,y*inv,z*inv)
      n.setXYZ(j,x*inv,y*inv,z*inv)
    }
    g.computeBoundingSphere()
  }
}

function pointCount(uv){
  let count=0
  for(let i=0;i<uv.count;i++)if(uv.getX(i)===0)count++
  return count
}
