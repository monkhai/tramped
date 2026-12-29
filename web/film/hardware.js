import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {springLayout} from '../../studies/trampoline/springs.js'
import {coverShadow} from './cover-shadow.js'

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const X=v(1),Y=v(0,1),Z=v(0,0,1)
const move=(p,d,t)=>p.clone().addScaledVector(d,t)
const axis=(a,b)=>b.clone().sub(a).normalize()
const cross=(a,b)=>v().crossVectors(a,b).normalize()
const {height,footX,footZ,hingeX,hingeZ,railX,railZ,cornerRadius}=TRAMPOLINE
const pivotY=-.049,barY=-.087,bottom=.040-height
const signs=[-1,1]

// One batch can contain rolled stock, bright turned edges, a dark bushing
// and a moulded handle. Store the finish alongside the linear base colour.
function finish(rgb,roughness,metalness,visibility=1){
  return {color:new T.Color(rgb),roughness,metalness,visibility}
}
const zinc=finish(0xc4c9cb,.32,.85)
const plate=finish(0xb4babc,.38,.81,.93)
const machined=finish(0xdedfdc,.25,.92)
const weld=finish(0x999a94,.43,.74,.78)
const bearing=finish(0x676b6c,.41,.77,.76)
const brass=finish(0xbf9959,.34,.78)
const cable=finish(0x6c7276,.36,.34)
const rubber=finish(0x22252a,.85,.01)
const handle=finish(0x1552a4,.48,.02)
const wire=finish(0xb8b8b4,.36,.88)

function fabrication(compact=false){
  const positions=[],normals=[],colors=[],surface=[],indices=[]
  function vertex(p,n,m,light=1){
    positions.push(p.x,p.y,p.z)
    normals.push(n.x,n.y,n.z)
    colors.push(m.color.r,m.color.g,m.color.b)
    surface.push(m.roughness,m.metalness,m.visibility*light)
  }
  function add(g,m,p,dir){
    if(dir)g.applyQuaternion(new T.Quaternion().setFromUnitVectors(Y,dir))
    if(p)g.translate(p.x,p.y,p.z)
    const start=positions.length/3,{position,normal}=g.attributes
    const point=v(),n=v()
    for(let i=0;i<position.count;i++){
      vertex(point.fromBufferAttribute(position,i),n.fromBufferAttribute(normal,i),m)
    }
    if(g.index)for(const i of g.index.array)indices.push(start+i)
    else for(let i=0;i<position.count;i++)indices.push(start+i)
  }
  function rod(a,b,r,m=zinc,sides=r>.010?12:8,open=false){
    if(compact)sides=r>.020?8:r>.010?5:4
    let g=new T.CylinderGeometry(r,r,a.distanceTo(b),sides,1,open)
    if(sides===6){
      g=g.toNonIndexed()
      g.computeVertexNormals()
    }
    add(g,m,a.clone().lerp(b,.5),axis(a,b))
  }
  function sleeve(p,d,length,r,m=machined,sides){
    rod(move(p,d,-length/2),move(p,d,length/2),r,m,sides)
  }
  function box(p,w,h,d,m,r=0){
    add(r&&!compact?new RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),m,p)
  }
  function pipe(points,r,m,steps,closed=false,sides=5){
    const path=new T.CatmullRomCurve3(points,closed)
    add(new T.TubeGeometry(path,steps,r,sides,closed),m)
  }
  // The support legs and the frame have a flat-oval section. Sweep the
  // actual section through a bend in one piece, retaining the broad faces
  // and the narrow glints around both shoulders. The guide is normal to
  // the plane of the bend. The perimeter rails lie on their broad face.
  function oval(path,guide,w,h,m,flat=false){
    const section=[],steps=compact?2:6
    for(const side of signs)for(let i=0;i<=steps;i++){
      // A shallow crown on the nominal flats picks up the sweep of the
      // lamp banks without making the section look like a round pipe.
      const a=(Math.PI-.12)*(i/steps-.5)
      const x=side*Math.cos(a),y=side*Math.sin(a)
      section.push([side*(w-h)+h*x,h*y,x,y])
    }
    const count=section.length
    for(let i=0;i<path.length;i++){
      const [p,d,shade,offset=0,tilt=0]=path[i]
      const u=flat?cross(guide,d):guide,across=cross(d,u)
      const k=positions.length/3
      for(const [x,y,nx,ny] of section){
        const point=move(move(p,u,x+offset*nx),across,y+offset*ny)
        const normal=move(move(v(),u,nx),across,ny).addScaledVector(d,tilt).normalize()
        vertex(point,normal,m,shade)
      }
      if(!i)continue
      for(let j=0;j<count;j++){
        const a=k+j,b=k+(j+1)%count
        indices.push(a-count,b-count,a,b-count,b,a)
      }
    }
  }
  // A cut plate with a small coined edge and optional through-cut.
  function web(origin,u,w,outline,m,depth=.007,hole){
    const contour=path=>path.map(([x,y])=>new T.Vector2(x,y))
    const shape=new T.Shape(contour(outline))
    if(hole&&!compact)shape.holes.push(new T.Path(contour(hole)))
    const g=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:!compact,bevelThickness:.0012,bevelSize:.0012,bevelSegments:1})
    const n=cross(u,w)
    g.applyMatrix4(new T.Matrix4().makeBasis(u,w,n).setPosition(move(origin,n,-depth/2)))
    add(g,m)
  }
  function geometry(){
    const g=new T.BufferGeometry()
    g.setIndex(indices)
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
    g.setAttribute('color',new T.Uint8BufferAttribute(colors.map(c=>Math.round(c*255)),3,true))
    g.setAttribute('stockFinish',new T.Uint8BufferAttribute(surface.map(c=>Math.round(c*255)),3,true))
    return g
  }
  return {add,rod,sleeve,box,pipe,oval,web,geometry,compact}
}

