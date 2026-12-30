import * as T from 'three'

const {sin,cos,PI}=Math
const {lerp,smoothstep:s}=T.MathUtils
const turn=2*PI
const bell=x=>Math.exp(-x*x)
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)

function sequence(seed){
  return ()=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/4294967296
  }
}

function volume(seed){
  const random=sequence(seed)
  const field=Float32Array.from({length:4096},()=>2*random()-1)
  return (x,y,z)=>{
    const a=Math.floor(x),b=Math.floor(y),c=Math.floor(z)
    const u=s(x-a,0,1),v=s(y-b,0,1),w=s(z-c,0,1)
    const i=a+b*41+c*257
    const row=k=>lerp(field[k&4095],field[(k+1)&4095],u)
    return lerp(lerp(row(i),row(i+41),v),lerp(row(i+257),row(i+298),v),w)
  }
}

// The study head has 96 columns, with a shared seam. Our own patches
// duplicate that seam for UVs. Sample the triangles of either grid so
// roots sit on the head and fine strands sit on the finished locks.
const columns=96
function surfaceAt(cols,rows,point,stride=cols+1){
  return (u,v)=>{
    const x=(u*cols%cols+cols)%cols,y=T.MathUtils.clamp(v,0,1)*rows
    const i=Math.min(rows-1,Math.floor(y)),j=Math.floor(x)
    const k=i*stride+j,l=i*stride+(j+1)%stride
    const tx=x-j,ty=y-i,back=tx+ty>1
    const a=point(back?l+stride:k),b=point(l),c=point(k+stride)
    const blend=key=>a[key].clone().multiplyScalar(Math.abs(1-tx-ty))
      .addScaledVector(b[key],back?1-ty:tx).addScaledVector(c[key],back?1-tx:ty)
    return {p:blend('p'),n:blend('n').normalize(),tone:a.tone}
  }
}

// Ring fractions on the unmodified blank head. Round the temple down
// in front of the ear, exposing the helix on the way back to the nape.
function roots(a,female){
  const f=cos(a),side=sin(a)
  const back=lerp(female?34.7:36.2,60.3,s(f,-.8,-.05))
  const brow=female?9.15*s(f,.22,.96):11.3*s(f,.24,.84)
  const temple=(female?3.75:4.62)*bell((f-.224-.018*side)/.13)
  const dip=bell((side-.09)/.16)+.8*bell((side+.69)/.12)
  const front=s(f,.25,.73)*(.65*sin(8*a+.2)-1.26*dip)
  const nape=s(-f,.15,.93)*(.85*cos(8*a+.4)-.42*sin(13*a))
  const ripple=.32*sin(5*a+.57)+.27*sin(13*a-.2)+.14*cos(21*a)
  return (back+brow-temple+front+nape+ripple)/96
}

// A shallow, dark undercoat. The first row is below the skin, leaving
// room for the sparse root fibres to fade in over the blank forehead.
const burial=d=>2.49*(1-s(d,3.3,10))

function crown(female,head){
  const {position,normal}=head.attributes
  const tone=new T.Color(female?0x61402d:0x3b271e)
  const scalp=surfaceAt(columns,position.count/columns-1,i=>({
    p:V().fromBufferAttribute(position,i).multiplyScalar(1000),
    n:V().fromBufferAttribute(normal,i)
  }),columns)
  // Sweep along the study head's actual ring chart. At the temples
  // hair first pulls back past the ear, then rises to meet the tie.
  const tilt=female?.49:.24,pole=V(-sin(tilt),cos(tilt),0)
  const noise=volume(5119)
  return (a,t,edgeDistance)=>{
    const start=3.47*(1-roots(a,female)),c=cos(a),b=sin(a)
    const q=V(sin(start)*c,cos(start),sin(start)*b)
    const arc=q.angleTo(pole)
    if(edgeDistance!==undefined)t=edgeDistance/(96*arc)
    const d=t*96*arc
    const twist=female?.06*t+sin(PI*t)*(.032*sin(4*a+4*t)-.155*b*(1-t)**3*s(d,0,25)):.6*t*t
    q.multiplyScalar(sin((1-t)*arc)).addScaledVector(pole,sin(t*arc))
      .normalize().applyAxisAngle(pole,twist)
    const {x,y,z}=q
    const {p,n}=scalp(Math.atan2(z,x)/turn,1-Math.acos(T.MathUtils.clamp(y,-1,1))/3.47)
    let loft,light,gloss
    if(female){
      const gather=s(t,.69,.98)
      const fold=noise(7*c,7*b,d/52+.43)+.44*noise(14*c+8,14*b,d/33+6.5)
      const dye=noise(6*c,6*b+13,d/67+2.8)
      const pull=2.88*bell((t-.53)/.25)*(1-s(x,-.5,.36))
      loft=2.5+1.68*sin(PI*t)+pull+5.4*gather+1.35*fold*(1-gather)
      light=(.82+.18*fold+.17*dye)*(1-.63*gather)
      gloss=(.76+.21*dye+.12*fold)*(1-.74*gather)
    }else{
      const high=s(p.y,146,241)
      const front=bell((x-.73)/.36)*bell((y-.65)/.31)
      const relief=noise(5*x+2*z,5*y-1.6*x,5*z-2.4*x+.42)
      loft=4.5+7.4*high+4.2*z*z*s(p.y,169,224)+4.7*front+(2+2.7*high)*relief
      light=.65+.14*relief+.11*sin(7*x+6*y+7*z)
      gloss=.48+.19*relief
    }
    p.addScaledVector(n,loft*s(d,3.9,female?18:21)-burial(d))
    const root=s(d,2,16)
    // Between the lifted curls, let the shorter hairs change direction
    // across the whorl. Both coordinates stay periodic at the seam.
    const u=female?10*a/turn+.037*sin(8*a+5*t)+.024*sin(3*a-4*t):
      8*a/turn+.117*sin(18*t+4*a+1.02*sin(10*t-3*a))+.043*sin(25*t-6*a+.34)
    return {p,n,tone,light:light*(.85+.15*root),gloss:gloss*(.29+.71*root),u,v:d/86}
  }
}

