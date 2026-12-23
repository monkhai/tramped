import * as T from 'three'

const {sin,cos,PI}=Math
const {smoothstep:s,lerp}=T.MathUtils
const turn=2*PI

// Fractional ring of the fitted head. The line dips behind each ear,
// then turns back up at the temples and rounds the forehead.
export function sweptHairline(a){
  const f=cos(a)
  return .345+.299*s(f,-.91,-.045)-.026*s(f,-.12,.27)+.119*s(f,.15,.86)
    +.006*sin(a*5)+.002*sin(a*17)
}

// All sections share a single mesh attached to the neck. UVs run from
// the roots to the tie and spiral around the compact bun above it.
export function competitionBun(head){
  const xyz=[],rgb=[],uv=[],indices=[]
  const brunette=new T.Color(0x432921),ribbon=new T.Color(0x5895d9)
  const p=new T.Vector3(),n=new T.Vector3(),q=new T.Vector3()
  function grid(cols,rows,sample){
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
      const k=xyz.length/3
      sample(turn*j/cols,i/rows)
      xyz.push(p.x,p.y,p.z)
      if(i&&j)indices.push(k-cols-2,k-1,k-cols-1,k-cols-1,k-1,k)
    }
  }
  function strand(phase,t,light,color=brunette){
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
  const pole=new T.Vector3(-sin(.6),cos(.6),0)
  grid(192,60,(a,t)=>{
    const arc=(1-sweptHairline(a))*3.47
    q.set(cos(a)*sin(arc),cos(arc),sin(a)*sin(arc))
    const sweep=q.angleTo(pole)
    q.multiplyScalar(sin((1-t)*sweep)).addScaledVector(pole,sin(t*sweep)).normalize()
    const r=(1-Math.acos(T.MathUtils.clamp(q.y,-1,1))/3.47)*last
    const u=Math.atan2(q.z,q.x)
    sample(position,r,u,p)
    sample(normal,r,u,n)
    const phase=a+.08*sin(3*a+t*4)+.03*sin(7*a-5*t)+.19*t
    const wave=cos(19*phase)+.41*sin(39*phase)+.21*cos(63*phase)
    const edge=s(t,0,.081),gather=s(t,.64,.98)
    const lift=-.0008+edge*(.0058+.005*sin(PI*t)+.0012*wave+.005*gather)
    p.addScaledVector(n.normalize(),lift)
    strand(phase,t,(.64+.32*edge+.163*wave)*(1-.49*gather))
  })

  const root=new T.Vector3(-.049,.254,0)
  const axis=new T.Vector3(-.585,.811,0).normalize()
  const across=new T.Vector3(axis.y,-axis.x,0)
  function coil(a,r,h){
    p.copy(root).addScaledVector(axis,h).addScaledVector(across,r*cos(a))
    p.z+=r*sin(a)
  }
  // A wrapped knot with overlapping ridges. Shade the channels between
  // locks in vertex colour as well so they survive at gameplay scale.
  grid(160,56,(a,t)=>{
    const v=(t-.5)*PI,phase=a+2.53*t+.13*sin(3*a+v*3)+.07*sin(5*a-v)
    const ridges=cos(8*phase)-.38*cos(16*phase+.5)+.31*sin(27*phase)
    const radius=.062+.0038*ridges+.0026*sin(a*3+2*v)
    coil(a,radius*cos(v),.063+.053*sin(v)+.003*cos(phase*6)*cos(v))
    strand(phase,t,(.84+.18*ridges+.14*sin(38*phase))*(.52+.56*s(t,.17,.64)))
  })
  // Gathered elastic around the base, with a rolled top edge.
  grid(144,22,(a,t)=>{
    const fold=sin(17*a+.45*sin(3*a))+.43*cos(31*a)
    const v=turn*t
    coil(a,.043+.008*cos(v)+.0015*fold,.026+.010*sin(v)+.002*sin(a*5))
    strand(a,-1-t,.78+.21*cos(v)+.126*fold,ribbon)
  })

  const g=new T.BufferGeometry()
  g.setIndex(indices)
  for(const [key,data,size] of [['position',xyz,3],['color',rgb,3],['uv',uv,2]])
    g.setAttribute(key,new T.Float32BufferAttribute(data,size))
  g.computeVertexNormals()
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.57})
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 strands;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nstrands=uv;')
    shader.fragmentShader='varying vec2 strands;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float u=strands.x,v=strands.y;
      float lane=u+.003*sin(23.*u+5.*v)+.0018*sin(43.*u-10.*v);
      float span=fwidth(lane);
      float fibre=sin(94.*lane)*(1.-smoothstep(.009,.033,span))
        +.73*sin(288.*lane+2.*sin(v*8.))*(1.-smoothstep(.004,.011,span))
        +.56*cos(523.*lane)*(1.-smoothstep(.001,.006,span));
      vec3 lightDir=normalize(vec3(-.44,.69,.68));
      vec3 strand=dFdx(vViewPosition)*dFdy(u)-dFdy(vViewPosition)*dFdx(u);
      float along=dot(lightDir,strand)*inversesqrt(max(1.e-19,dot(strand,strand)));
      float glow=pow(max(0.,dot(normal,lightDir)),4.)*exp(-10.*along*along);
      float hair=step(0.,v);
      outgoingLight*=mix(1.,.73+.135*fibre,hair);
      outgoingLight+=vec3(1.,.79,.61)*glow*hair*(.092+.031*fibre);
      #include <opaque_fragment>
    `)
  }
  const hair=new T.Mesh(g,material)
  hair.name='Competition bun'
  hair.castShadow=hair.receiveShadow=true
  return hair
}