// Socket, flange and recess are distinct even at a low camera angle.
function cap(b,face,out,r){
  b.sleeve(move(face,out,.001),out,.004,r,bearing)
  if(b.compact)return
  b.sleeve(move(face,out,.004),out,.004,r*.80,machined)
  b.sleeve(move(face,out,.006),out,.0006,r*.40,rubber,6)
}

function foldingRail(b,side){
  const here=(x,y,z=railZ)=>v(x,y,z*side)
  const out=v(0,0,side)
  const line=x=>here(x,barY,railZ-.003)
  const half=[[.08,1],[.43,1],[.485,.76],[.54,1],[.825,1],[.903,.78],[.995,.56]]
  const stations=[...half.map(([x,k])=>[-x,k]).reverse(),[0,.53],...half]
  b.oval(stations.map(([x,k])=>[line(x),X,k]),Y,.0325,.0175,zinc,true)
  for(const end of signs)b.box(line(end*.995),.009,.036,.065,rubber,.004)
  // Pins connect the wing hinges to the two folding legs. Keep the
  // flange just behind the outer edge of the vinyl skirt.
  for(const x of [-hingeX,0,hingeX]){
    const p=here(x,pivotY,railZ-.014)
    b.web(p,X,Y,[[-.070,.026],[-.056,-.024],[-.044,-.041],[.044,-.041],
      [.056,-.024],[.070,.026]],plate,.036)
    b.sleeve(here(x,pivotY,railZ+.009),Z,.020,.030,plate,18)
    b.sleeve(here(x,pivotY,railZ+.017),Z,.006,.023,brass,16)
    cap(b,here(x,pivotY,railZ+.020),out,.019)
    if(!x)continue
    b.rod(here(x,pivotY,hingeZ-.031),p,.023,bearing,14)
    b.sleeve(here(x,pivotY,hingeZ),Z,.049,.034,zinc,18)
    b.sleeve(here(x,pivotY,hingeZ+.031),Z,.007,.030,brass)
    cap(b,here(x,pivotY,hingeZ-.031),out.clone().negate(),.019)
  }
}