// One opaque batch casts the silhouette. A second, depth-tested batch
// carries only fine tips and the transition from skin to dense roots.
function batch(fine){
  const xyz=[],normal=[],flow=[],uv=[],color=[],edge=[],index=[],locks=[]
  function patch(cols,rows,sample,{wrap=false,loop=false,start=false,end=false,hair=false}={}){
    // The photographic export lays fine strands on these same grids.
    if(hair)locks.push([xyz.length/3,cols,rows])
    const strip=cols+1,points=[]
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++)points.push(sample(j/cols,i/rows))
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
      const k=i*strip+j
      const {p,n,tone,light,u,v,gloss=1}=points[k]
      const next=i<rows?k+strip:loop?k-(rows-1)*strip:k
      const prev=i?k-strip:loop?k+(rows-1)*strip:k
      const along=V().subVectors(points[next].p,points[prev].p)
      const a=j?k-1:wrap?k+cols-1:k
      const b=j<cols?k+1:wrap?k-cols+1:k
      const across=V().subVectors(points[b].p,points[a].p)
      const surface=V().crossVectors(along,across)
      if(surface.lengthSq()<1e-10||surface.dot(n)<0)surface.copy(n)
      else surface.normalize().lerp(n,fine?.93:.31).normalize()
      // The shaft follows constant U. Remove lateral texture drift
      // from the geometric tangent, unwrapping the duplicated seam.
      let du=points[b].u-points[a].u
      if(wrap&&(!j||j===cols))du+=points[k-j+cols].u-points[k-j].u
      along.addScaledVector(across,(points[prev].u-points[next].u)/Math.max(.005,du)).normalize()
      const id=xyz.length/3
      xyz.push(p.x*.001,p.y*.001,p.z*.001)
      normal.push(surface.x,surface.y,surface.z)
      flow.push(along.x,along.y,along.z,gloss)
      uv.push(u,v)
      color.push(tone.r*light,tone.g*light,tone.b*light)
      if(fine){
        color.push(points[k].opacity)
        edge.push(points[k].lane,points[k].distance)
      }
      if(i&&j){
        if(!start||i!==1)index.push(id-strip-1,id-1,id-strip)
        if(!end||i!==rows)index.push(id-strip,id-1,id)
      }
    }
    if(wrap)return surfaceAt(cols,rows,k=>points[k])
  }
  function geometry(){
    const g=new T.BufferGeometry()
    g.setIndex(index)
    for(const [name,data,size] of [['position',xyz,3],['normal',normal,3],['uv',uv,2],
      ['color',color,fine?4:3],['lockDirection',flow,4],['lockEdge',edge,2]]){
      if(data.length)g.setAttribute(name,new T.Float32BufferAttribute(data,size))
    }
    if(locks.length)g.userData.locks=locks
    g.computeBoundingSphere()
    return g
  }
  return {patch,geometry}
}

// Loose, overlapping fibres. Each strip twists along its guide. Taper
// width as well as coverage so an exposed end never forms a squared bar.
function wisp(patch,random,steps,path,width,lift,root=false){
  const guides=Array.from({length:steps+1},(_,i)=>path(i/steps))
  const offset=random(),phase=turn*random()
  const tint=root?.64+.62*random():.83+1.21*random()
  const tilt=(root?.47:.91)*(random()<.5?-1:1)
  const strength=root?.58+.24*random():.48+.25*random()
  for(let i=0;i<=steps;i++){
    const t=i/steps,arc=sin(PI*t)
    const h=lift*arc*(1+.14*sin(phase+6*t))-.82*(1-arc)
    guides[i].p.addScaledVector(guides[i].n,h)
  }
  for(let i=0;i<=steps;i++){
    const cur=guides[i]
    const next=guides[Math.min(steps,i+1)].p,prev=guides[Math.max(0,i-1)].p
    // Bisect the turn on the scalp. Taking a difference of the outer
    // points can invert a narrow strip where one segment is much longer.
    const back=V().subVectors(cur.p,prev).projectOnPlane(cur.n)
    const ahead=V().subVectors(next,cur.p).projectOnPlane(cur.n)
    cur.width=Math.min(width,.36*Math.min(back.length(),ahead.length()))
    const tangent=back.normalize().add(ahead.normalize())
    const twist=tilt*(.74+.23*sin(phase+5*i/steps))*s(tangent.lengthSq(),0,2)
    tangent.normalize()
    cur.side=V().crossVectors(cur.n,tangent).normalize().applyAxisAngle(tangent,twist)
  }
  patch(1,steps,(u,t)=>{
    const {p,n,side,tone,width:span}=guides[Math.round(t*steps)]
    const x=2*u-1,arc=sin(PI*t)
    const w=Math.max(.045,span)*(.045+.955*arc)*(.92+.08*cos(phase+8*t))
    const pos=p.clone().addScaledVector(side,w*x)
    return {p:pos,n,tone,light:tint,gloss:root?.47:.89,opacity:strength,
      u:offset+(width*x+.47*sin(phase+6*t))/54,v:t*.78,lane:x,distance:t}
  })
}

