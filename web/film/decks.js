import * as T from 'three'
import {surrounds} from './spare-lanes.js'
import {wordmark} from './wordmark.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {padCorner,platformPad,platformWedge} from '../arenas/platforms.js'
import {eventLights} from './banks.js'
import {coverShadow} from './cover-shadow.js'

const {lerp,smoothstep}=T.MathUtils
const signs=[-1,1],tau=2*Math.PI
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const up=vec(0,1),across=vec(0,0,1)
const dye=(color,gain=1)=>new T.Color(color).multiplyScalar(gain)
const seat=platformPad.y-platformPad.thickness/2
const half=platformPad.length/2,wide=platformPad.width/2
const legX=.85,legZ=1.244
const foamHeight=.206

// Direction of each bank of lamps in the event hall, divided by its height.
// Project the same two banks onto the carpet and the upper faces of the foam.
const key=eventLights.key.slope,rim=eventLights.rim.slope

function rectangle(x,z,a,d,r=0){
  const u=Math.abs(x)-a+r,v=Math.abs(z)-d+r
  return Math.sqrt(Math.max(u,0)**2+Math.max(v,0)**2)+Math.min(Math.max(u,v),0)-r
}

// Integrate the broad shadows once at the floor vertices. The stepped
// silhouette includes the higher end cushions. Light also leaks through
// the open bed inside the opaque frame, softening the band across the back.
function shelter(p,[dx,dz],spread){
  const h=TRAMPOLINE.height-p.y,b=h+TRAMPOLINE.endPadTop
  const top=seat+platformPad.thickness-p.y
  const blur=spread*h
  const platform=rectangle(Math.abs(p.x+dx*top)-platformPad.x,p.z+dz*top,half+.04,wide+.05,.055)
  const frame=rectangle(p.x+dx*b,p.z+dz*b,TRAMPOLINE.length/2,TRAMPOLINE.width/2,TRAMPOLINE.cornerRadius)
  const bed=rectangle(p.x+dx*h,p.z+dz*h,TRAMPOLINE.bedLength/2,TRAMPOLINE.bedWidth/2)
  const web=1-.41*(1-smoothstep(bed,-blur,blur))
  return Math.max(1-smoothstep(platform,-blur,blur),web*(1-smoothstep(frame,-blur,blur)))
}

function floorLight(p){
  const x=Math.abs(p.x),z=Math.abs(p.z)
  const pad=rectangle(x-platformPad.x,z,half,wide)
  const frame=rectangle(x,z,TRAMPOLINE.length/2,TRAMPOLINE.width/2,TRAMPOLINE.cornerRadius)
  const leg=(x-TRAMPOLINE.footX)**2+(z-TRAMPOLINE.hingeZ)**2
  const foot=(Math.abs(x-platformPad.x)-legX)**2+(z-legZ)**2
  const ambient=.17*(1-smoothstep(Math.min(pad,frame),0,.72))+
    .12*(1-smoothstep(Math.min(leg,foot),0,.14))
  return (1-ambient)*(1-.365*shelter(p,key,.43)-.25*shelter(p,rim,.53))
}

// Both the upholstery and the tube work are indexed strips. Normals follow
// the cut of a panel or the section of a tube, independent of triangle area.
// Keep linear dye separate from the visibility and finish of each piece.
function batch(compact=false){
  const position=[],normal=[],color=[],finish=[],uv=[],cut=[],index=[]
  function point(p,n,c,properties,tex,pattern){
    position.push(p.x,p.y,p.z)
    normal.push(n.x,n.y,n.z)
    color.push(c.r,c.g,c.b)
    finish.push(...properties)
    if(tex){
      uv.push(...tex)
      cut.push(...pattern)
    }
    return position.length/3-1
  }
  function join(count,loop=false,flip=false){
    const start=position.length/3-2*count
    for(let i=0;i<(loop?count:count-1);i++){
      const a=start+i,b=start+(i+1)%count
      if(flip)index.push(a,a+count,b,b,a+count,b+count)
      else index.push(a,b,a+count,b,b+count,a+count)
    }
  }
  function geometry(){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(position,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(normal,3))
    g.setAttribute('color',new T.Uint16BufferAttribute(color.map(c=>Math.round(c*65535)),3,true))
    g.setAttribute('deckFinish',new T.Uint8BufferAttribute(finish.map(f=>Math.round(255*Math.min(1,f))),4,true))
    if(uv.length){
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
      g.setAttribute('deckCut',new T.Float32BufferAttribute(cut,4))
    }
    g.setIndex(index)
    return g
  }
  return {point,join,index,geometry,compact}
}

// Travel along +Z from the right side. A column includes its normal and
// distance along the unrolled cloth, including the circular corner bends.
function perimeter(a,b,r,stations,bends){
  const points=[]
  let u=0
  for(const [nx,nz] of [[1,0],[0,1],[-1,0],[0,-1]]){
    const span=(nx?b:a)-r
    function column(t,angle){
      const c=Math.cos(angle),s=Math.sin(angle)
      const dx=nx*c-nz*s,dz=nz*c+nx*s
      points.push({
        x:(a-r)*nx-t*nz+r*dx,z:(b-r)*nz+t*nx+r*dz,dx,dz,
        u:u+t+span+r*angle,t,nx,nz,corner:span-Math.abs(t),
        seam:span-Math.abs(t)+r*(t>0?tau*.25-angle:0)
      })
    }
    for(const t of stations)column(t*span,0)
    for(let j=1;j<bends;j++)column(span,tau*.25*j/bends)
    u+=2*span+r*tau*.25
  }
  return [...points,{...points[0],u}]
}