// The fixing eyes are about 82 cm apart. An open turnbuckle joins the
// snap hook to the swaged wire rope. Each eye passes through its neighbour.
function stay(b,end,side,leg,face){
  const a=v(end*.485,barY-.045,side*(railZ-.004))
  const lug=move(leg,face,-.050)
  const d=axis(a,lug),n=cross(Z,d),w=cross(d,n)
  const p=t=>move(a,d,t)
  const span=a.distanceTo(lug)-.011
  if(b.compact){
    b.rod(a,lug,.0035,cable,4,true)
    b.sleeve(p(.128),d,.138,.009,machined)
    return
  }
  function eye(t,length,width,r,across,m){
    const path=[]
    for(let i=0;i<12;i++){
      const k=i*Math.PI/6
      path.push(move(p(t+length*Math.cos(k)),across,width*Math.sin(k)))
    }
    b.pipe(path,r,m,12,true)
  }
  // Paired clevis cheeks leave a slot for the closed eye at either end.
  function clevis(pin,into,perpendicular,depth){
    for(const s of signs){
      b.web(move(pin,Z,s*.010),into,perpendicular,[[-.012,-.005],[-.012,.005],[-.005,.013],
        [depth,.017],[depth,-.017],[-.005,-.013]],plate,.004)
    }
    b.sleeve(pin,Z,.033,.0075,machined,8)
    b.sleeve(move(pin,Z,side*.015),Z,.006,.010,bearing,6)
  }
  clevis(a,Y,X,.035)
  clevis(lug,face,cross(Z,face),.034)
  eye(.028,.040,.016,.0044,n,machined)
  b.sleeve(move(p(.03),n,.015),d,.029,.0058,bearing,8)
  eye(.078,.018,.011,.0043,w,zinc)
  b.rod(p(.093),p(.151),.005,bearing,8,true)
  b.rod(p(.222),p(.287),.005,bearing,8,true)
  // Draw the open window, jaw shoulders and the two opposed lock nuts.
  for(const s of signs){
    const offset=t=>move(p(t),n,.012*s)
    b.pipe([p(.114),offset(.133),offset(.239),p(.258)],.0045,zinc,6)
  }
  for(const t of [.119,.253]){
    b.sleeve(p(t),d,.021,.011,zinc,10)
    b.sleeve(p(t+(t<.18?-.015:.015)),d,.009,.010,machined,6)
  }
  eye(.300,.017,.011,.004,n,machined)
  eye(.332,.023,.010,.004,w,bearing)
  b.rod(p(.352),p(span-.060),.0045,cable,8,true)
  for(const t of [.356,span-.060])b.sleeve(p(t),d,.031,.0075,machined,10)
  eye(span-.035,.019,.010,.004,w,bearing)
  eye(span,.024,.012,.0044,n,machined)
}

// A constant-radius bend in the plane of the hoop. The second leg
// enters at an angle, so its tangent points sit closer to the corner.
function hoop(b,top,knee,centre,turn,w,h){
  const a=axis(knee,top),c=axis(knee,centre),guide=cross(a,c)
  const d=a.clone().negate(),inward=cross(d,guide)
  const angle=d.angleTo(c)
  const start=move(knee,a,turn*Math.tan(angle/2))
  const path=[[top,d,.42],[move(top,d,.042),d,.60],[move(top,d,.084),d,1]]
  const steps=b.compact?4:10
  for(let i=0;i<=steps;i++){
    const theta=i*angle/steps,x=Math.sin(theta),y=Math.cos(theta)
    const p=move(move(start,d,turn*x),inward,turn*(1-y))
    path.push([p,move(move(v(),d,y),inward,x)])
  }
  path.push([centre,c])
  b.oval(path,guide,w,h,zinc)
  return {d,guide}
}