// Short hairs start in scattered groups. Some turn and rejoin the
// roots, others flatten against the skin in front of the ear or nape.
function edgeWisps(edge,surface,patch,female,random){
  const zones=[[0,45,female?8:5],[45,72,8],[72,94,6],[94,126,7],[126,180,9]]
  for(const sign of [-1,1])for(const [lo,hi,count] of zones){
    for(let i=0;i<count;i++){
      const angle=lerp(lo,hi,(i+random())/count)
      const a=sign*angle/360,short=angle>75&&angle<107
      const turnBack=random()<(female?.48:.72)
      const span=(short?.011:.022)*(1+random())*sign*(random()<.26?-1:1)
      const bend=(random()-.5)*(female?.66:1.18)
      const low=-(2.5+(short?3.3:7.5)*random())
      const from=8.3+5.4*random(),to=turnBack?7.2+7*random():low
      const dip=turnBack?.5*(from+to)-low:2.7+3.7*random()
      const lift=(short?.65:1.28)+(angle>108?3.37:1.25)*random()
      const group=i%3===0?2:1
      for(let j=0;j<group;j++){
        const offset=j*.0029*sign,delta=j*(random()*3.4-1.7)
        const path=t=>{
          const arc=sin(PI*t)
          const u=a+offset+span*(t-.48+bend*arc)
          return edge(u,lerp(from,to,t)-(dip+delta)*arc)
        }
        wisp(patch,random,8,path,.39+.51*random(),lift+.34*j,true)
      }
    }
  }
  // Longer sweeps sit just outside the shorter growth, most visible
  // against the light at the temples and behind the tied knot.
  for(const sign of [-1,1]){
    for(const angle of [11,35,54,66,79,92,112,136,153,169]){
      const a=sign*(angle+11*(random()-.5))/360
      const span=sign*(.016+.018*random()),bend=(random()-.5)*(female?.028:.055)
      const from=.062+.05*random(),length=.125+.16*random()
      const path=t=>surface(a+t*span+bend*sin(PI*t),from+length*t)
      wisp(patch,random,10,path,.43+.34*random(),2.83+4.58*random())
    }
    if(!female)continue
    // Fine paired arcs fan back from the temples. A few escape at the
    // nape in the opposite direction and disappear into the hair again.
    for(const angle of [43,56,63,69,112,131,148,161,171]){
      const rear=angle>90,span=rear?12+14*random():9+8*random()
      for(let j=0;j<2;j++){
        const lift=rear?3.4+4.7*random():1.08+1.68*random()
        const dip=rear?17+5*random():12+6*random()
        const guide=t=>{
          const theta=angle+span*(t-.38)+3.9*sin(PI*t)+j*1.04
          return edge(sign*theta/360,11-dip*sin(PI*t))
        }
        wisp(patch,random,11,guide,j?.49:.87,lift,true)
      }
    }
  }
}