// The top skin of each floor block rolls down over the dark case. There
// is a real return under the binding, visible as a thin contact shadow.
// Each row gives inset, height, vertical normal and visibility.
const floorCut=[
  [.014,0,-1,.31],[.004,.003,-.55,.48],[.0007,.012,-.09,.72],
  [0,.032,0,.81],[.0008,.096,0,.94],[.0004,.163,.01,.96],
  [-.001,.172,.19,.99],[.0048,.177,.03,.46],
  [.0025,.179,-.61,.72,1],[.0015,.191,0,.96,1],
  [.0045,.201,.58,.98,1],[.013,foamHeight,1,.86,1]
]
const blockCut=[0,2,4,6,8,10,11].map(i=>floorCut[i])
function foamCut(h,wedge){
  const r=padCorner
  const arc=[Math.PI/6,Math.PI/3].map(a=>[r*(1-Math.sin(a)),r*(1-Math.cos(a)),Math.cos(a)])
  return [
    [r,0,-1,.44],...arc.map(([x,y,n])=>[x,y,-n,.83-.38*n]),[0,r,0,.83],
    ...(wedge?[[.0006,h/2,0,.98]]:[[.001,.028,0,.68],[0,.034,.07,.8],[.001,h*.49,0,.96],
      [.0005,h-.047,-.03,1],[.002,h-.036,-.37,.67],[0,h-.032,.15,1]]),
    [0,h-r,0,1],...arc.reverse().map(([x,y,n])=>[x,h-y,n,1]),[r,h,1,1]
  ]
}

// A carrying loop has two flat stitched lands, a little slack in the
// unsupported span and a hollow behind it. Sweep the folded tape edge-on
// as well. The strips near the deck corners go under the rail instead.
function webbing(b,panel,side,pitch,tie){
  const {a,d,h,point,dark,seed}=panel
  const [nx,nz]=side
  const center=(nx?a:d)
  const level=panel.floor?.097:h*.485
  const skew=Math.sin(seed+pitch*8+nx-nz)
  const width=tie?.022:.018
  const loop=[
    [-.122,-.005],[-.116,0],[-.075,0],[-.064,.022],
    [-.042,.034],[.021,.037],[.059,.027],[.073,0],[.116,0],[.122,-.005]
  ]
  const strap=[
    [.062,-.004],[.056,.001],[.003,.004],[-.020,.001],[-.035,-.014],
    [-.041,-.043],[-.035,-.072],[-.013,-.081],[.006,-.078]
  ]
  let path=tie?strap:loop
  if(b.compact)path=tie?[strap[0],strap[3],strap[5],strap[7],strap[8]]:
    [loop[0],loop[2],loop[4],loop[6],loop[7],loop[9]]
  for(let i=0;i<path.length;i++){
    const [t,offset]=path[i],sag=tie?0:Math.max(0,1-(t/.077)**2)
    const prev=path[Math.max(0,i-1)],next=path[Math.min(i+1,path.length-1)]
    const slope=Math.atan2(next[1]-prev[1],(tie?-1:1)*(next[0]-prev[0]))
    const sn=Math.sin(slope),cs=Math.cos(slope)
    for(const [v,o,edge,out] of [[-width,0,-1,0],[.002-width,.002,0,1],
      [width-.002,.002,0,1],[width,0,1,0],[width-.002,-.002,0,-1],[.002-width,-.002,0,-1]]){
      const bow=offset+o*cs+.0035*skew*sag
      const line=t+(tie?1:-1)*o*sn
      const u=pitch+(tie?v+.05*t*skew:line)
      const y=tie?line:level+v-.008*sag+.025*skew*t
      const depth=center+bow
      const along=tie?edge:-sn*out,vertical=tie?sn*out:edge
      point(nx*depth+nz*u,y,nz*depth-nx*u,
        vec(nx*cs*out+nz*along,vertical,nz*cs*out-nx*along),dark,
        [out<0?.44:.85+.12*sag,.73,.25,1],[t,v],[width,tie?.3:Math.abs(t)-.095,0,0])
    }
    if(i)b.join(6,true,true)
  }
}

const facePull=margin=>.13+.74*(1-smoothstep(margin,.015,.22))
const faceShade=pull=>1-.09*pull