function leg(b,end,side){
  const at=(x,y,z)=>v(x*end,y,z*side)
  const pivot=at(hingeX,pivotY,hingeZ)
  const knee=at(footX,bottom,hingeZ)
  const {d,guide}=hoop(b,pivot,knee,at(footX,bottom,0),.156,.0325,.0175)
  const junction=pivot.clone().lerp(knee,.36)
  const high=at(footX-.081,bottom+.123,1.155)
  const inner=hoop(b,junction,high,at(footX-.081,high.y,0),.125,.024,.0155)
  const joint=move(junction,inner.d,.042)
  b.oval([[move(joint,inner.d,-.007),inner.d,.50,-.001,-1],
    [joint,inner.d,1,.003],[move(joint,inner.d,.006),inner.d,.59,-.001,1]],
    inner.guide,.024,.0155,weld)
  const tie=move(junction,d,.050)
  const face=v(-d.y*end,Math.abs(d.x),0)
  b.oval([[move(tie,d,-.026),d,.47,-.001,-1],[move(tie,d,-.023),d,1,.0025],
    [move(tie,d,.023),d,1,.0025],[move(tie,d,.026),d,.47,-.001,1]],
    guide,.0325,.0175,plate)
  stay(b,end,side,tie,face)

  const centre=at(footX,bottom,footZ)
  const up=d.clone().negate(),out=v(0,0,side)
  b.web(centre,out,up,[[-.258,.013],[-.206,.123],[-.150,.144],[-.096,.142],[-.020,.181],
    [.026,.170],[.097,.078],[.122,.012],[.029,.012],[-.022,.066],[-.096,.066],[-.14,.013]],
    plate,.008,[[-.198,.073],[-.135,.107],[-.136,.121],[-.192,.114],[-.213,.080]])
  const pin=move(move(centre,up,.116),face,.022)
  b.sleeve(move(pin,face,-.019),face,.051,.026,bearing)
  if(!b.compact)b.add(new T.SphereGeometry(.026,12,8),machined,pin)
  cap(b,move(pin,face,-.044),face.clone().negate(),.017)
  endBrace(b,end,side,pin)

  const low=at(footX,bottom,.843),highMount=at(footX-.081,high.y,.808)
  b.rod(low,highMount,.013,plate,10,true)
  for(const t of [.13,.88]){
    b.sleeve(low.clone().lerp(highMount,t),axis(low,highMount),.009,.016,weld)
  }
  b.box(at(footX,-height+.005,footZ),.089,.010,.148,rubber,.003)
  b.box(at(footX,-height+.012,footZ),.089,.006,.144,plate,.002)
  for(const sign of signs){
    const bolt=at(footX+.032,-height+.016,footZ+sign*.050)
    b.sleeve(bolt,Y,.004,.007,machined,6)
  }
}

function endBrace(b,end,side,pin){
  const outer=v(end*railX,-.055,side*.87),inner=v(end*railX,-.049,side*.29)
  const d=axis(pin,outer),p=t=>move(pin,d,t)
  const fork=p(.185)
  b.rod(p(.012),outer,.0135,zinc,12,true)
  b.rod(fork,inner,.0095,zinc,10,true)
  // Sliding release grip with its rolled lips and exposed latch.
  b.sleeve(p(.029),d,.032,.022,bearing)
  b.sleeve(p(.085),d,.094,.022,handle,16)
  if(b.compact)return
  for(const t of [.043,.125])b.sleeve(p(t),d,.011,.0245,handle,16)
  b.sleeve(p(.146),d,.027,.021,machined)
  b.sleeve(p(.162),d,.007,.017,bearing)
  const transverse=cross(axis(fork,inner),d)
  b.sleeve(fork,transverse,.043,.017,plate)
  cap(b,move(fork,transverse,.021),transverse,.012)
  // Each arm articulates on its own axle. Short torsion windings straddle
  // the outer clevis and return along the top of the supporting tube.
  for(const mount of [outer,inner]){
    const large=mount===outer
    const dir=axis(mount,large?pin:fork),reach=large?.063:.032
    b.sleeve(move(mount,dir,.043),dir,.079,large?.0175:.0125,plate)
    b.sleeve(move(mount,dir,.082),dir,.007,large?.018:.013,weld)
    b.sleeve(mount,Z,2*reach+.014,large?.014:.011,bearing)
    for(const s of signs){
      const ear=move(mount,Z,s*reach)
      b.web(ear,X,Y,[[-.023,.036],[-.018,-.010],[0,-.019],[.018,-.010],[.023,.036]],plate)
      cap(b,move(ear,Z,s*.005),v(0,0,s),large?.013:.010)
      if(!large)continue
      const path=[]
      for(let i=0;i<=24;i++){
        const a=i*Math.PI/4
        path.push(move(move(move(mount,Z,s*(.023+.028*i/24)),Y,.018*Math.cos(a)),X,end*.018*Math.sin(a)))
      }
      b.pipe(path,.0035,machined,24)
      b.rod(path[0],move(move(mount,dir,.106),Z,s*.013),.003,bearing,8,true)
      b.rod(path.at(-1),move(ear,Y,.030),.003,bearing,8,true)
    }
  }
}

