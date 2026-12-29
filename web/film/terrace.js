import {MathUtils,Vector3} from 'three'

const {lerp,smoothstep}=MathUtils
// scripts/venue/bake.py uses (x, -z, y) in floor metres.
const eye=new Vector3(1.8,3.85,11)
const end=29.4,back=17.5

// [mesh row from the floor, height, horizontal run] from competition.py.
// One row on each tread nose keeps triangles from cutting across a landing.
export const terraceRows=40
const permanent=[[0,0,0],[2,.62,0],[12,4.07,8.2],[20,7.48,8.25],[31,12.056,17.05]]
const portable=[[0,0,0],[2,.48,0],[8,2.31,4.92],[9,2.58,4.92],[12,3.58,4.92],[31,11,4.92]]

function bank(dx,dz,r,curtain){
  const x=Math.abs(dx),z=-dz
  const a=end-Math.sign(dx)*eye.x,b=back+eye.z
  const side=x>0?(a+r)/x:Infinity,rear=z>0?(b+r)/z:Infinity
  if(curtain)return Math.min(side,rear)
  if(z*side<=b)return side
  if(x*rear<=a)return rear
  // Between the straight banks, intersect the quarter circle of radius r
  // about (a,b) in the horizontal plane. The farther root is on the fan.
  const lengthSq=x*x+z*z,cross=x*b-z*a
  return (x*a+z*b+Math.sqrt(Math.max(0,lengthSq*r*r-cross*cross)))/lengthSq
}

function stage(dx,dz,h,t){
  // The middle drops hang forward of the two wings. Intersect the two
  // side returns too, so both charts give the same depth on a corner ray.
  const forward=Math.max(.001,-dz)
  const centre=Math.abs(eye.x+dx*(eye.z+20.31)/forward)
  const cloth=lerp(20.31,23.37,smoothstep(centre,9.15,12.65))
  const side=(35.33-Math.sign(dx)*eye.x)/Math.max(.001,Math.abs(dx))
  const drop=lerp(1,Math.min(side,(eye.z+cloth)/forward),Math.min(1,h/.94))
  // Put the last change of depth behind the back of the top row. Above
  // that, the pleats stay plumb when tracking down the runway.
  if(h>=2.9)return drop

  // Six portable rows flank the stage. Their backs reach 2.58 m.
  // Leave the centre, the open corners and the ends of the three side
  // bays free of seating. Feather the ends over several mesh columns.
  const x=Math.abs(eye.x+t*dx),z=-eye.z-t*dz
  const span=smoothstep(x,10.2,17.4)*smoothstep(z,-9.7,-5.7)
  // Allow one bay for the change of depth. A tighter turn folds the
  // return over itself when looking along it from the runway start.
  const corner=smoothstep(Math.min(x-end,z-back),-4.2,4.2)
  const seats=span*(1-corner)*(1-smoothstep(h,2.31,2.9))
  return lerp(drop,t,seats)
}

export function terraceProjection(room,curtain){
  // All top edges share one scale with the two triangles of the vault.
  const ceiling=curtain?(14.45-eye.y)/(room.top-eye.y):1+17/(room.rear+eye.z)
  const profile=curtain?portable:permanent
  const [last,,run]=profile[profile.length-1]
  const levels=[...profile,[terraceRows,eye.y+ceiling*(room.top-eye.y),run]]
  const rows=[]
  for(let i=1;i<levels.length;i++){
    const [start,h,r]=levels[i-1],[stop,height,radius]=levels[i]
    for(let j=start+1;j<=stop;j++){
      const f=(j-start)/(stop-start)
      rows[j]={y:lerp(h,height,f),radius:lerp(r,radius,f),blend:smoothstep(j,last,terraceRows)}
    }
  }
  return point=>{
    const row=Math.round(point.y/room.top*terraceRows)
    if(!row)return 0
    if(row===terraceRows){
      point.lerp(eye,1-ceiling)
      return 1
    }
    const {y,radius,blend}=rows[row]
    const dx=point.x-eye.x,dz=point.z-eye.z
    const depth=bank(dx,dz,radius,curtain)
    const t=lerp(curtain?stage(dx,dz,y,depth):depth,ceiling,blend)
    point.lerp(eye,1-t)
    point.y=y
    // Recover the elevation on the original off-axis image plane.
    return (eye.y+(y-eye.y)/t)/room.top
  }
}