function cushion(b,{x,y,z=0,length,width,thickness,angle=0},s,entry,seed,outer,origin){
  const floor=!!outer,wedge=angle!==0
  const a=length/2,d=width/2,h=thickness,cs=Math.cos(angle),sn=Math.sin(angle)
  const cover=dye(floor?entry.mat:entry.pad)
  if(floor){
    // The meet palette describes the perceived colours. Leave headroom
    // for the two direct lights on the white, high-reflectance floor mats.
    const pale=smoothstep(Math.max(cover.r,cover.g,cover.b),.42,.86)
    cover.multiplyScalar(.67-.18*pale+.024*Math.sin(seed*9.72))
  }else cover.multiplyScalar(.96)
  const side=dye(floor?entry.matEdge??entry.pad:entry.pad,wedge?.97:.89)
  const dark=side.clone().lerp(dye(0x101d32),.56).multiplyScalar(.55)
  function point(u,v,w,n,color,finish,uv,cut){
    const p=vec(x+s*(cs*u-sn*(v-h/2)),y+sn*u+cs*(v-h/2),z+s*w)
    if(floor){
      // The outer mats turn away from the field key at the corners.
      const q=origin?{x:p.x-origin.x,y:p.y,z:p.z-origin.z}:p
      const light=floorLight(q)*(1-.31*smoothstep(Math.abs(q.x)+.46*q.z,2.74,5.8))
      finish[0]*=light
      // Covered areas retain more of the cool sky and carpet bounce.
      color={r:color.r*(.856+.144*light),g:color.g*(.96+.04*light),b:color.b*(1.074-.074*light)}
    }
    return b.point(p,vec(s*(cs*n.x-sn*n.y),sn*n.x+cs*n.y,s*n.z),color,finish,uv,cut)
  }
  const panel={a,d,h,point,dark,seed,floor}
  const pitchX=floor?.36:.64,pitchZ=floor?.36:.486
  function handleSpacing(nx,nz){
    if(wedge)return 0
    if(floor)return nx===outer[0]&&nz===outer[1]?(nx?pitchX:pitchZ):0
    return nx>0?pitchX:nz?pitchZ:0
  }
  const run=floor?(b.compact?[-1,0,1]:[-1,-.65,0,.65,1]):
    b.compact?[-1,-.79,-.48,0,.48,.79,1]:
    wedge?[-1,-.9,-.5,0,.5,.9,1]:[-1,-.93,-.76,-.6,-.43,-.24,0,.24,.43,.6,.76,.93,1]
  const columns=perimeter(a,d,floor?.022:.029,run,floor?(b.compact?1:2):3)
  const rows=floor?(b.compact?blockCut:floorCut):foamCut(h,wedge)
  const kind=floor?.5:wedge?.25:0
  const edge=floor?.172:h-(wedge?.019:.034)
  const lower=wedge?.019:.028
  // Keep the corners within the rounded solver section. A millimetre
  // of compression along a straight run changes the reflected strip lights.
  const top=[],bottom=[]
  for(const [i,[inset,v,ny,shade,cap]] of rows.entries()){
    const horizontal=Math.sqrt(1-ny*ny)
    // The UV split at the tangent of the roll isn't a seam. Carry the
    // face dye and finish around it, fading into the darker vertical case.
    const shoulder=floor?0:smoothstep(v,h-padCorner,h)
    const cloth=cap?cover:shoulder?side.clone().lerp(cover,shoulder):side
    const rough=cap?.61:floor?.416:lerp(.449,.408,shoulder)
    const belly=smoothstep(v,.019,.046)*(1-smoothstep(v,h-.058,h-.025))
    for(const col of columns){
      const {dx,dz,u,corner,nx,nz}=col
      const pitch=handleSpacing(nx,nz)
      const handle=pitch?Math.abs(col.t)-pitch:1
      const center=floor?.097:h*.485
      const end=smoothstep(corner,0,.12)
      const gather=1-smoothstep(Math.abs(handle),.064,.16)
      const pull=.28+.32*(1-end)+.23*gather+.16*Math.abs(ny)
      const phase=col.x*12.7+col.z*8.3+seed
      const crease=.56*Math.sin(phase+v*17)+.44*Math.sin(phase*2.47-v*8)
      const free=end*(floor?1:smoothstep(Math.abs(col.z),.05,.53))
      const slack=(floor?.00087:.00138)*free*crease
      const dent=horizontal*end*gather*(1-smoothstep(Math.abs(v-center),.01,.085))
      const bow=free*belly*(1-.86*gather)
      const shift=inset+.0017*dent+horizontal*slack-(floor?.0006:.0029)*bow
      const xx=col.x-dx*shift,zz=col.z-dz*shift
      // Continue the compression over the roll and into the side. The
      // centre section stays on the rounded contact profile throughout.
      const tuck=floor?(.0025+.0016*(1-end))*smoothstep(v,h-.037,h):
        (.0014+.0005*gather+.00036*(1-end))*smoothstep(Math.abs(zz),.055,.34)*smoothstep(v,h-.043,h)
      const yy=v+slack*smoothstep(v,.012,h)-tuck
      const hem=Math.min(v-lower,edge-v)
      const slope=belly*((v/h-.5)*.25+.039*crease+.031*gather)
      const skew=.037*bow*Math.sin(phase*1.87+v*21)
      const N=vec(horizontal*dx-dz*skew,ny+slope,horizontal*dz+dx*skew).normalize()
      const tension=(.85+.15*end)*(1-.105*dent+.033*crease*belly)
      const casing=floor?1:1-horizontal*(.078+.136*(1-smoothstep(v,.019,h*.83)))
      const turn=shoulder?facePull(Math.min(a-Math.abs(xx),d-Math.abs(zz))):pull
      const light=lerp(shade*tension*casing,faceShade(turn),shoulder)
      point(xx,yy,zz,N,cloth,[light,rough,lerp(pull,turn,shoulder),kind],
        [u+.11*seed,v],[hem,col.seam,handle,v-center])
      if(i===0)bottom.push([xx,yy,zz])
      if(i===rows.length-1)top.push([xx,yy,zz])
    }
    if(i)b.join(columns.length,false,true)
  }
  // Split the texture coordinates at the turned edge. The face fabric
  // stays on grain and stitches don't converge at the ends of the wedge.
  function lid(contour,direction){
    const upper=direction>0
    function skin(xx,yy,zz,normal){
      const mx=a-Math.abs(xx),mz=d-Math.abs(zz),margin=Math.min(mx,mz)
      const pull=facePull(margin)
      const crease=floor?.086:0
      const N=normal??vec(Math.sign(xx)*crease*(1-smoothstep(mx,.012,.114)),direction,
        Math.sign(zz)*crease*(1-smoothstep(mz,.012,.114))).normalize()
      const shade=floor?.85+.15*smoothstep(margin,.013,.074):upper?faceShade(pull):.53
      return point(xx,yy,zz,N,upper?cover:dark,
        [shade,floor?.68:upper?.408:.435,pull,kind],
        [xx+.19*seed,zz+.097*seed],[mx-.033,mz-.033,1,direction])
    }
    if(floor)return matFace(b,contour,skin,a,d)
    if(upper)return crown(b,contour,skin,panel,run,wedge)
    const center=skin(0,0,0)
    let prev
    for(const p of contour){
      const j=skin(...p)
      if(prev!==undefined)b.index.push(center,prev,j)
      prev=j
    }
  }
  lid(top,1)
  if(!floor)lid(bottom,-1)
  if(wedge||floor&&!outer[0]&&!outer[1])return
  for(const face of floor?[outer]:[[0,1],[0,-1],[1,0]]){
    const pitch=handleSpacing(...face)
    for(const sign of signs){
      webbing(b,panel,face,sign*pitch,false)
      if(!floor)webbing(b,panel,face,sign*(face[0]?.958:.739),true)
    }
  }
}