function undercarriage(b){
  for(const side of signs){
    foldingRail(b,side)
    for(const end of signs)leg(b,end,side)
  }
}

// The venue floor already carries the broad shadow. Resolve only the last
// few centimetres beneath the bent tubes and the four rubber contact patches.
// These stay on the floor when the key's shadow camera follows the athlete.
function floorContact(){
  const positions=[],rgba=[],index=[]
  const half=[.020,.040,.047,.058,.078,.112]
  const across=[...half.map(x=>-x).reverse(),0,...half]
  const stations=[footZ-.13,footZ-.09,footZ-.074,footZ-.064,footZ,
    footZ+.064,footZ+.074,footZ+.09,footZ+.13,hingeZ]
  const along=[...stations.map(z=>-z).reverse(),0,...stations]
  for(const end of signs)for(const [row,z] of along.entries())for(const [column,u] of across.entries()){
    const dist=Math.max(0,Math.abs(u)-.043,Math.abs(Math.abs(z)-footZ)-.072)
    const sole=.43*Math.exp(-dist*dist/.00019)
    const dx=u+end*.011
    const tube=.24*Math.exp(-dx*dx/.0018)*(1-T.MathUtils.smoothstep(Math.abs(z),footZ+.036,hingeZ))
    const i=positions.length/3
    positions.push(end*footX+u,.001-height,z)
    rgba.push(1,1,1,sole+tube*(1-sole))
    if(!row||!column)continue
    const j=i-across.length
    index.push(j-1,i-1,j,j,i-1,i)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgba,4))
  g.setIndex(index)
  g.computeVertexNormals()
  const mat=new T.MeshBasicMaterial({color:0x090c13,vertexColors:true,transparent:true,depthWrite:false})
  const mesh=new T.Mesh(g,mat)
  mesh.name='Contact beneath the floor protectors'
  return mesh
}

function rim(b){
  const r=cornerRadius,steps=b.compact?5:14
  // Seat the near edge just inside the folded skirt. A continuous rubber
  // strip closes the daylight gap between the rail and the pad underside.
  const z=railZ-.003
  for(const end of signs)for(const side of signs){
    const path=[[v(0,-.009,side*z),v(end,0,0)]]
    for(let i=0;i<=steps;i++){
      const a=i*Math.PI/(2*steps),x=Math.sin(a),y=Math.cos(a)
      path.push([v(end*(railX-r+r*x),-.009,side*(z-r+r*y)),v(end*y,0,-side*x)])
    }
    path.push([v(end*railX,-.009,0),v(0,0,-side)])
    b.oval(path,Y,.0325,.0175,zinc,true)
    b.oval(path.map(([p,d])=>[move(p,Y,.022),d]),Y,.021,.005,rubber,true)
  }
}

// The idle springs are tucked under the cover. Model their silhouette
// between the actual anchors and leave the individual windings to the
// working trampoline, where the bed stretches away from the frame.
export function restingFrame(){
  const b=fabrication(true)
  undercarriage(b)
  rim(b)
  const {anchors,corners}=springLayout()
  anchors.forEach(([x,z,u,w],i)=>{
    b.rod(v(x,0,z),v(u,-.024,w),i<corners?.0145:.0195,wire,4,true)
  })
  return {geometry:b.geometry(),material:hardwareMaterial()}
}

