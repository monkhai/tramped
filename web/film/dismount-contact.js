import {Euler,Matrix4,Vector3} from 'three'
import {bed,smooth} from '../dmt/course.js'

// On the flat bed the solver follows the lowest point of the rolled
// sole. The next spring node may stand above the heel. Limit the drawn
// webbing under both socks without moving the plant or the gymnast.
export function dismountContact(g,rig,center){
  if(g.phase!=='bed'||g.leg!=='Dismount'||!(g.depth>0))return null

  // The posed ankle matrices are still in the measuring frame. Carry
  // their midpoint through the same rotation as arena.js, including
  // a quarter turn, before the renderer recentres the rig.
  const near=rig.sides[0].ankle.matrixWorld,far=rig.sides[1].ankle.matrixWorld
  const mid=new Vector3().setFromMatrixPosition(near)
    .lerp(new Vector3().setFromMatrixPosition(far),.5).sub(center)
  const rotation=new Matrix4().makeRotationFromEuler(new Euler(0,g.yaw,g.angle,'ZYX'))
  const m=rotation.multiply(near.clone().setPosition(mid)).elements
  // Release the cloth as the foot points or the load comes off.
  const weight=smooth((m[5]-.87)/.10)*smooth(g.depth/.20)
  if(!weight)return null

  // The flat knit in pose/trousers.js spans -27 to 177 mm and sits
  // 72 mm below the ankle. Allow half a millimetre for mesh interpolation.
  const cx=g.x+m[12]+.075*m[0]-.0725*m[4]
  const cy=g.airY+m[13]+.075*m[1]-.0725*m[5]
  const cz=m[14]+.075*m[2]-.0725*m[6]
  const length=Math.hypot(m[0],m[2]),tx=m[0]/length,tz=m[2]/length
  const slopeX=-m[4]/m[5],slopeZ=-m[6]/m[5]
  const low=bed(g.plant)-g.depth-.0008
  return {limit(raw,x,z){
    const dx=x-cx,dz=z*(1-.10*Math.abs(raw))-cz
    if(Math.abs(dx)>.33||Math.abs(dz)>.33)return raw
    // Include the triangles bracketing the heel and ball. Round the
    // four corners into a loose return over the next 12 cm of cloth.
    const along=Math.max(0,Math.abs(tx*dx+tz*dz)-.129)
    const across=Math.max(0,Math.abs(tx*dz-tz*dx)-.080)
    const r2=along*along+across*across
    if(r2>=.12*.12)return raw
    const cap=Math.max(low,cy+slopeX*dx+slopeZ*dz)+3.6*r2-bed(x)
    const excess=raw-cap
    if(excess<=0)return raw
    return raw-excess*weight*(1-smooth(Math.sqrt(r2)/.12))*smooth(excess/.001)
  }}
}
