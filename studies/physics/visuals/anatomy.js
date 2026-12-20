import {MathUtils} from 'three'
import {hands} from './hands.js'

const {smoothstep:s}=MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// Soft tissue follows the skinned HM08 surface. Fixed grooves and
// insertions are specified in its rest coordinates. Contraction moves
// along the rotated upper arm, independent of the viewing direction.
export function fitUpper(mesh,joints,sides,state){
  const {bindPoint:b,color:c,position:p}=mesh.geometry.attributes
  const grip=hands(mesh,sides,state)
  const muscle=[]
  for(let i=0;i<b.count;i++){
    const x=b.getX(i),h=b.getY(i),z=b.getZ(i),u=b.getW(i)
    const az=Math.abs(z),side=z<0?-1:1
    // Keep the singlet inside the rolled waistband as the pelvis tips.
    const shirt=(1-s(h,.112,.186))*(1-s(u,0,.15))
    let dx=-x*shirt*.105,dz=-az*shirt*.07,dy=0,tint=1
    if(u>.015&&h>-.024){
      const arm=s(u,.06,.85),lateral=s(az,.148,.217)
      const cap=bell(h-.486,.062),outside=bell(x-.004,.058)
      const anterior=s(x,.005,.07),posterior=s(-x,.018,.075)
      const belly=bell(h-.352,.062),tendon=bell(h-.254,.039)
      const heads=bell(h-.393+.37*x,.018)*s(az,.178,.212)
      const cleft=bell(x+.014+.14*(h-.341),.015)*lateral*bell(h-.329,.067)
      const braid=bell(h-.158,.089)*lateral
      const bundle=bell(x+.018+.27*(h-.169),.019)
      const distal=s(h,.008,.071)
      const tip=bell(h-.465,.032)*s(x,.068,.092)
      dx+=arm*(.0041*belly*anterior-.0035*posterior*bell(h-.37,.072)
        -.0047*tip+.0018*anterior*braid-.0018*tendon*anterior)
      dy+=.0048*cap*lateral*s(h,.466,.551)
      dz+=arm*(.0145*cap*lateral+.0061*belly*lateral-.0042*heads-.0029*cleft
        +.0039*braid*bundle-.002*tendon*lateral+.0028*outside*cap*lateral)
      tint+=arm*(.064*cap*outside-.092*heads-.083*cleft-.051*tendon*anterior
        +.045*braid*bundle+.028*belly*anterior-.041*posterior*braid*distal)
      const lift=arm*anterior*belly
      if(lift>.0001||cap*lateral>.0001){
        const key=side>0?0:1
        muscle.push({i:i*3,key,lift:lift*.012,
          width:side*arm*lateral*(.0062*belly+.004*cap),
          round:arm*anterior*cap*.006})
      }
    }
    // Continuous transition across the traps instead of the dark cut
    // produced by two cylinders intersecting under the jaw.
    if(h>.525&&az<.12){
      const bridge=s(h,.535,.602)*(1-s(h,.628,.702))
      const nape=s(-x,.004,.055)
      const cord=bell(x-.025-(h-.605)*.43,.012)
      dx-=.009*bridge*nape
      dz+=.0047*bridge*s(az,.022,.051)*(1+.48*cord)
      tint+=bridge*(.078+.051*cord)
    }
    const back=(1-s(u,.014,.49))*s(-x,.019,.093)
    if(back){
      const ridge=bell(az-.056,.038),spine=bell(az,.016)
      const lat=bell(h-.338,.166)
      dx-=back*lat*(.0044*ridge-.003*spine)
      tint+=back*lat*(.031*ridge-.092*spine)
    }
    b.setXYZ(i,x+dx,h+dy,z+side*dz)
    c.setXYZ(i,c.getX(i)*tint,c.getY(i)*tint,c.getZ(i)*tint)
  }
  const flex=[0,0]
  return ()=>{
    const a=p.array
    for(let i=0;i<2;i++)flex[i]=s(sides[i].elbow.rotation.z,.22,1.91)
    if(flex[0]||flex[1]){
      for(const {i,key,lift,width,round} of muscle){
        const m=sides[key].shoulder.matrixWorld.elements
        const x=(lift-round)*flex[key],z=width*flex[key]
        a[i]+=x*m[0]+z*m[8]
        a[i+1]+=x*m[1]+z*m[9]
        a[i+2]+=x*m[2]+z*m[10]
      }
    }
    grip()
  }
}