// A curl is a shallow, closed lock. The centre follows a swept arc
// over a local tangent plane, with the two ends tucked into the layer
// below. Vary the width, lean and height independently along the arc.
function curls(sample,surface,body,fine,random){
  const tone=new T.Color(0x41291d),threads=sequence(56823)
  function lock(center,radius,lean,fringe){
    const {p,n}=center
    const up=V(-.23,1,.07).projectOnPlane(n).normalize().applyAxisAngle(n,lean)
    const across=V().crossVectors(n,up)
    const span=(random()<.5?-1:1)*(fringe?3.55+1.45*random():2.6+2.27*random())
    const width=radius*(.33+.19*random()),depth=width*(.35+.21*random())
    const lift=fringe?6.6+3.7*random():.86+3.42*random()
    const phase=turn*random(),offset=random(),slant=.35*(random()-.5)
    const dye=.64+.67*random(),steps=fringe?12:8
    const tuck=fringe?6:6+13*s(p.x,38,76)
    const arc=body(fringe?6:4,steps,(u,t)=>{
      const w=sin(PI*t),theta=span*(t-.5)+slant
      const r=radius*(1.1-.23*t+.068*cos(4*t+phase))
      // A lock lying on the head compresses across its lay. Stagger the
      // elliptical axes so a line of curls cannot read as repeated rings.
      const flat=fringe?1:.67+.33*offset
      const x=r*sin(theta),y=-r*cos(theta)
      const spread=Math.pow(w,.59)*(.9+.1*sin(phase+9*t))
      const a=turn*(u-.5),lateral=sin(a),out=cos(a)
      const side=up.clone().multiplyScalar(cos(theta)).addScaledVector(across,-sin(theta))
        .multiplyScalar(-Math.sign(span))
      const rise=lift-(lift+tuck)*(1-w)**2.35-.005*r*r+.92*w*sin(phase+6*t)
      const pos=p.clone().addScaledVector(across,x).addScaledVector(up,y)
        .addScaledVector(side,width*spread*lateral).addScaledVector(n,rise+depth*spread*out)
      if(!fringe){
        pos.addScaledVector(up,(flat-1)*(y+width*spread*lateral*up.dot(side)))
        pos.addScaledVector(n,-.25*(rise+depth*spread*out))
      }
      const normal=n.clone().multiplyScalar(fringe?out:out/.75).addScaledVector(side,.6*lateral)
      normal.addScaledVector(up,(1/flat-1)*normal.dot(up)).normalize()
      const light=dye*(.49+.51*w)*(.81+.22*out+.09*sin(phase+8*t+3*a))
      return {p:pos,n:normal,tone,light,gloss:(fringe?.93:.66)*light,
        u:offset+(4.6*width*u+.51*sin(phase+4*t))/54,v:t*radius*Math.abs(span)/86}
    },{wrap:true,start:true,end:true,hair:true})
    // Split a few locks on the back into overlapping, thinner fibres
    // with different departure angles. Keep the roots inside the mass.
    if(!fringe&&p.x<31&&p.y>127){
      const lane=threads()<.5?.372:.638
      const path=t=>arc(lane+.034*sin(phase+6*t),.08+.84*t)
      wisp(fine,threads,8,path,.65+.54*threads(),2.1+3.6*threads())
    }
    // Offset the loose outer fibres from the same guide, so their
    // attachments stay inside the lock even on an overhanging curl.
    const count=fringe?3:random()<.29?2:1
    for(let i=0;i<count;i++){
      const lane=.39+.22*random(),bend=.035+.065*random()
      const path=t=>arc(lane+bend*sin(phase+5*t+i),.052+.896*t)
      const height=i?2.4+5.9*random():.6+1.73*random()
      wisp(fine,random,steps,path,i?.41+.32*random():.93+.51*random(),height)
    }
  }
  // Stagger the whorls and vary their lay around the head. Keep the
  // hair at the nape and just above the ears shorter than the crest.
  for(const [level,count] of [[.145,23],[.294,22],[.445,18],[.59,15],[.735,11],[.86,7],[.95,3]]){
    const origin=random()
    for(let i=0;i<count;i++){
      const u=(origin+i+.5*random())/count,v=level+.103*(random()-.5)
      const center=surface(u,v)
      const length=s(center.p.y,122,238)
      const lean=1.16*sin(turn*u+.72)+2.4*v+2.19*(random()-.5)
      lock(center,7.9+2.86*length+5.8*random(),lean,false)
    }
  }
  // The forelocks reverse at different heights and cross in pairs.
  for(const [degrees,distance,r,lean] of [[-56,5,9,.59],[-42,9,12,-.22],
    [-29,3.2,10,.36],[-16,9,13,.51],[-7,5,10,-.63],[8,2.8,13,-.19],
    [22,8.6,12,.61],[36,5,11,-.57],[49,8,12,.44],[58,4,8,-.12]]){
    lock(sample(turn*degrees/360,0,distance),r,lean,true)
  }
}

// A pulled section has a shallow convex cross section. Sample both
// margins on the actual layer below and sink them into it. Only the
// overlapping crest and its split fibres can show at a grazing angle.
function sweep(surface,body,fine,random,bun=false){
  const count=bun?14:41,tone=new T.Color(bun?0x805134:0x795037)
  for(let i=0;i<count;i++){
    const u=(i+.72*random())/count,a=turn*u
    const side=sin(a)*s(cos(a),-.6,.52)
    const from=bun?.17+.14*random():.068+.19*random()**2
    const to=bun?.80+.13*random():.66+.277*random()
    const span=(bun?.68:.71)*(.55+.61*random())/count
    const lift=bun?2.2+2.8*random():1.35+1.91*random()
    const bend=bun?.061*(random()-.5):.034*side+.023*(random()-.5)
    const offset=bun?-.16+.2*random():.047*(random()-.5)
    const seed=random(),phase=seed*turn,dye=.64+.79*random()
    const path=t=>u+offset*t+sin(PI*t)*(bend+.008*sin(phase+4.7*t))
    const height=t=>lift*sin(t*PI)*(.97+.19*sin(phase+5*t))
    body(3,bun?12:14,(x,t)=>{
      const lane=x*2-1
      const width=span*(.26+.74*sin(t*PI))*(1+.18*sin(phase+6*t))
      const {p,n}=surface(path(t)+lane*width,lerp(from,to,t))
      const h=height(t)*(1-lane*lane)*(1+.51*lane*sin(phase+3*t))
      p.addScaledVector(n,h-.43-.6*lane*lane)
      const light=dye*(.56+.52*sin(t*PI))*(1-.35*lane*lane+.11*lane)
      return {p,n,tone,light,gloss:.66+.24*cos(phase+4*t),
        u:seed+(bun?.48:.28)*x+.024*sin(phase+6*t),v:(bun?1.2:1.77)*t}
    },{hair:true})
    const split=1+(i%3!==1)
    for(let j=0;j<split;j++){
      const lean=(random()-.5)*1.12
      const guide=t=>{
        const u=path(t)+span*(lean+.33*sin(phase+6*t+j))
        const point=surface(u,lerp(from,to,t))
        point.p.addScaledVector(point.n,.74*height(t))
        return point
      }
      wisp(fine,random,12,guide,j?.48+.46*random():1.24+random(),
        j?1.55+4.65*random():.53+random())
    }
  }
}