function perimeter(coils){
  const b=fabrication()
  rim(b)
  // Read the fixed end of every instance directly, including the eight
  // off-axis corner springs. Only the hooks rotate when the bed deflects.
  const matrix=new T.Matrix4()
  const seat=new T.LatheGeometry([
    new T.Vector2(.005,-.004),new T.Vector2(.011,-.002),new T.Vector2(.011,.013)
  ],8)
  seat.normalizeNormals()
  for(let i=0;i<coils.count;i++){
    coils.getMatrixAt(i,matrix)
    const p=v(.2).applyMatrix4(matrix)
    const d=v().setFromMatrixColumn(matrix,0).setY(0).normalize()
    const inward=d.addScaledVector(Y,.70).normalize()
    b.add(seat.clone(),bearing,p,inward)
  }
  return b.geometry()
}

// Fabricate one extended spring at its approximate in-service length.
// The existing transforms map local [0, .2] onto the two live anchors.
// Halve just the axial dimension here so the installed wire stays round.
function extensionSpring(){
  const b=fabrication()
  const hook=[[.058,.012,0],[.050,.009,.007],[.035,.002,.002],[.019,.006,0],
    [.009,.010,0],[0,.009,0],[-.005,.002,0],[-.002,-.007,0],[.007,-.010,0],[.011,-.006,0]]
  for(const end of [false,true]){
    b.pipe(hook.map(([x,y,z])=>v(end?.4-x:x,y,end?-z:z)),.003,wire,11,false,4)
  }
  // Short steel bar caught in the folded edge of the webbing.
  b.rod(v(0,-.0035,-.014),v(0,-.0035,.014),.003,bearing,8,true)
  const barrel=new T.LatheGeometry([
    new T.Vector2(.0095,.057),new T.Vector2(.0145,.059),
    new T.Vector2(.0145,.341),new T.Vector2(.0095,.343)
  ],10)
  barrel.normalizeNormals()
  b.add(barrel,wire,null,X)
  return b.geometry().scale(.5,1,1)
}

// Resolve the winding's changing normal and the occluded trough between
// wires on its cylindrical envelope. At gameplay distances 44 turns are
// below Nyquist. Integrate them into a satin band before they can shimmer.
const windings=`
  float turns=(coilPoint.x-.029)*(44./.142);
  float phase=turns*6.2831853;
  vec2 radial=coilPoint.yz/max(.0001,length(coilPoint.yz));
  float crest=dot(radial,vec2(cos(phase),sin(phase)));
  float slope=dot(radial,vec2(sin(phase),-cos(phase)));
  float barrel=step(.029,coilPoint.x)*step(coilPoint.x,.171);
  float cycles=fwidth(turns)+.16*length(fwidth(radial));
  float resolved=barrel*(1.-smoothstep(.18,.70,cycles));
  normal=normalize(normal+coilAxis*(.92*slope*resolved));
  float valley=.5-.5*crest;
  hwShade*=1.-.21*barrel-.64*resolved*(valley*valley-.375);
  if(!gl_FrontFacing)hwShade*=.26;
`

// The hall probe cannot see the apparatus. Intersect reflected rays with
// the underside of its padded rim. Widen that footprint with distance and
// roughness, so a blue reflection slides along a tube as the view changes.
const reflection=`
  #ifdef TRAMPED_HALL
    vec3 hwRay=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
    PhysicalMaterial stock=material;
    // Apply the full normal-variance correction to narrow braces that
    // only cover a few pixels. Preserve the finish across broad faces.
    float bend=smoothstep(.038,.21,material.roughness-roughnessFactor);
    stock.roughness=mix(roughnessFactor,material.roughness,.45+.55*bend);
    vec3 room=hallSteel(hwRay,normal,geometryViewDir,stock);
    float travel=max(.0,${TRAMPOLINE.padBase}-hwPoint.y)/max(.05,hwRay.y);
    vec2 hit=abs(hwPoint.xz+travel*hwRay.xz);
    float penumbra=.025+travel*(.036+.38*stock.roughness);
    vec2 edge=hit-vec2(${TRAMPOLINE.endJoint},${TRAMPOLINE.sideLip});
    float inside=smoothstep(-penumbra,penumbra,max(edge.x,edge.y));
    float outside=length(max(vec2(0.),hit-vec2(2.14,1.065)))-.46;
    float cover=inside*(1.-smoothstep(-penumbra,penumbra,outside))*smoothstep(.02,.16,hwRay.y);
    room=mix(room,stock.specularColor*vec3(.021,.045,.097),.86*cover);
    outgoingLight+=room;
  #endif
  float rimShade=smoothstep(-.45,-.018,hwPoint.y);
  float footShade=1.-smoothstep(-${height},${bottom+.122},hwPoint.y);
  outgoingLight*=hwShade*(1.-.32*footShade)*mix(vec3(1.),vec3(.49,.54,.62),rimShade);
`

