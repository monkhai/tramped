import * as T from 'three'

const {sin,cos,PI}=Math
const {smoothstep:s,lerp}=T.MathUtils
const turn=2*PI

// Camera-space fibre highlights are shared by WebGL and Metal.
export const hairFinish=`
  float u=strands.x,v=strands.y;
  float lane=u+.004*sin(23.*u+5.*v)+.0018*sin(43.*u-10.*v);
  float span=fwidth(lane);
  float fibre=.67*sin(51.*lane+sin(113.*lane))*(1.-smoothstep(.028,.071,span))
    +.85*sin(116.*lane+1.3*sin(v*8.))*(1.-smoothstep(.009,.032,span))
    +.73*cos(268.*lane)*(1.-smoothstep(.004,.013,span))
    +.75*sin(503.*lane-5.*v)*(1.-smoothstep(.002,.007,span));
  vec3 lightDir=normalize(vec3(-.44,.69,.68));
  vec3 strand=dFdx(vViewPosition)*dFdy(u)-dFdy(vViewPosition)*dFdx(u);
  float along=dot(lightDir,strand)*inversesqrt(max(1.e-19,dot(strand,strand)));
  float glow=pow(max(0.,dot(normal,lightDir)),3.5)*exp(-12.*along*along);
  float hair=step(0.,v);
  float tip=smoothstep(.2,.84,v);
  float grain=clamp(1.+.237*fibre+1.56*detail,.41,1.8);
  outgoingLight*=mix(1.,(.65+.236*tip)*grain,hair);
  outgoingLight+=vec3(1.,.83,.61)*glow*hair*(.13+.07*tip)*grain;
`

// Fractional ring of the fitted head. The line dips behind each ear,
// then turns back up at the temples and rounds the forehead.
export function sweptHairline(a){
  const f=cos(a)
  return .373+.277*s(f,-.85,-.09)-.035*s(f,-.05,.25)+.117*s(f,.164,.95)
    +.004*sin(a*5)+.003*sin(a*13)+.0023*sin(a*37)
}