// The deck and wedge have a shallow crown with a line of compression
// 33 mm in from the edge. Preserve the centreline used by platformTop.
// Reuse the side stations for a small grid and stitch each bend to one
// grid corner, without stretching the lid normals across a triangle fan.
function crown(b,contour,skin,{a,d,h,seed},run,wedge){
  const n=run.length,m=n-1
  const inset=wedge?.065:.08
  function height(x,z){
    const margin=Math.min(a-Math.abs(x),d-Math.abs(z))
    const press=1-smoothstep(margin,.033,2*inset-.033)
    const roll=Math.sin(6.1*x+3.7*z+seed*2.17)
    const gather=Math.sin(11.4*z-4.8*x+.8*roll+seed)
    const body=.00128+.00072*roll+.00049*gather
    const hem=.00302+.00038*gather+.00016*roll
    return h-(wedge?.7:1)*smoothstep(Math.abs(z),.055,.34)*lerp(body,hem,press)
  }
  function sample(x,z){
    // Differentiate the same surface on either side of the seam. The
    // shading then follows the fabric instead of the grid diagonals.
    const e=.007
    const N=vec(height(x-e,z)-height(x+e,z),2*e,height(x,z-e)-height(x,z+e)).normalize()
    return skin(x,height(x,z),z,N)
  }
  const edge=contour.map(p=>skin(...p,up))
  const seam=perimeter(a-.033,d-.033,.012,run,3).map(({x,z})=>sample(x,z))
  const grid=[]
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const k=sample((a-inset)*run[i],(d-inset)*run[j])
    grid.push(k)
    if(i&&j)b.index.push(k-n-1,k-1,k-n,k-n,k-1,k)
  }
  // The last three intervals on each edge turn the rounded corner.
  const sides=[i=>i*n+m,i=>m*n+m-i,i=>(m-i)*n,i=>i]
  const count=(edge.length-1)/4
  for(const [side,at] of sides.entries())for(let i=0;i<count;i++){
    const k=side*count+i,p=seam[k],q=seam[k+1],inner=grid[at(Math.min(i,m))]
    b.index.push(edge[k],p,edge[k+1],edge[k+1],p,q,p,inner,q)
    if(i<m)b.index.push(q,inner,grid[at(i+1)])
  }
}

// One grid across the foam samples both penumbrae without a shadow map.
// Its border follows the rolled rim, from the first straight section to
// the midpoint of the bend. The few millimetres of take-up stay at the hem.
function matFace(b,contour,skin,a,d){
  const edge=contour.map(p=>skin(...p))
  const m=(edge.length-1)/4,stride=m+1
  const points=[]
  for(let j=0;j<=m;j++)for(let i=0;i<=m;i++){
    const x=(a-.067)*(2*i/m-1),z=(d-.067)*(2*j/m-1)
    const tuck=1-smoothstep(Math.min(a-Math.abs(x),d-Math.abs(z)),.035,.14)
    const k=skin(x,foamHeight-.0012*tuck,z)
    points.push(k)
    if(!i||!j)continue
    b.index.push(k-stride-1,k-1,k-stride,k-stride,k-1,k)
  }
  const ring=[]
  for(let j=1;j<=m;j++)ring.push(points[j*stride+m])
  for(let i=m-1;i>=0;i--)ring.push(points[m*stride+i])
  for(let j=m-1;j>=0;j--)ring.push(points[j*stride])
  for(let i=1;i<=m;i++)ring.push(points[i])
  for(let i=0;i<ring.length;i++){
    const next=ring[(i+1)%ring.length]
    b.index.push(edge[i],ring[i],edge[i+1],edge[i+1],ring[i],next)
  }
}

// Keep the cloth seed of each platform independent of the floor layout.
// Each end of the live model has two cushions and ten floor blocks.
function platforms(b,entry){
  for(const [i,s] of signs.entries()){
    let seed=i*12
    for(const pad of [platformPad,platformWedge])cushion(b,{...pad,x:s*pad.x},s,entry,++seed)
  }
}

function upholsteryPattern(entry,plan){
  const {mini,beds=[]}=plan
  const b=batch()
  let seed=0
  function mat(x,z,w,d,outer,origin){
    const block={x,y:foamHeight/2,z,length:w-.006,width:d-.006,thickness:foamHeight}
    cushion(b,block,1,entry,++seed,outer,origin)
  }
  if(!mini){
    platforms(b,entry)
    for(const s of signs){
      seed+=2
      for(const dz of [-.775,.775])mat(s*5.16,dz,1.36,1.55,[s,0])
      for(let j=0;j<8;j++)mat(1.46*(j-3.5),s*2.55,1.46,2,[0,s])
    }
  }
  if(beds.length){
    b.compact=true
    surrounds(plan,entry,{block(x,z,w,d,outer=[0,0]){
      const distance=p=>(x-p.x)**2+(z-p.z)**2
      const nearest=beds.reduce((a,b)=>distance(a)<distance(b)?a:b)
      mat(x,z,w,d,outer,nearest)
    }})
  }
  return b.geometry()
}

// A pair of folding trestles. The two bows pass one another on different
// planes, with the bearings on a common shaft. The broad rubber feet stay
// at the field's carpet contacts even though the two tubes are offset.
const zinc=[dye(0xc4c9cb),.32,.85]
const pressed=[dye(0xaeb5b9),.4,.81]
const turned=[dye(0xdadbd9),.26,.91]
const bushing=[dye(0x525861),.42,.69]
const rubber=[dye(0x1d2128),.8,.012]
const web=[dye(0x161c27),.88,.01]