function knot(anchor,body,fine,random){
  const {p:root,tone}=anchor
  const axis=anchor.n.clone().applyAxisAngle(V(0,0,1),.12)
  const across=V(axis.y,-axis.x,0).normalize(),side=V().crossVectors(across,axis)
  const radial=a=>across.clone().multiplyScalar(cos(a)).addScaledVector(side,sin(a))
  // Tuck the end of the coil under the first turn, leaving one side
  // fuller. The tied base, crown and dimple have different centres.
  const surface=body(52,17,(u,t)=>{
    const a=turn*u,w=sin(PI*t)
    const theta=a+2.12*t+.15*sin(3*a+3*t)+.09*sin(a-.4*t)
    const ray=radial(theta)
    const lap=bell(sin(a+.74*t+.23)/.31)
    const bulk=cos(2*theta+.82-1.85*t)
    const fold=.79*cos(3*theta+1.27)+.47*sin(5*a+2*t)+.33*cos(9*a-1.84*t)
    const r=(38.9+6.3*sin(theta)**2+4.13*bulk+1.9*fold-4.2*lap)*w
    const h=-11+34.7*(1-cos(PI*t))-11.3*s(t,.78,1)+w*(3.92*bulk+2.06*fold-3.08*lap)
    const dx=-6.4*t*t+2.59*w*sin(2.7*t),dz=-5.2*s(t,.27,.76)
    const p=root.clone().addScaledVector(axis,h).addScaledVector(ray,r)
      .addScaledVector(across,dx).addScaledVector(side,dz)
    const n=ray.multiplyScalar(w).addScaledVector(axis,-cos(PI*t)).normalize()
    const light=(.38+.83*s(t,.22,.54))*(1-.53*s(t,.83,1))*(1-.44*lap)
    return {p,n,tone,light:light*(1+.24*fold),gloss:.82*light,
      u:5*u+.024*sin(4*a+3*t),v:2*t}
  },{wrap:true,start:true,end:true})
  sweep(surface,body,fine,random,true)
  for(let i=0;i<22;i++){
    const a=(i+random())/22,offset=.26*(random()-.48)
    const from=.27+.25*random(),to=.72+.14*random()
    const guide=t=>surface(a+offset*t+.027*sin(4*t+a*9),lerp(from,to,t))
    wisp(fine,random,11,guide,.36+.42*random(),3.75+8.6*random())
  }
  // A gathered navy elastic, folded unevenly around the base.
  const band=new T.Color(0x233b89)
  body(52,9,(u,t)=>{
    const a=turn*u,v=turn*t
    const crease=.69*cos(9*a+1.7*sin(3*a+v))+.42*sin(17*a+1.3*sin(v-3*a))
    const r=35.7+6.32*cos(v)+1.98*crease+1.46*sin(4*a)
    const h=3.7+8.6*sin(v)+3.11*sin(2*a-.35)+1.42*cos(5*a)+.95*crease
    const ray=radial(a)
    const p=root.clone().addScaledVector(ray,r).addScaledVector(axis,h)
    const n=ray.multiplyScalar(cos(v)).addScaledVector(axis,sin(v))
    return {p,n,tone:band,light:.81+.14*cos(v)+.19*crease,
      gloss:0,u:4*u,v:.6*t}
  },{wrap:true,loop:true})
}

function hairstyle(head,female){
  const body=batch(false),fine=batch(true),random=sequence(female?39513:4129)
  const sample=crown(female,head)
  const rows=female?20:18
  const surface=body.patch(columns,rows,(u,t)=>sample(turn*u,t*(.56+.44*t)),{wrap:true,end:true})
  // Reserve lanes 2..3 for the root transition. Individual fibres
  // use lanes -1..1 for signed distance across their width.
  const edge=fine.patch(columns,7,(u,t)=>{
    const d=28*t-12
    const row=sample(turn*u,0,d)
    row.p.addScaledVector(row.n,.79+burial(d)-.57*s(d,9,16))
    return {...row,lane:2+u,distance:d,opacity:1}
  },{wrap:true})
  if(female){
    sweep(surface,body.patch,fine.patch,random)
    knot(sample(0,1),body.patch,fine.patch,random)
  }else curls(sample,surface,body.patch,fine.patch,random)
  edgeWisps((u,d)=>edge(u,(d+12)/28),surface,fine.patch,female,random)
  return [body.geometry(),fine.geometry()]
}

