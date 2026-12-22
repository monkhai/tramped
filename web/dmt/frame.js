import * as T from 'three'
import {batch,decal,V} from './materials.js'
import {barHeight,bedWidth,corner,flatHeight} from './course.js'
import {feet,frameWidth,padThickness,front,rear,railZ,railLevel} from './dimensions.js'

const X=new V(1,0,0),Z=new V(0,0,1)
const shift=(p,dir,d)=>p.clone().addScaledVector(dir,d)
const direction=(a,b)=>b.clone().sub(a).normalize()
const padLift=.021

export function createFrame(root,m){
  const {box,rod,tube,add,flush}=batch(root)

  // The covers end in a diagonal cut towards the sheet. Each rail has
  // one short folding flap over the joint, flush with the inclined wing.
  function pad(side,start,stop,cut){
    const r=.006,inner=bedWidth/2+r,outer=frameWidth/2-r
    const a=start+r,b=stop-r
    const points=cut>0?[[a,outer],[a,outer-.145],[a+cut,inner],[b,inner],[b,outer]]:
      [[a,outer],[a,inner],[b+cut,inner],[b,outer-.145],[b,outer]]
    const shape=new T.Shape(points.map(([x,z])=>new T.Vector2(x,-side*z)))
    const g=new T.ExtrudeGeometry(shape,{depth:padThickness-2*r,bevelSize:r,bevelThickness:r,bevelSegments:4})
    g.rotateX(-Math.PI/2).translate(0,railLevel(start)+padLift+r,0)
    // Shear the short cover along the incline without changing the width
    // or projecting the end of the foam beyond the frame.
    const slope=(railLevel(stop)-railLevel(start))/(stop-start)
    g.applyMatrix4(new T.Matrix4().makeShear(slope,0,0,0,0,0).setPosition(0,-slope*start,0))
    add(g,m.pad)
    const edge=x=>new V(x,railLevel(x)+padLift,side*inner)
    const left=edge(start+Math.max(0,cut)),right=edge(stop+Math.min(0,cut))
    const drop=.016
    box((left.x+right.x)/2,(left.y+right.y-drop)/2,left.z,
      left.distanceTo(right),drop+.008,.012,m.pad,.004,Math.atan(slope))
    rod(left,right,.003,m.piping,8)
  }
  function ferrule(center,axis,length,r,finish=m.aluminium){
    rod(shift(center,axis,-length/2),shift(center,axis,length/2),r,finish,16)
  }
  function pivot(p,side){
    const edge=side*railZ
    const cap=new V(p.x,p.y,edge)
    rod(shift(p,Z,-side*.045),cap,.019,m.steel,14)
    ferrule(cap,Z,.048,.022,m.aluminium)
    ferrule(shift(cap,Z,side*.026),Z,.006,.013,m.rubber)
    box(p.x,p.y+.022,edge,.062,.044,.032,m.aluminium,.006)
  }

  // Closed chain sections and the two threaded rods of the turnbuckle.
  function tie(a,b){
    const dir=direction(a,b)
    const center=a.clone().lerp(b,.59)
    const u=shift(center,dir,-.087),v=shift(center,dir,.087)
    function links(start,stop){
      const n=Math.max(2,Math.round(start.distanceTo(stop)/.032))
      const q=new T.Quaternion().setFromUnitVectors(X,dir)
      for(let i=0;i<n;i++){
        const pos=start.clone().lerp(stop,(i+.5)/n)
        const ring=new T.TorusGeometry(.009,.0031,5,12).scale(2.12,1,1)
        add(ring.rotateX(i%2?Math.PI/2:0).applyQuaternion(q).translate(pos.x,pos.y,pos.z),m.aluminium)
      }
    }
    links(a,u)
    links(v,b)
    const normal=new V(-dir.y,dir.x,0).normalize()
    for(const e of [-1,1]){
      const mid=shift(center,normal,.007*e)
      ferrule(mid,dir,.098,.003,m.steel)
      ferrule(shift(center,dir,.047*e),dir,.013,.010)
    }
    rod(u,v,.0035,m.aluminium)
    for(const p of [a,b])ferrule(p,dir,.039,.008)
  }

  // The steel U bends are wider at the hinge than at the floor. Only
  // the outer two feet have a second cross tube and anti-slip shoes.
  function leg(side,{x,z,pivotX,center}){
    const at=(u,y,w)=>new V(u,y,side*w)
    const pin=at(pivotX,railLevel(pivotX)-.055,.859)
    // Bend smoothly out of the straight crossbar. The tube stays in
    // the tilted plane of this U from the shoe all the way to the pin.
    const bottom=center?.04:.078
    const turn=z-(center?.092:.162)
    function bend(angle){
      const t=1-Math.cos(angle)
      return at(x+(pivotX-x)*t,bottom+(pin.y-bottom)*t,turn+(.859-turn)*Math.sin(angle))
    }
    const points=[at(x,bottom,0)]
    for(let i=0;i<=10;i++)points.push(bend(i*Math.PI/20))
    tube(points,.029,m.aluminium,40,16)
    pivot(pin,side)
    if(center){
      box(x,.013,side*z,.105,.026,.09,m.aluminium,.006)
    }else{
      const shoe=at(x,.014,z)
      box(shoe.x,.005,shoe.z,.152,.01,.075,m.rubber,.003)
      box(shoe.x,.014,shoe.z,.153,.008,.076,m.aluminium,.003)
      const axle=at(x,.035,0)
      rod(axle,at(x,.035,z+.045),.018,m.aluminium,16)
      ferrule(at(x,.035,z+.046),Z,.006,.016,m.rubber)
      for(const dx of [-.052,.052])box(x+dx,.02,shoe.z,.011,.004,.012,m.steel,.002)
    }
    return {knee:bend(.8),anchor:bend(1.06)}
  }

  for(const side of [-1,1]){
    const at=(x,y,z=railZ)=>new V(x,y,z*side)
    const rail=x=>at(x,railLevel(x)-.003)
    pad(side,front,corner-.002,.155)
    pad(side,corner+.002,rear,-.176)
    box(corner+.094,flatHeight+.041,side*.705,.201,.039,.49,m.pad,.005)
    // Flat-oval perimeter tubes and the lower braced side rail.
    for(const [a,b] of [[front+.004,corner],[corner,rear-.04]]){
      const g=rod(rail(a),rail(b),.0175,m.aluminium,16)
      g.translate(0,0,-side*railZ).scale(1,1,.0325/.0175).translate(0,0,side*railZ)
    }
    ferrule(rail(front+.004),X,.006,.016,m.rubber)
    box(rear-.025,flatHeight+.012,side*.894,.05,.071,.112,m.pad,.006)
    const brace=at(corner+.20,.599)
    const far=at(2.67,.599)
    rod(brace,far,.0175,m.aluminium,16)
    rod(far,at(rear-.12,.677),.0175,m.aluminium,16)
    ferrule(brace,X,.008,.0175,m.rubber)
    box(corner+.055,.682,side*railZ,.20,.052,.047,m.aluminium,.013)
    for(const x of [corner+.02,corner+.117])ferrule(at(x,.681,.943),Z,.01,.008,m.steel)
    const [low,mid,high]=feet.map(foot=>leg(side,foot))
    tie(low.knee,at(.65,railLevel(.65)-.021))
    tie(mid.anchor,at(1.73,.589))
    tie(high.anchor,at(2.29,.589))
    tie(high.anchor,at(2.95,.644))
    for(const [a,b] of [[at(front+.015,railLevel(front)-.018),low.knee],
                        [at(corner-.072,flatHeight-.033),mid.anchor]]){
      for(const dz of [-.008,.008])rod(shift(a,Z,dz),shift(b,Z,dz),.0057,m.cord,8)
    }
    // The short plates are welded between the parallel rails.
    for(const [x,len] of [[1.683,.137],[1.998,.13],[2.274,.193]]){
      box(x,.647,side*railZ,len,.077,.007,m.aluminium,.003)
      box(x,.647,side*(railZ+.004),len-.01,.061,.002,m.steel)
      for(const u of [-1,1])ferrule(at(x+u*(len/2-.009),.647,railZ+.006),Z,.004,.004)
    }
  }
  // Protective sleeves wrap the low crossbars, with the leading cover
  // pitched towards the run-up. Its crown meets the solver's pad height.
  for(const {x,cover,tilt,center} of feet){
    const w=.092,d=center?.086:.103
    const crown=Math.abs(Math.sin(tilt))*w/2+Math.cos(tilt)*d/2
    box(x,center?d/2:barHeight-crown,0,w,d,cover,m.pad,.012,tilt)
  }
  decal(root,m.label,.355,.088,2.16,flatHeight+padLift+padThickness+.001,.705)
  flush()
}
