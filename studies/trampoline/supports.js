import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {TRAMPOLINE} from './dimensions.js'

const point=(x,y,z)=>new T.Vector3(x,y,z)
const X=point(1,0,0),Y=point(0,1,0),Z=point(0,0,1)
const offset=(p,d,k)=>p.clone().addScaledVector(d,k)
const axis=(a,b)=>b.clone().sub(a).normalize()

// A diffuse floor, a dark horizon and two rows of windows reflected in
// satin steel. Use the reflected *world* ray so the streaks travel around
// the tubes as the camera moves. No room texture or scene environment needed.
function steel(name,color,roughness,polish){
  const mat=new T.MeshStandardMaterial({name,color,metalness:.66,roughness})
  mat.customProgramCacheKey=()=>'folding-frame-'+polish
  mat.onBeforeCompile=shader=>{
    const field='varying vec3 framePoint;\n'
    shader.vertexShader=field+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nframePoint=position;')
    shader.fragmentShader=field+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
      #ifdef TRAMPED_HALL
      vec3 room=hallSteel(ray,normal,geometryViewDir,material);
      #else
      float elevation=ray.y;
      float wall=smoothstep(-.35,.02,elevation);
      vec3 room=mix(vec3(.211,.182,.154),vec3(.031,.039,.055),wall);
      float windowBand=smoothstep(.04,.30,elevation)*(1.-smoothstep(.45,.77,elevation));
      float pane=.58+.42*smoothstep(.42,.91,max(abs(ray.z),abs(ray.x)));
      room+=vec3(.54,.59,.645)*windowBand*pane;
      room+=vec3(.12,.108,.084)*smoothstep(.64,1.,elevation);
      room+=vec3(.23,.21,.18)*exp(-pow(abs(elevation+.26)/.091,2.));
      // Lateral highlights remain visible on the upright diagonal stays.
      float mullion=dot(ray.xz,vec2(.854,.521));
      room+=vec3(.148,.167,.185)*exp(-pow(abs(abs(mullion)-.44)/.189,2.));
      #endif
      float grain=fract(52.982*fract(dot(floor(framePoint*1480.),vec3(.06711,.005837,.03009))))-.5;
      float brush=1.+grain*.087*(1.-smoothstep(.002,.009,length(fwidth(framePoint))));
      float shade=(1.-.53*smoothstep(-.33,-.079,framePoint.y))*
                  (.75+.25*smoothstep(-1.12,-.94,framePoint.y));
      outgoingLight=(outgoingLight+room*${polish.toFixed(2)})*brush*shade;
      #include <opaque_fragment>
    `)
  }
  return mat
}

// Two nested, bent tubes make up each folding leg. Keep the metal, zinc
// fittings, floor protectors and blue locking sleeves in four draw calls.
export function createSupports(){
  const root=new T.Group()
  root.name='Folding support frames'
  const tubes=steel('Galvanized tubes',0xc1cad2,.38,.84)
  const hardware=steel('Satin zinc fittings',0xd5dbdf,.34,.91)
  const rubber=new T.MeshStandardMaterial({name:'Floor protectors and plugs',color:0x303944,roughness:.84})
  const blue=new T.MeshStandardMaterial({name:'Locking sleeves',color:0x1452aa,roughness:.38})
  const batches=new Map([[tubes,[]],[hardware,[]],[rubber,[]],[blue,[]]])
  const {height,footX,footZ,hingeX,hingeZ,railX,railZ}=TRAMPOLINE
  const pivotY=-.049,barY=pivotY-.038

  function add(geometry,material,center,direction){
    if(direction)geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(Y,direction))
    if(center)geometry.translate(center.x,center.y,center.z)
    if(!geometry.index)geometry.setIndex(Array.from({length:geometry.attributes.position.count},(_,i)=>i))
    batches.get(material).push(geometry)
  }
  function rod(a,b,r,mat=tubes,segments=12){
    const geometry=new T.CylinderGeometry(r,r,a.distanceTo(b),segments)
    add(geometry,mat,a.clone().lerp(b,.5),axis(a,b))
  }
  function sleeve(p,dir,length,r,mat=hardware){
    rod(offset(p,dir,-length/2),offset(p,dir,length/2),r,mat,20)
  }
  function block(center,w,h,d,material){
    add(new T.BoxGeometry(w,h,d),material,center)
  }
  function link(center,dir){
    const ring=new T.TorusGeometry(.009,.0026,5,14).scale(1,1.8,1)
    add(ring,hardware,center,dir)
  }
  function tie(end,side,hinge,corner){
    const a=point(end*.462,barY-.016,side*railZ)
    const b=hinge.clone().lerp(corner,.38)
    const dir=axis(a,b)
    const at=t=>a.clone().lerp(b,t)
    rod(a,b,.0035,hardware,8)
    for(const t of [.018,.108,.32,.37,.88,.94,.985])link(at(t),dir)
    for(const t of [.14,.30,.41,.84])sleeve(at(t),dir,.028,.0075)
    for(const sign of [-1,1]){
      const shift=point(-dir.y,dir.x,0).multiplyScalar(.008*sign)
      rod(at(.14).add(shift),at(.30).add(shift),.003,hardware,8)
    }
  }

  // A straight side, a rolled corner and a cross tube form half a U.
  function bend(top,corner,base,r,turn){
    const u=offset(corner,axis(corner,top),turn)
    const v=offset(corner,axis(corner,base),turn)
    rod(top,u,r)
    add(new T.TubeGeometry(new T.QuadraticBezierCurve3(u,corner,v),12,r,14,false),tubes)
    rod(v,base,r)
  }
  function gusset(end,side,bottom){
    // The lock socket is welded to the plate between the two tubes.
    const shape=new T.Shape()
    shape.moveTo(.975,0)
    shape.lineTo(1.036,.105)
    shape.lineTo(1.173,.173)
    shape.lineTo(1.271,.078)
    shape.lineTo(1.313,0)
    shape.lineTo(1.19,0)
    shape.lineTo(1.126,.067)
    shape.lineTo(1.064,.067)
    shape.lineTo(1.026,0)
    shape.closePath()
    const plate=new T.ExtrudeGeometry(shape,{depth:.008,bevelEnabled:false})
    plate.rotateY(-side*Math.PI/2)
    const vertices=plate.attributes.position
    for(let i=0;i<vertices.count;i++){
      vertices.setX(i,vertices.getX(i)-end*vertices.getY(i)*.66)
    }
    plate.computeVertexNormals()
    add(plate,hardware,point(end*footX,bottom,0))
  }
  function foot(end,side){
    const at=(x,y,z)=>point(end*x,y,side*z)
    const bottom=-height+.04
    const hinge=at(hingeX,pivotY,hingeZ)
    const corner=at(footX,bottom,hingeZ)
    bend(hinge,corner,at(footX,bottom,0),.025,.17)
    const braceTop=corner.clone().lerp(hinge,.64)
    const braceBase=at(footX-.081,bottom+.123,0)
    bend(braceTop,at(footX-.081,braceBase.y,1.155),braceBase,.021,.126)
    const sole=at(footX,-height+.0075,footZ)
    block(sole,.055,.015,.104,rubber)
    block(offset(sole,Y,.009),.054,.005,.10,hardware)
    rod(at(footX,bottom,.84),at(footX-.081,braceBase.y,.805),.014,hardware)
    gusset(end,side,bottom)
    // Forked end brace and its blue quick-lock collar.
    const pin=at(footX-.05,bottom+.072,footZ)
    const outer=at(railX,-.043,.87),inner=at(railX,-.043,.29)
    const dir=axis(pin,outer)
    rod(at(footX,bottom,footZ),pin,.019,hardware)
    sleeve(pin,Z,.067,.014)
    rod(pin,outer,.0135)
    const fork=offset(pin,dir,.15)
    rod(fork,inner,.008)
    sleeve(offset(pin,dir,.067),dir,.093,.020,blue)
    sleeve(offset(pin,dir,.125),dir,.029,.022)
    sleeve(offset(outer,dir,-.054),dir,.10,.0175)
    for(const mount of [outer,inner])sleeve(mount,Z,.054,.019)
    // The hinge pin sits between the two rails of the centre section.
    const pivot=at(hingeX,hinge.y,railZ)
    rod(at(hingeX,hinge.y,hingeZ-.04),at(hingeX,hinge.y,railZ+.027),.03,hardware,24)
    sleeve(at(hingeX,hinge.y,railZ+.028),Z,.004,.0175,rubber)
    block(offset(pivot,Y,.021),.063,.033,.044,hardware)
    block(offset(pivot,Y,-.018),.048,.029,.034,hardware)
    tie(end,side,hinge,corner)
  }
  for(const side of [-1,1]){
    const centre=point(0,barY,railZ*side)
    rod(offset(centre,X,-.99),offset(centre,X,.99),.0175)
    for(const end of [-1,1])sleeve(offset(centre,X,end*.991),X,.008,.0175,rubber)
    sleeve(offset(centre,Y,pivotY-barY),Z,.059,.028)
    sleeve(point(0,pivotY,(railZ+.03)*side),Z,.003,.0175,rubber)
    for(const end of [-1,1])foot(end,side)
  }
  for(const [mat,parts] of batches){
    const mesh=new T.Mesh(mergeGeometries(parts),mat)
    mesh.name=mat.name
    mesh.castShadow=mesh.receiveShadow=true
    root.add(mesh)
  }
  return root
}