function hardwareMaterial(coil=false){
  const mat=new T.MeshStandardMaterial({
    name:coil?'Wound spring steel':'Galvanized folding frame',
    vertexColors:true,roughness:.34,metalness:.84,side:coil?T.DoubleSide:T.FrontSide
  })
  mat.customProgramCacheKey=()=>'film-hardware-cover-'+coil
  mat.onBeforeCompile=shader=>{
    const varying=`
      varying vec3 hwPoint;
      varying vec3 hwFinish;
      ${coil?'varying vec3 coilPoint,coilAxis;':''}
    `
    shader.vertexShader='attribute vec3 stockFinish;\n'+varying+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        hwPoint=position;
        hwFinish=stockFinish;
        ${coil?`
          coilPoint=position;
          coilAxis=normalize(mat3(modelViewMatrix)*instanceMatrix[0].xyz);
          hwPoint=(instanceMatrix*vec4(position,1.)).xyz;
        `:''}
      `)
    shader.fragmentShader=varying+shader.fragmentShader
      .replace('#include <metalnessmap_fragment>',`
        #include <metalnessmap_fragment>
        metalnessFactor=hwFinish.y;
        float hwShade=hwFinish.z;
        // Very shallow spangle in the zinc, anchored in apparatus space.
        // The wide mottling survives after the fine grain has filtered away.
        float footprint=length(fwidth(hwPoint));
        float bloom=sin(dot(hwPoint,vec3(96.3,41.2,86.7))+1.76*sin(dot(hwPoint,vec3(83.,106.,-29.))));
        float grain=fract(52.982*fract(dot(floor(hwPoint*320.),vec3(.06711,.005837,.03009))))-.5;
        float finishNoise=bloom*.022*(1.-smoothstep(.009,.028,footprint))
          +grain*.092*(1.-smoothstep(.001,.006,footprint));
        roughnessFactor=hwFinish.x+metalnessFactor*finishNoise;
        diffuseColor.rgb*=1.+finishNoise*metalnessFactor;
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        ${coil?windings:''}
      `)
      .replace('#include <opaque_fragment>',reflection+'\n#include <opaque_fragment>')
    coverShadow(shader,'hwPoint')
  }
  return mat
}

// Install on a fresh desktop trampoline before registering the hall lights.
// Keep the original InstancedMesh: both the JS and native surface paths
// hold it by reference and continue to write exactly the same matrices.
export function dressHardware({supports,suspension}){
  const coils=suspension.children.find(m=>m.isInstancedMesh)
  const rail=suspension.children.find(m=>m.isMesh&&!m.isInstancedMesh)
  const metal=hardwareMaterial()
  const b=fabrication()
  undercarriage(b)
  const legs=new T.Mesh(b.geometry(),metal)
  legs.name='Folding legs, hinges and tension stays'
  legs.castShadow=legs.receiveShadow=true
  const frame=perimeter(coils),spring=extensionSpring()
  const retired=new Set()
  for(const mesh of [...supports.children,rail,coils]){
    retired.add(mesh.geometry)
    retired.add(mesh.material)
  }
  supports.clear().add(legs,floorContact())
  rail.geometry=frame
  rail.material=metal
  coils.geometry=spring
  coils.material=hardwareMaterial(true)
  coils.boundingSphere=coils.boundingBox=null
  for(const resource of retired)resource.dispose()
}