function metalwork(compact=false){
  const b=batch()
  function vertex(p,n,[c,r,m],light=1){
    return b.point(p,n,c,[light,r,m,0])
  }
  // Successive rings describe cut tube, swaged collars or a turned pin.
  // Most ends sit inside another part and don't need caps.
  function turn(p,axis,profile,sides=10,cap=false){
    if(compact)sides=Math.min(sides,profile[0][1]<.01?4:6)
    const u=vec().crossVectors(Math.abs(axis.y)>.97?across:up,axis).normalize()
    const v=vec().crossVectors(axis,u)
    const radial=Array.from({length:sides},(_,i)=>
      vec().addScaledVector(u,Math.cos(tau*i/sides)).addScaledVector(v,Math.sin(tau*i/sides)))
    for(const [i,[t,r,m,k,tilt=0]] of profile.entries()){
      const center=p.clone().addScaledVector(axis,t)
      for(const dir of radial){
        const n=tilt?dir.clone().addScaledVector(axis,tilt).normalize():dir
        vertex(center.clone().addScaledVector(dir,r),n,m,k)
      }
      if(i)b.join(sides,true)
      if(cap&&i===profile.length-1){
        let a
        for(const [j,dir] of radial.entries()){
          const f=vertex(center.clone().addScaledVector(dir,r),axis,m,k)
          if(j===0)a=f
          if(j>1)b.index.push(a,f-1,f)
        }
      }
    }
  }
  function tube(a,end,r,m,sides=8,cap=false){
    const dir=end.clone().sub(a),length=dir.length()
    turn(a,dir.normalize(),[[0,r,m],[length,r,m]],sides,cap)
  }
  function box(x,y,z,w,h,d,m){
    const g=new T.BoxGeometry(w,h,d)
    const {position,normal}=g.attributes
    let base
    for(let i=0;i<position.count;i++){
      const p=vec().fromBufferAttribute(position,i).add(vec(x,y,z))
      const j=vertex(p,vec().fromBufferAttribute(normal,i),m)
      if(!i)base=j
    }
    for(const j of g.index.array)b.index.push(base+j)
  }
  function bolt(p,out,r){
    if(compact){
      turn(p,out,[[0,r,pressed,.65],[.01,r*.85,turned]],6,true)
      return
    }
    turn(p,out,[[0,r,pressed,.65],[.005,r,turned],[.007,r*.79,turned,1,.8]],10,true)
    turn(p,out,[[.007,r*.65,bushing],[.013,r*.64,turned]],6,true)
    turn(p,out,[[.013,r*.32,bushing],[.0135,r*.32,rubber]],6,true)
  }
  // Continuous flat-oval perimeter. Keep the shoulders almost flat so
  // highlights sweep along the top and bottom of the galvanised section.
  const railY=seat-.0175
  const bends=compact?2:5
  const frame=perimeter(half-.0315,1.278,.104,[-1,1],compact?2:4)
  for(const [i,{x,z,dx,dz}] of frame.entries()){
    for(const s of signs)for(let j=0;j<=bends;j++){
      const angle=(j/bends-.5)*(Math.PI-.13)
      const u=s*Math.cos(angle),v=s*Math.sin(angle)
      const r=.014*s+.0175*u
      vertex(vec(x+dx*r,railY+.0175*v,z+dz*r),vec(dx*u,v,dz*u),zinc,.82-.17*v)
    }
    if(i)b.join(2*(bends+1),true)
  }

  // The foam is carried by a dark tensioned membrane. Only its underside,
  // rolled hem and elastic lacing can be seen through the open frame.
  box(0,seat-.0035,0,1.2,.007,2.1,web)
  for(const s of signs)for(const longer of [false,true]){
    const span=longer?1.05:.60,n=longer?15:9
    const edge=(t,rim)=>longer?vec(s*(rim?.904:.60),rim?railY:seat-.009,t):
      vec(t,rim?railY:seat-.009,s*(rim?1.278:1.05))
    tube(edge(-span,false),edge(span,false),.009,web,6)
    if(compact)continue // The lacing is tucked under the opaque pad.
    for(let j=0;j<n;j++){
      const x=2*span*(j+.5)/n-span
      const loop=edge(x,true)
      for(const sign of signs)tube(edge(x+sign*span/n,false),loop,.0057,rubber,4)
    }
  }

  const low=.05,high=.974,pivot=.716
  const middle=lerp(low,high,legX/(legX+pivot))
  tube(vec(0,middle,-legZ),vec(0,middle,legZ),.013,pressed)
  for(const s of signs){
    const x=s*legX
    tube(vec(x,low,-1.298),vec(x,low,1.298),.022,zinc,12)
    for(const side of signs){
      const out=vec(0,0,side),z=side*legZ
      const foot=vec(x,low,z)
      // Moulded non-marking sole, saddle, fixing screws and push-in plug.
      box(x,.009,z,.143,.018,.103,rubber)
      if(compact){
        turn(foot,out,[[.051,.022,bushing],[.063,.02,rubber]],6,true)
      }else{
        box(x,.021,z,.135,.007,.094,pressed)
        turn(foot,out,[[-.044,.023,pressed,.79],[-.039,.026,turned],[.039,.026,pressed],
          [.044,.023,bushing,.76]],12)
        turn(foot,out,[[.051,.022,bushing],[.058,.023,rubber],[.063,.019,rubber,1,.9]],10,true)
        for(const sign of signs)turn(vec(x+sign*.05,.024,z),up,[[0,.008,bushing],[.005,.007,turned]],6,true)
      }

      const at=side*(legZ+s*.023)
      const toe=vec(x,low,at),hinge=vec(-s*pivot,high,at)
      const axis=hinge.clone().sub(toe),length=axis.length()
      turn(toe,axis.normalize(),compact?[
        [0,.0198,zinc,.51],[.1,.0198,zinc],[length-.067,.0198,zinc],[length,.022,pressed,.58]
      ]:[
        [0,.0198,zinc,.51],[.044,.0198,zinc,.74],[.125,.0198,zinc],
        [length*legX/(legX+pivot)-.055,.0198,zinc],[length*legX/(legX+pivot),.0198,zinc,.57],
        [length*legX/(legX+pivot)+.055,.0198,zinc],[length-.13,.0198,zinc],
        [length-.067,.0198,bushing,.83],[length-.064,.023,turned],
        [length-.012,.023,pressed,.74],[length,.019,pressed,.58]
      ],10)
      // The two clevis cheeks stop just short of the sliding sleeve.
      if(!compact)for(const offset of [-.026,.026])box(hinge.x,high+.016,at+offset,.074,.075,.006,pressed)
      tube(vec(hinge.x,1.005,side*1.19),vec(hinge.x,1.005,side*1.292),.014,zinc,8,true)
      turn(hinge,out,[[-.034,.016,bushing],[.034,.016,bushing]],8)
      bolt(hinge.clone().addScaledVector(out,.031),out,.019)
      if(s<0)continue
      const center=vec(0,middle,z)
      turn(center,out,compact?[[-.049,.023,pressed],[.051,.024,turned]]:[[-.049,.021,pressed],[-.041,.023,pressed],[.041,.023,bushing],
        [.047,.024,turned],[.051,.024,turned]],12)
      bolt(center.clone().addScaledVector(out,.049),out,.024)
    }
    // The adapter hooks up under the end rail, between its brace mounts.
    const hook=vec(TRAMPOLINE.railX-platformPad.x,TRAMPOLINE.height-.042,s*.617)
    tube(vec(-.897,railY,hook.z),hook,.016,pressed)
    box(hook.x,hook.y+.004,hook.z,.073,.019,.053,bushing)
    box(hook.x-.031,hook.y+.020,hook.z,.012,.031,.046,pressed)
  }
  return b.geometry()
}