// Integrate coverage before filtering. Several follicles share a bend,
// but each shaft starts on a different patch of skin. The texture spans
// -12 to +20 mm with padding on the dense side. R is pigment, G is
// opacity, including a softly staggered backing under the solid hair.
function hairRoots(female){
  const random=sequence(female?10831:17747)
  const width=2048,height=96,step=32/height,groups=384
  const depth=new Float32Array(width*height),color=new Float32Array(width*height)
  const scatter=volume(1873)
  const fringe=a=>1-.72*s(Math.abs(cos(a)-.24),.05,.72)
  const contour=a=>1.43*sin(15*a+.43)+1.12*cos(27*a+.2)+.78*sin(53*a+1.57)
    +(1.82+1.77*fringe(a))*scatter(10*cos(a),10*sin(a),.35)
  for(let i=0;i<groups;i++){
    const u=(i+random())/groups,a=turn*u,soft=fringe(a)
    const first=contour(a)+(4.11+1.31*soft)*(random()-.5)-.72*soft
    const sweep=female?.42*sin(a)+.18*cos(4*a+.25)+.38*soft*scatter(8*cos(a),8*sin(a),6.7):.25*sin(3*a+.76)
    const slope=sweep+(female?.74+.41*soft:1.28)*(random()-.5)
    const bend=(female?2.38+1.81*soft:4.23)*(random()-.5)
    const count=4+Math.floor(8*random())
    for(let k=0;k<count;k++){
      const baby=random()<(female?.18:.13)+.15*soft
      const from=first+(4.5+1.46*soft)*(random()-.5)-(baby?4.7+1.86*soft:0)
      const start=width*u+5.4*(random()-.5)
      const lean=slope+.27*(random()-.5),curl=bend+.39*(random()-.5)
      const r=.98+.82*random(),tip=1.26+1.41*random()
      const amount=(.62+.61*random())*(baby?.51:1),tint=1.68*(random()-.44)
      for(let j=Math.max(0,Math.floor((from+12)/step));j<height;j++){
        const t=(j+.5)*step-12-from
        const x=start+3.7*(lean*t+curl*(1-cos(t*.33)))
        const weight=amount*s(t,0,tip)
        for(let n=Math.ceil(x-r);n<x+r;n++){
          const id=j*width+(n&(width-1))
          const alpha=weight*(1-s(Math.abs(n-x),0,r))
          depth[id]+=alpha
          color[id]+=tint*alpha
        }
      }
    }
  }
  const data=new Uint8ClampedArray(width*height*2)
  const edge=Float32Array.from({length:width},(_,i)=>contour(turn*(i+.5)/width))
  for(let j=0;j<height;j++){
    const d=(j+.5)*step-12,weight=1-s(d,1,6)
    for(let i=0;i<width;i++){
      const index=j*width+i,backing=s(d-edge[i]*weight,.79,6.35)
      data[2*index]=128+127*color[index]/Math.max(.35,depth[index])
      data[2*index+1]=backing===1?255:255*(1-(1-backing)*Math.exp(-depth[index]))
    }
  }
  return fibreMap(data,width,height,T.RGFormat)
}

// Two interleaved sets of shafts. Store polish, crosswise tilt,
// pigment and strand slope separately. All four filter down together
// so unresolved fibres become a broad reflection at gameplay scale.
function fibres(female){
  const random=sequence(female?8021:5717)
  const width=512,height=96
  const data=new Uint8ClampedArray(4*width*height)
  function lane(count){
    const values=Array.from({length:count},()=>2*random()-1)
    return x=>{
      const u=x*count/width,i=Math.floor(u)
      return lerp(values[i&(count-1)],values[(i+1)&(count-1)],u-i)
    }
  }
  const bundle=lane(16),polish=lane(32),grain=lane(64),ridge=lane(128)
  const shaft=lane(256),fine=lane(512)
  const drift=female?.82:1.21
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const a=turn*i/width,b=turn*j/height
    const p=2*a+b,q=3*a-2*b+.35,r=2*b-a+.6
    const x=i+drift*(8*sin(p)+4.6*cos(q)+.8*sin(12*a+3*b))
    const y=i+drift*(10*sin(r)+2.2*sin(5*a+b))
    const mix=.36+.31*sin(2*a+2*b+.52*cos(3*a-b))
    const strand=lerp(shaft(x),shaft(y+39),mix)
    const hair=lerp(fine(x),fine(y+17),mix)
    const group=lerp(grain(x),grain(y+79),mix)
    const k=4*(j*width+i)
    data[k]=128+58*polish(x)+47*ridge(y+13)+38*hair+28*group
    data[k+1]=128+58*grain(x-3)+67*ridge(y)+45*hair+28*strand
    data[k+2]=128+39*bundle(x)+58*group+67*strand+59*hair
    // Derivative of each bend with respect to longitudinal phase.
    const dx=8*cos(p)+9.2*sin(q)+2.4*cos(12*a+3*b)
    const dy=20*cos(r)+2.2*cos(5*a+b)
    data[k+3]=128-4.1*drift*lerp(dx,dy,mix)
  }
  return fibreMap(data,width,height,T.RGBAFormat,T.RepeatWrapping)
}