// All sections share a single mesh attached to the neck. UVs run from
// the roots to the tie and spiral around the compact bun above it.
export function competitionBun(head){
  const xyz=[],rgb=[],uv=[],indices=[]
  const hairTone=new T.Color(0x916443),ribbon=new T.Color(0xcdd5e7)
  const p=new T.Vector3(),n=new T.Vector3(),q=new T.Vector3()
  function grid(cols,rows,sample){
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
      const k=xyz.length/3
      sample(turn*j/cols,i/rows)
      xyz.push(p.x,p.y,p.z)
      if(i&&j)indices.push(k-cols-2,k-1,k-cols-1,k-cols-1,k-1,k)
    }
  }
  function strand(phase,t,light,color=hairTone){
    rgb.push(color.r*light,color.g*light,color.b*light)
    uv.push(phase,t)
  }

  // Interpolate on the actual head rather than a second, approximate
  // ellipsoid. Great-circle arcs in the ring chart sweep up to the tie.
  const {position,normal}=head.attributes
  const around=96,last=position.count/around-1
  function sample(attr,r,a,out){
    const j=(a/turn+1)*around%around,x=Math.floor(j),y=Math.min(last-1,Math.floor(r))
    const l=y*around+x,h=y*around+(x+1)%around
    for(let k=0;k<3;k++){
      const value=i=>attr.array[3*i+k]
      out.setComponent(k,lerp(lerp(value(l),value(h),j-x),
        lerp(value(l+around),value(h+around),j-x),r-y))
    }
  }
  const pole=new T.Vector3(-sin(.668),cos(.668),0)
  function crown(a,t,extra=0,shine=1){
    const arc=(1-sweptHairline(a))*3.47
    q.set(cos(a)*sin(arc),cos(arc),sin(a)*sin(arc))
    const sweep=q.angleTo(pole)
    q.multiplyScalar(sin((1-t)*sweep)).addScaledVector(pole,sin(t*sweep)).normalize()
    const r=(1-Math.acos(T.MathUtils.clamp(q.y,-1,1))/3.47)*last
    const u=Math.atan2(q.z,q.x)
    sample(position,r,u,p)
    sample(normal,r,u,n)
    const phase=a+.049*sin(3*a+t*3)+.024*sin(7*a-5*t)+.105*t
    const wave=.68*cos(17*phase)+.52*sin(35*phase)+.36*cos(59*phase)
    const edge=s(t,-.018,.062),gather=s(t,.67,.98)
    const lift=-.0009+edge*(.0045+.0032*sin(PI*t)+.00072*wave+.005*gather)
    p.addScaledVector(n.normalize(),lift+extra)
    strand(phase,Math.max(.001,t),(.39+.48*edge+.195*wave)*(1-.51*gather)*shine)
  }
  grid(208,45,crown)
  // Tapered ribbons lift clear of the scalp, sweep back in small
  // clusters and disappear under the tie. Vary both ends so the roots
  // and silhouette stay soft without alpha-tested hair cards.
  for(let i=0;i<83;i++){
    const start=turn*i/83+.026*sin(i*3.71)
    const lift=.0011+.0019*(.5+.5*sin(i*5.46))
    const gloss=.95+.45*sin(i*4.12)
    grid(2,18,(j,t)=>{
      const side=j/PI-1
      const offset=.038*sin(8*t+i)*sin(PI*t)
      const spread=.007*(.36+.64*sin(PI*t))*side
      const root=-.019+.019*cos(i*2.61)
      const extra=lift*sin(PI*t)+.00052*(1-side*side)
      crown(start+offset+spread,lerp(root,.91,t),extra,gloss)
    })
  }

  const root=new T.Vector3(-.053,.243,0)
  const axis=new T.Vector3(-.63,.777,0).normalize()
  const across=new T.Vector3(axis.y,-axis.x,0)
  function coil(a,r,h){
    p.copy(root).addScaledVector(axis,h).addScaledVector(across,r*cos(a))
    p.z+=r*sin(a)
  }
  // A wrapped knot with overlapping ridges. Shade the channels between
  // locks in vertex colour as well so they survive at gameplay scale.
  function knot(a,t,rise=0,gloss=1){
    const v=(t-.5)*PI,phase=a+2.18*t+.112*sin(3*a+v*3)+.062*sin(5*a-v)
    const ridges=.74*cos(7*phase)-.23*cos(14*phase+.5)+.35*sin(23*phase)
    const radius=.0515+.0019*ridges+.0016*sin(a*3+2*v)+rise
    const crown=.056+.043*sin(v)-.009*s(t,.83,1)
    coil(a,radius*cos(v),crown+(.0029*cos(phase*5)+rise)*cos(v))
    strand(phase,1.01+t,gloss*(1.06+.203*ridges+.14*sin(34*phase))*(.46+.65*s(t,.18,.65)))
  }
  grid(144,40,knot)
  for(let i=0;i<27;i++){
    grid(2,15,(j,t)=>{
      const arc=turn*i/27+.081*sin(i*2.914)+.017*(j/PI-1)
      const rise=.0017+.0016*sin(i*5.62)+.00062*sin(j*.5)
      knot(arc-1.67*t,.18+.789*t,rise*sin(PI*t),.95+.42*sin(i*7.06))
    })
  }
  // A low-profile silver elastic gathers the wrapped knot.
  grid(128,14,(a,t)=>{
    const fold=sin(23*a+.45*sin(3*a))+.38*cos(41*a)
    const v=turn*t
    coil(a,.038+.0062*cos(v)+.00083*fold,.026+.007*sin(v)+.001*sin(a*5))
    strand(a,-1-t,.78+.21*cos(v)+.163*fold,ribbon)
  })

  const g=new T.BufferGeometry()
  g.setIndex(indices)
  for(const [key,data,size] of [['position',xyz,3],['color',rgb,3],['uv',uv,2]])
    g.setAttribute(key,new T.Float32BufferAttribute(data,size))
  g.computeVertexNormals()
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.57})
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 strands;varying vec3 hairPoint,hairNormal;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nstrands=uv;hairPoint=position;hairNormal=normal;')
    shader.fragmentShader='varying vec2 strands;varying vec3 hairPoint,hairNormal;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      // Register the smaller coil to the knot in the painted study. Use
      // its local highlights only, so the moving light still follows the
      // strand direction rather than the camera used for the study.
      vec3 lockPoint=hairPoint;
      if(strands.y>1.)lockPoint=(lockPoint-vec3(-.088,.286,0.))*1.19+vec3(-.086,.305,0.);
      float detail=skinSample(lockPoint+vec3(0.,.59,0.),normalize(hairNormal),1.);
      ${hairFinish}
      #include <opaque_fragment>
    `)
  }
  const hair=new T.Mesh(g,material)
  hair.name='Competition bun'
  hair.castShadow=hair.receiveShadow=true
  return hair
}