// Rubber feet, seams and the two continuous edges of the surround share
// one transparent draw. The inner band fades towards the live apparatus,
// leaving the centre of the carpet to the hall's own shadow treatment.
function contact(entry){
  const position=[],color=[],index=[]
  const ink=dye(0x090d17),bounce=ink.clone().lerp(dye(entry.matEdge??entry.pad),.026)
  function vertex(x,z,alpha,c=ink){
    const k=position.length/3
    position.push(x,.001,z)
    color.push(c.r,c.g,c.b,alpha)
    return k
  }
  function join(k,stride,flip=false){
    const m=k-stride
    if(flip)index.push(m-1,m,k-1,m,k,k-1)
    else index.push(m-1,k-1,m,m,k-1,k)
  }
  const halfWidth=[.021,.048,.066,.084,.122]
  const along=[legZ-.11,legZ-.063,legZ-.041,legZ+.041,legZ+.063,legZ+.11]
  const xs=[...halfWidth.map(x=>-x).reverse(),0,...halfWidth]
  const zs=[...along.map(z=>-z).reverse(),0,...along]
  for(const end of signs)for(const s of signs){
    for(const [j,z] of zs.entries())for(const [i,x] of xs.entries()){
      const edge=Math.max(0,Math.abs(x)-.068,Math.abs(z)-legZ-.048,legZ-.048-Math.abs(z))
      const plate=.52*Math.exp(-edge*edge/.00027)
      const bar=.22*Math.exp(-x*x/.0018)*(1-smoothstep(Math.abs(z),legZ+.013,legZ+.104))
      const k=vertex(end*platformPad.x+s*legX+x,z,plate+(1-plate)*bar)
      if(i&&j)join(k,xs.length)
    }
  }
  const distances=[-.021,0,.013,.032,.064,.11,.163,.222,.287,.358,.425]
  for(const inner of [false,true])for(const [j,d] of distances.entries()){
    const path=inner?perimeter(4.48-d,1.55-d,.033,[-1,-.96,0,.96,1],4):
      perimeter(5.84,3.55,.029,[-1,0,1],5)
    const radial=inner?0:d
    const local=.43*Math.exp(-Math.max(0,d+.004)/.024)+.135*Math.exp(-Math.max(0,d)/.079)
    for(const [i,{x,z,dx,dz}] of path.entries()){
      function cast([u,v]){
        const reach=foamHeight*(dx*u+dz*v)*(inner?1:-1)
        return smoothstep(reach,-.025,.074)*(1-smoothstep(d,reach-.128,reach+.134))
      }
      const shade=.16*cast(key)+.104*cast(rim)
      const alpha=(local+(1-local)*shade)*(1-smoothstep(d,.35,.425))
      const k=vertex(x+radial*dx,z+radial*dz,alpha,bounce)
      if(i&&j)join(k,path.length,!inner)
    }
  }
  // Keep bright carpet from leaking through the narrow gaps even in
  // an overhead view. Only the few millimetres between rolls are visible.
  function seam(x,z,a,d){
    const k=vertex(x-a,z-d,.57)
    vertex(x-a,z+d,.57)
    vertex(x+a,z-d,.57)
    vertex(x+a,z+d,.57)
    index.push(k,k+1,k+2,k+1,k+3,k+2)
  }
  for(const s of signs){
    for(let i=-3;i<=3;i++)seam(1.46*i,s*2.55,.021,.984)
    seam(s*5.16,0,.664,.021)
    for(const t of signs)seam(s*5.16,t*1.55,.664,.021)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,4))
  g.setIndex(index)
  return g
}

// Periodic fields at different scales share one small mip chain. Skew the
// second lookup in cloth space so puckers wander away from the hem under
// tension. The grain is fixed to the panels as the camera tracks the jump.
function coating(){
  const size=128,bytes=new Uint8Array(size*size*4)
  let state=18441
  const random=()=>((state=Math.imul(state,1664525)+1013904223)>>>0)/4294967296
  function field(w,h){
    const data=Float32Array.from({length:w*h},random)
    return (x,y)=>{
      const u=x*w/size,v=y*h/size,i=Math.floor(u),j=Math.floor(v)
      const t=smoothstep(u-i,0,1)
      const row=k=>lerp(data[k*w+i],data[k*w+(i+1)%w],t)
      return lerp(row(j),row((j+1)%h),smoothstep(v-j,0,1))
    }
  }
  const relax=field(7,6),crease=field(36,7),rub=field(6,28)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const n=4*(i+j*size)
    bytes[n]=255*relax(i,j)
    bytes[n+1]=255*crease(i,j)
    bytes[n+2]=255*random()
    bytes[n+3]=255*rub(i,j)
  }
  const map=new T.DataTexture(bytes,size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.anisotropy=4
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}