function fibreMap(data,width,height,format,wrapT=T.ClampToEdgeWrapping){
  const map=new T.DataTexture(new Uint8Array(data.buffer),width,height,format)
  map.wrapS=T.RepeatWrapping
  map.wrapT=wrapT
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.anisotropy=4
  map.needsUpdate=true
  return map
}

const varyings=`
  varying vec4 vLock;
  #ifdef GROOM_FINE
    varying vec2 vEdge;
  #endif
`

const pigment=`
  vec3 fibre;
  float lockDetail;
  vec3 strandAxis;
  float lockVisibility;
  #ifdef TRAMPED_HALL
    vec4 hairBanks;
  #endif
`

const strands=`
  vec4 combSample=2.*texture2D(map,vMapUv)-1.;
  fibre=combSample.rgb;
  float spacing=max(length(dFdx(vViewPosition)),length(dFdy(vViewPosition)));
  lockDetail=1.-smoothstep(.0011,.0075,spacing);
  #ifdef GROOM_FINE
    float span=max(.001,fwidth(vEdge.x));
    if(vEdge.x>1.5){
      float d=vEdge.y;
      vec2 trace=texture2D(alphaMap,vec2(vEdge.x-2.,(d+12.)/32.)).rg;
      float tint=2.*trace.x-1.;
      fibre=mix(vec3(tint,.67*tint,tint),fibre,smoothstep(3.,11.,d));
      diffuseColor.a*=trace.y*smoothstep(-12.,-9.,d)*(1.-smoothstep(8.5,15.7,d));
    }else{
      // Integrate the tapered cross-section over the pixel footprint.
      float left=smoothstep(-.76,.76,vEdge.x-.5*span);
      float right=smoothstep(-.76,.76,vEdge.x+.5*span);
      float vane=(right-left)/span;
      float coverage=clamp(.92+.44*fibre.x+.18*fibre.y,0.,1.);
      float tips=smoothstep(0.,.16,vEdge.y)*(1.-smoothstep(.78,1.,vEdge.y));
      diffuseColor.a*=coverage*vane*tips*(1.-smoothstep(2.5,6.5,span));
    }
  #endif
  float tuft=step(.01,vLock.w);
  float dye=clamp(1.+.91*fibre.z+.21*fibre.x,.34,2.06);
  vec3 colour=dye*vec3(1.+.057*fibre.z,1.,1.-.095*fibre.z);
  diffuseColor.rgb*=mix(vec3(1.+.12*fibre.z),colour,tuft);
  lockVisibility=vLock.w*clamp(.89+.52*fibre.x+.27*fibre.z,.19,1.68);
`

// Evaluate in the actual lock frame before the lighting boundary.
// Both the live cuticle reflection and the studio atlas use these
// same normals, strand axes and local gloss variations.
const comb=`
  #ifdef GROOM_FINE
    if(!gl_FrontFacing)normal=-normal;
  #endif
  vec3 transverse=cross(normal,vLock.xyz);
  transverse*=inversesqrt(max(dot(transverse,transverse),1.e-8));
  vec3 tangentLock=cross(transverse,normal);
  #ifdef GROOM_SWEPT
    float drift=.24*combSample.a;
    float tilt=.32*fibre.y+.079*fibre.z;
  #else
    float drift=.41*combSample.a;
    float tilt=.51*fibre.y+.16*fibre.z;
  #endif
  float grain=tuft*(.62+.38*lockDetail);
  normal=normalize(normal+grain*(transverse*tilt+tangentLock*.12*fibre.x));
  tangentLock+=transverse*drift;
  strandAxis=tangentLock-normal*dot(tangentLock,normal);
  strandAxis*=inversesqrt(max(dot(strandAxis,strandAxis),1.e-8));
  float coatRoughness=.94-.15*fibre.x-.06*vLock.w+.048*fibre.y;
  roughnessFactor=mix(roughnessFactor,clamp(coatRoughness,.68,1.),tuft);
`

