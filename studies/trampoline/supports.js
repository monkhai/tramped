import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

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

// Dimensions in metres. The upper pivots wrap the underside of the long
// frame rails. The two base ties stop the feet spreading during a landing.
export function createSupports(){
  const root=new T.Group()
  root.name='Folding support frames'
  const tubes=steel('Brushed steel tubes',0xa5a4a0,.39,.72)
  const hardware=steel('Satin zinc fittings',0xccc5b7,.34,.84)
  const washers=steel('Gunmetal washers',0x494543,.48,.16)
  const rubber=new T.MeshStandardMaterial({name:'Non-marking rubber',color:0x363435,roughness:.84})
  const batches=new Map([[tubes,[]],[hardware,[]],[washers,[]],[rubber,[]]])

  function add(geometry,material,center,direction){
    if(direction)geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(Y,direction))
    if(center)geometry.translate(center.x,center.y,center.z)
    if(!geometry.index)geometry.setIndex(Array.from({length:geometry.attributes.position.count},(_,i)=>i))
    batches.get(material).push(geometry)
  }
  function rod(a,b,r,mat=tubes,segments=16){
    const geometry=new T.CylinderGeometry(r,r,a.distanceTo(b),segments)
    add(geometry,mat,a.clone().lerp(b,.5),axis(a,b))
  }
  // Turn a radial profile around the part's own axis. Small rolled edges
  // pick up light along the ends of the collars and the soles of the feet.
  function turn(p,dir,profile,mat,segments=20){
    const shape=profile.map(([h,r])=>new T.Vector2(r,h))
    add(new T.LatheGeometry(shape,segments),mat,p,dir)
  }
  function sleeve(p,dir,length,r,inner,material=hardware){
    const h=length*.5,f=Math.min(.0024,(r-inner)*.55)
    turn(p,dir,[[-h,inner],[-h,r-f],[f-h,r],[h-f,r],[h,r-f],[h,inner]],material)
  }
  function bolt(p,dir,r){
    // Captive hex head, socket, and a dark washer behind it.
    const cap=(h,a,b,len,mat,n)=>add(new T.CylinderGeometry(a,b,len,n),mat,offset(p,dir,h),dir)
    cap(.001,r*1.38,r*1.38,.003, washers,16)
    cap(.0055,r*.95,r,.007,hardware,6)
    cap(.0091,r*.43,r*.43,.0004,washers,6)
  }
  function plate(a,b,r){
    const dx=b.x-a.x,dy=b.y-a.y
    const shape=new T.Shape()
    const l=Math.hypot(dx,dy)
    shape.absarc(0,0,r,Math.PI/2,Math.PI*1.5,false)
    shape.absarc(l,0,r,Math.PI*1.5,Math.PI*2.5,false)
    shape.closePath()
    const geometry=new T.ExtrudeGeometry(shape,{depth:.006,curveSegments:4,
      bevelEnabled:true,bevelSize:.001,bevelThickness:.001,bevelSegments:1})
    geometry.rotateZ(Math.atan2(dy,dx)).translate(a.x,a.y,a.z-.003)
    add(geometry,hardware)
  }
  function pivot(x,side,r){
    const saddle=point(x,-.077,side*1.446)
    const pin=offset(saddle,Y,-.079)
    sleeve(saddle,X,.114,.041,.031)
    rod(offset(pin,Z,-r),offset(pin,Z,r),.018,washers)
    for(const sign of [-1,1]){
      const dir=point(0,0,sign),tab=offset(pin,dir,r)
      plate(offset(saddle,dir,r),tab,.027)
      bolt(offset(tab,dir,.004),dir,.012)
    }
    return pin
  }
  function leg(end,side){
    const floor=point(end*2.14,-1.15,side*1.315)
    const heel=offset(floor,Y,.157)
    const hinge=pivot(end*1.49,side,.041)
    const legAxis=axis(heel,hinge)
    const bent=offset(heel,legAxis,.074)
    const straight=offset(heel,Y,-.055)
    const ankle=offset(floor,Y,.035)
    // A shallow tread break and a rolled rim above the flat rubber foot.
    turn(floor,Y,[[0,0],[0,.078],[.003,.083],[.008,.084],[.015,.084],
      [.017,.082],[.020,.084],[.048,.083],[.055,.080],[.058,.074],
      [.058,.052],[.062,.047],[.062,.039]],rubber,28)
    sleeve(offset(floor,Y,.065),Y,.012,.047,.039,washers)
    rod(ankle,straight,.040,tubes,24)
    const elbow=new T.QuadraticBezierCurve3(straight,heel,bent)
    add(new T.TubeGeometry(elbow,8,.040,24,false),tubes)
    rod(bent,hinge,.040,tubes,24)
    sleeve(offset(hinge,legAxis,-.044),legAxis,.034,.044,.039,tubes)
    // Outboard brace returns from the end of the frame to the lower leg.
    const outboard=pivot(end*2.225,side,.027)
    const weld=heel.clone().lerp(hinge,.217)
    rod(weld,outboard,.025)
    sleeve(offset(weld,axis(weld,outboard),.048),axis(weld,outboard),.010,.027,.024,tubes)
    // The lighter stay locks into two rounded clevis plates on a sleeve.
    const clamp=heel.clone().lerp(hinge,.414)
    const inboard=pivot(end*.986,side,.022)
    const lug=point(clamp.x-end*.069,clamp.y-.047,clamp.z)
    rod(lug,inboard,.017)
    sleeve(clamp,legAxis,.125,.051,.039)
    for(const sign of [-1,1]){
      const dir=point(0,0,sign)
      plate(offset(clamp,dir,.035),offset(lug,dir,.035),.027)
      bolt(offset(clamp,dir,.051),dir,.010)
      bolt(offset(lug,dir,.039),dir,.011)
    }
    rod(offset(lug,Z,-.035),offset(lug,Z,.035),.015,hardware)
    const tie=offset(floor,Y,.119)
    sleeve(offset(tie,Z,-side*.046),Z,.021,.036,.030,tubes)
    return tie
  }

  for(const end of [-1,1])rod(leg(end,-1),leg(end,1),.031,tubes,20)
  // One draw per finish across all four assemblies, including fasteners.
  for(const [mat,parts] of batches){
    const geometry=mergeGeometries(parts)
    const mesh=new T.Mesh(geometry,mat)
    mesh.name=mat.name
    mesh.castShadow=mesh.receiveShadow=true
    root.add(mesh)
  }
  return root
}