const surface=`
  varying vec4 deckSurface;
  varying vec3 deckPoint;
`

// A single-channel print shares the frame sleeve's stencil. Apply it
// in local metres on the end cushions, so the sewn case, its folds and
// the ink catch the same light from either gallery or end camera.
function label(){
  const w=384,h=64,data=new Uint8Array(w*h)
  wordmark(data,w,h,1)
  const texture=new T.DataTexture(data,w,h,T.RedFormat)
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.anisotropy=4
  texture.needsUpdate=true
  return texture
}

// Keep the wrapper's hallLight coating for vinyl. Attenuate its Fresnel
// response along with the direct light in contact folds and under the rig.
function upholstery(){
  const mat=new T.MeshStandardMaterial({
    name:'Sewn platform covers and floor blocks',vertexColors:true,
    roughness:.49,bumpMap:coating(),bumpScale:.00055
  })
  const print=label()
  mat.userData.shaderTextures=[print]
  mat.customProgramCacheKey=()=>'film-deck-covers'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.deckLabel={value:print}
    const shared=surface+'varying vec4 edgeCut;\n'
    shader.vertexShader='attribute vec4 deckFinish,deckCut;\n'+shared+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        deckSurface=deckFinish;
        deckPoint=position;
        edgeCut=deckCut;
      `)
    shader.fragmentShader=shared+`
      uniform sampler2D deckLabel;
      float deckLine(float d,float r){
        float aa=max(.00008,.5*fwidth(d));
        return clamp((r+aa-abs(d))/(2.*aa),0.,min(1.,r/aa));
      }
      float deckStitch(float t){
        return mix(.52+.45*cos(t*980.),.52,smoothstep(.0018,.0047,fwidth(t)));
      }
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 st=vBumpMapUv;
        float tape=step(.9,deckSurface.w);
        float felt=smoothstep(.54,.66,deckSurface.y)*(1.-tape);
        // The two platform covers and wedges share a longer lay of vinyl.
        // Leave the separate floor blocks and woven handles on their own grain.
        float foam=1.-step(.38,deckSurface.w);
        float crown=foam*step(.5,edgeCut.w);
        vec2 grainScale=mix(vec2(1.09,1.38),vec2(.62,.78),foam);
        vec4 slack=texture2D(bumpMap,st*grainScale+vec2(.14,-.09)*st.yx)-.5;
        float hem=mix(edgeCut.x,edgeCut.x-abs(st.y),tape);
        float endCut=mix(edgeCut.y,.3,tape);
        float tension=1.-smoothstep(.007,.094,min(abs(hem),abs(endCut)));
        vec2 bias=st*vec2(3.14,2.67)+vec2(-.52,.21)*st.yx+.19*slack.ra;
        vec4 grain=texture2D(bumpMap,bias+.11*tension*slack.ga)-.5;
        float seam=min(hem,endCut);
        // The same highlight wraps onto the return above its upper hem.
        float turn=(foam-crown)*step(0.,edgeCut.w)*(1.-smoothstep(-.019,0.,hem));
        float roll=crown*(1.-smoothstep(.020,.135,seam))+turn;
        float welt=max(deckLine(hem,.0034),deckLine(endCut,mix(.0018,.0034,crown)));
        float binding=deckLine(mix(hem,seam,crown)-.008,.009)*(1.-tape);
        float groove=max(deckLine(hem-.005,.00165),deckLine(endCut-.004,.00125));
        float stitch=max(deckLine(hem-.009,.0007)*deckStitch(st.x),
                         deckLine(endCut-.009,.0007)*deckStitch(st.y));
        vec2 tack=abs(vec2(edgeCut.y,st.y));
        float border=max(tack.x-.016,tack.y-.013);
        float crossTack=deckLine(tack.x*.8-tack.y,.00075)*(1.-step(.0,border));
        stitch+=tape*max(crossTack,deckLine(border,.0008));
        float fold=deckSurface.z*(slack.g+.64*grain.g)+.38*tension*slack.a;
        float shine=smoothstep(.19,.48,grain.a+.42*slack.r)*deckSurface.z;
        float tone=1.+.106*slack.r+.068*grain.r+.14*fold+.11*slack.b;
        tone+=foam*(.058*slack.r-.026*grain.r-.047*fold-.069*slack.b);
        diffuseColor.rgb*=tone*(1.+.14*welt-.12*binding-.34*groove+.18*stitch);
        diffuseColor.rgb+=vec3(.014,.019,.026)*(.66*stitch+.43*shine);

        float light=deckSurface.x;
        if(tape<.5){
          vec2 anchor=abs(edgeCut.zw+vec2(.0,.009));
          float gap=length(max(vec2(.0),anchor-vec2(.113,.017)));
          light*=1.-(.28+.19*smoothstep(.054,.082,anchor.x))*(1.-smoothstep(.0,.033,gap));
        }
        if(deckSurface.w<.1){
          vec2 centre=vec2(sign(deckPoint.x)*${platformPad.x},0.);
          vec2 delta=deckPoint.xz-centre;
          bool end=abs(delta.x)>.82;
          float across=end?-sign(delta.x)*delta.y:sign(delta.y)*delta.x;
          vec2 logo=vec2(across,deckPoint.y-${platformPad.y})/vec2(.746,.134)+.5;
          float ink=texture2D(deckLabel,logo).r;
          // A jump in the projected coordinate at a corner can select
          // the coarsest mip. Keep its averaged ink off the crown.
          if((!end||delta.x*deckPoint.x>0.)&&all(lessThan(abs(logo-.5),vec2(.5))))
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.96,.966,.986)*tone,ink);
          float gap=length(max(vec2(.0),abs(deckPoint.xz)-vec2(${platformWedge.x+platformWedge.length/2},
            ${platformWedge.width/2})));
          light*=1.-.55*smoothstep(1.215,1.28,deckPoint.y)*(1.-smoothstep(.0,.065,gap));
        }
      `)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        float grainRoughness=.067*slack.a+.041*grain.b-.068*shine;
        float filmRoughness=.051*slack.r+.018*grain.b-.036*shine-.028*roll;
        roughnessFactor=deckSurface.y+mix(grainRoughness,filmRoughness,foam)+.052*groove-.035*binding;
        roughnessFactor=max(.33*foam,roughnessFactor);
      `)
      .replace('#include <normal_fragment_maps>',`
        #ifdef TRAMPED_HALL
          float height=.0022*slack.r+.00062*grain.r+.00215*fold+.00018*grain.b;
          height+=foam*(.0019*slack.r-.00015*grain.r-.00009*grain.b);
          float press=seam/.014;
          height-=.0011*crown*exp2(-press*press);
          height+=.00042*welt-.00065*groove+.00019*stitch;
          height*=1.-.42*felt-.74*tape;
          normal=perturbNormalArb(-vViewPosition,normal,coverSlope(vViewPosition,height),faceDirection);
        #else
          #include <normal_fragment_maps>
        #endif
      `)
      .replace('#include <lights_physical_fragment>',`
        #include <lights_physical_fragment>
        material.specularColor*=light*(1.-.39*felt-.31*tape+.12*(crown+turn)+.18*roll);
        material.specularF90*=light;
      `)
      .replace('#include <opaque_fragment>',`
        outgoingLight*=light;
        #include <opaque_fragment>
      `)
  }
  return mat
}