// Reflection follows the half-angle perpendicular to a shaft. A second,
// broader lobe leaves the cuticle with a warmer tint. Admit transmitted
// light where the source is behind the edge. Three supplies its shadow.
const hairLight=`
  void lightLock(const in IncidentLight lamp,const in vec3 position,
      const in vec3 N,const in vec3 V,const in vec3 coat,
      const in PhysicalMaterial mat,inout ReflectedLight light){
    if(vLock.w<.01){
      RE_Direct_Physical(lamp,position,N,V,coat,mat,light);
      return;
    }
    vec3 L=lamp.direction,flux=lamp.color;
    #ifdef TRAMPED_HALL
      vec2 gain=dot(L,viewMatrix[2].xyz)>0.?hairBanks.xz:hairBanks.yw;
      vec3 up=viewMatrix[1].xyz;
      L=L*gain.x+up*((gain.y-gain.x)*dot(L,up));
      float power=max(.01,length(L));
      flux*=power;
      L/=power;
    #endif
    vec3 H=L+V;
    H*=inversesqrt(max(dot(H,H),.05));
    float across=sqrt(saturate(1.-pow2(dot(strandAxis,L))));
    float facing=saturate(dot(N,V));
    float wrap=saturate(.13+.87*dot(N,L));
    light.directDiffuse+=flux*wrap*(.65+.35*across)*BRDF_Lambert(mat.diffuseColor);
    float parallel=dot(strandAxis,H)+.16*fibre.y;
    float primary=exp(-mix(15.,52.,lockDetail)*pow2(parallel+.064));
    float secondary=exp(-mix(6.,18.,lockDetail)*pow2(parallel-.138));
    float fresnel=F_Schlick(.042,.34,saturate(dot(V,H)));
    float cone=(.11+.89*pow2(saturate(dot(N,H))))*(.11+.89*wrap);
    vec3 glint=.31*fresnel*primary*vec3(1.,.98,.95)+.0062*secondary*vec3(1.,.63,.36);
    float rim=pow2(1.-facing)*saturate(-dot(L,V))*(.15+.85*wrap);
    vec3 transmitted=.012*rim*vec3(1.,.56,.28);
    light.directSpecular+=flux*lockVisibility*(glint*cone*(.68+.32*lockDetail)+transmitted);
  }
  #undef RE_Direct
  #define RE_Direct lightLock
`

// Share the skin's local irradiance and directional light banks. The
// wide reflected field catches a window when the athlete turns.
const prepare=`
  #ifdef TRAMPED_HALL
    vec2 hairPlace=cameraPosition.xy-(vViewPosition*mat3(viewMatrix)).xy;
    vec3 hairRoom=roomBounce(inverseTransformDirection(normal,viewMatrix),hairPlace,hairBanks);
  #endif
  #include <lights_fragment_begin>
`
const bounced=`
  #include <lights_fragment_end>
  #ifdef TRAMPED_HALL
    reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,material.diffuseColor*hairRoom,.69);
    vec3 ray=reflect(-geometryViewDir,normal);
    vec3 field=hallLight(inverseTransformDirection(ray,viewMatrix),1.);
    float broad=1.-.79*pow2(dot(strandAxis,geometryViewDir));
    reflectedLight.indirectSpecular+=.0056*lockVisibility*broad*field;
  #endif
`

function material(map,female,alphaMap=null){
  const fine=!!alphaMap
  // Blend only the fine strands. Keep a solid backing for the roots.
  const mat=new T.MeshStandardMaterial({
    vertexColors:true,map,alphaMap,roughness:.8,shadowSide:T.DoubleSide,
    side:fine?T.DoubleSide:T.FrontSide,transparent:fine,depthWrite:!fine
  })
  if(fine)mat.forceSinglePass=true
  // The studio exporter clones MeshStandardMaterial, which discards
  // custom defines. Carry both modes in the source and program key.
  const mode=(fine?'#define GROOM_FINE\n':'')+(female?'#define GROOM_SWEPT\n':'')
  mat.customProgramCacheKey=()=>'groom-'+Number(female)+'-'+Number(fine)
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=mode+varyings+`
      attribute vec4 lockDirection;
      #ifdef GROOM_FINE
        attribute vec2 lockEdge;
      #endif
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vLock=vec4(normalize(normalMatrix*lockDirection.xyz),lockDirection.w);
      #ifdef GROOM_FINE
        vEdge=lockEdge;
      #endif
    `)
    // Read alphaMap inside strands with the signed root distance.
    // Three's default alpha pass would also mask the loose tips.
    shader.fragmentShader=mode+varyings+pigment+shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>','#include <lights_physical_pars_fragment>\n'+hairLight)
      .replace('#include <map_fragment>',strands)
      .replace('#include <alphamap_fragment>','')
      .replace('#include <normal_fragment_maps>',comb)
      .replace('#include <lights_fragment_begin>',prepare)
      .replace('#include <lights_fragment_end>',bounced)
  }
  return mat
}

// Install after shadeAthlete has bound the original geometry. Leave
// the blank head, ears and all baked attributes in the rig untouched.
export function dressHair(rig,scalp){
  const {neck}=rig.joints
  const existing=neck.getObjectByName('Film groom')
  if(existing)return existing
  const head=neck.getObjectByName('Featureless study head')
  const [base,fringe]=hairstyle(scalp??head.geometry,rig.female)
  const map=fibres(rig.female)
  const hair=new T.Mesh(base,material(map,rig.female))
  const wisps=new T.Mesh(fringe,material(map,rig.female,hairRoots(rig.female)))
  hair.name='Film groom'
  wisps.name='Hairline and flyaways'
  hair.castShadow=hair.receiveShadow=wisps.receiveShadow=true
  hair.add(wisps)
  const original=neck.getObjectByName(rig.female?'Competition bun':'Curls')
  if(original)original.visible=false
  neck.add(hair)
  return hair
}

export {pigment,strands,comb}