function steel(entry){
  const mat=new T.MeshStandardMaterial({
    name:'Folding safety platforms · galvanised steel',vertexColors:true,roughness:.34,metalness:.84
  })
  mat.customProgramCacheKey=()=>'film-deck-steel-cover'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.deckDye={value:dye(entry.pad)}
    shader.vertexShader='attribute vec4 deckFinish;\n'+surface+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        deckSurface=deckFinish;
        // Only the end orientation changes in bed space. Subtracting
        // the row translation here keeps the foam shadow over each bow.
        deckPoint=(instanceMatrix*vec4(position,0.)).xyz;
        deckPoint.x+=instanceMatrix[0].x*${platformPad.x};
      `)
    shader.fragmentShader='uniform vec3 deckDye;\n'+surface+shader.fragmentShader
      .replace('#include <metalnessmap_fragment>',`
        #include <metalnessmap_fragment>
        float width=length(fwidth(deckPoint));
        float spangle=sin(dot(deckPoint,vec3(237.,113.,186.))+sin(deckPoint.z*321.));
        float grain=.036*spangle*(1.-smoothstep(.004,.017,width));
        roughnessFactor=deckSurface.y+deckSurface.z*grain;
        metalnessFactor=deckSurface.z;
      `)
      .replace('#include <opaque_fragment>',`
        #ifdef TRAMPED_HALL
          vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          PhysicalMaterial metal=material;
          float bend=smoothstep(.038,.21,material.roughness-roughnessFactor);
          metal.roughness=mix(roughnessFactor,material.roughness,.44+.56*bend);
          vec3 room=hallSteel(ray,normal,geometryViewDir,metal);
          // The probe contains the hall but cannot see the foam overhead.
          float t=max(0.,${seat}-deckPoint.y)/max(.07,ray.y);
          vec2 hit=abs(abs(deckPoint.xz+ray.xz*t)-vec2(${platformPad.x},0.))-vec2(${half},${wide});
          float blur=.036+t*(.05+.39*metal.roughness);
          float cover=(1.-smoothstep(-blur,blur,max(hit.x,hit.y)))*smoothstep(.02,.16,ray.y);
          outgoingLight+=mix(room,(vec3(.021)+.12*deckDye)*metal.specularColor,.89*cover);
        #endif
        float floorShade=.73+.27*smoothstep(.0,.23,deckPoint.y);
        float overhead=1.-.39*smoothstep(.52,1.05,deckPoint.y);
        outgoingLight*=deckSurface.x*floorShade*overhead;
        #include <opaque_fragment>
      `)
    coverShadow(shader,`deckPoint-vec3(0.,${TRAMPOLINE.height},0.)`)
  }
  return mat
}

// All dimensions above are in floor coordinates. The venue positions the
// supplied group and retains ownership of its resources on arena changes.
export function decks(group,entry,plan={}){
  const {beds=[],mini=false}=plan
  if(entry?.pad==null||entry.mat==null)return
  const material=upholstery()
  const standMaterial=steel(entry),transform=new T.Matrix4()
  function stands(centres,compact){
    const frames=new T.InstancedMesh(metalwork(compact),standMaterial,2*centres.length)
    frames.name=compact?'Spare folding end platforms':'Folding end platforms'
    frames.receiveShadow=true
    let index=0
    for(const {x,z} of centres)for(const s of signs){
      frames.setMatrixAt(index++,transform.makeScale(s,1,s).setPosition(x+s*platformPad.x,0,z))
    }
    return frames
  }
  const pads=new T.Mesh(upholsteryPattern(entry,plan),material)
  pads.name=mini?'Trampoline floor mats':beds.length?'End cushions, removable wedges and shared floor mats':
    'End cushions, removable wedges and twenty landing mats'
  pads.receiveShadow=true
  group.add(pads)
  if(!mini){
    group.add(stands([{x:0,z:0}],false))
    const patches=new T.Mesh(contact(entry),new T.MeshBasicMaterial({
      transparent:true,vertexColors:true,depthWrite:false
    }))
    patches.name='Contact under the floor blocks and platform feet'
    group.add(patches)
  }
  if(beds.length){
    const ends=batch(true)
    platforms(ends,entry)
    const pads=new T.InstancedMesh(ends.geometry(),material,beds.length)
    pads.name='Spare end cushions and wedges'
    pads.receiveShadow=true
    beds.forEach(({x,z},i)=>pads.setMatrixAt(i,transform.makeTranslation(x,0,z)))
    group.add(pads,stands(beds,true))
  }
}

export {upholstery}
