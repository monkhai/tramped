import {MathUtils} from 'three'
import {hands} from './hands.js'
import {fitSinglet} from './singlet.js'
import {armVolumes} from './muscles.js'
import {skinSurface} from './skin.js'

const {smoothstep:s}=MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// The deltoid slides over the raised humerus. Relax only the attachment
// rings after skinning so they bridge the moving shoulder and fixed collar.
function shoulderBlend(geometry,bind){
  const {bindPoint:b,position:p}=geometry.attributes
  const edges=geometry.index.array,hood=new Map()
  for(let i=0;i<b.count;i++){
    const h=b.getY(i),z=Math.abs(b.getZ(i))
    const edge=s(z,.092,.164)*s(h,.313,.418)*(1-s(h,.548,.608))
    const belly=bell(h-.324,.067)*s(b.getW(i),.36,.96)*s(b.getX(i),.007,.052)
    const influence=Math.max(edge,.74*belly)
    if(influence>.01)hood.set(i,{at:3*i,amount:.43*influence,n:new Set()})
  }
  for(let k=0;k<edges.length;k+=3)for(let j=0;j<3;j++){
    const slot=hood.get(edges[k+j])
    if(slot)slot.n.add(3*edges[k+(j+1)%3])
  }
  const rings=Array.from(hood.values(),r=>({...r,n:Array.from(r.n)}))
  if(bind)bind.rings=rings
  const temp=new Float32Array(rings.length*3)
  return ()=>{
    const a=p.array
    for(let pass=0;pass<5;pass++){
      let i=0
      for(const {at,amount,n} of rings){
        let x=0,y=0,z=0
        for(const k of n){x+=a[k];y+=a[k+1];z+=a[k+2]}
        const d=amount/n.length
        temp[i++]=a[at]*(1-amount)+x*d
        temp[i++]=a[at+1]*(1-amount)+y*d
        temp[i++]=a[at+2]*(1-amount)+z*d
      }
      i=0
      for(const {at} of rings){a[at]=temp[i++];a[at+1]=temp[i++];a[at+2]=temp[i++]}
    }
  }
}

// Soft tissue follows the skinned HM08 surface. Fixed grooves and
// insertions are specified in its rest coordinates. Contraction moves
// along the rotated upper arm, independent of the viewing direction.
export function fitUpper(mesh,joints,sides,state,bind){
  mesh.material.userData.surface=skinSurface
  const {bindPoint:b,color:c,position:p}=mesh.geometry.attributes
  const grip=hands(mesh,sides,state,bind)
  const soften=shoulderBlend(mesh.geometry,bind)
  const muscle=[],forearm=[],raised=[],elevation=[]
  for(let i=0;i<b.count;i++){
    const x=b.getX(i),h=b.getY(i),z=b.getZ(i),u=b.getW(i)
    const az=Math.abs(z),side=z<0?-1:1
    // Keep the singlet inside the rolled waistband as the pelvis tips.
    const shirt=(1-s(h,.112,.186))*(1-s(u,0,.15))
    let dx=-x*shirt*.105,dz=-az*shirt*.07,dy=0,tint=1
    if(u>.015&&h>-.024){
      const arm=s(u,.06,.85),lateral=s(az,.148,.217)
      // In an overhead reach the radius turns across the ulna. The
      // skinning weights carry the wrist rotation too far up the forearm,
      // leaving a lump to one side of the elbow. Keep the muscle bellies
      // centred on the elbow and taper the correction toward each end.
      if(h<.41){
        const gain=arm*s(h,-.024,.048)*(1-s(h,.29,.41))
        const align=.007*bell(h-.269,.089)-.0106*bell(h-.137,.078)-.0034*bell(h-.206,.024)
        const taper=.174*bell(h-.206,.058)+.07*bell(h-.137,.062)-.041*bell(h-.31,.048)
        raised.push({i:3*i,key:side>0?0:1,shift:side*align*gain,taper:taper*gain})
      }
      if(h>.254&&h<.534){
        // In full shoulder flexion the long head of the triceps
        // stretches around the humerus. Fill the upper arm on both
        // sides of the groove that leads into the elbow.
        const weight=arm*s(h,.254,.30)*(1-s(h,.472,.534))
        const outer=bell(h-.394,.089)*s(az,.153,.227)
        const rim=bell(h-.373,.085)*s(.193-az,-.01,.04)
        const inner=bell(h-.328,.066)*s(x,.001,.048)
        const trail=bell(x+.004,.013)*bell(h-.383,.098)
        const depth=weight*(.0061*inner-.0042*trail+.0028*outer)
        const breadth=side*weight*(.0027*outer-.004*rim)
        elevation.push({i:3*i,depth,breadth})
      }
      const cap=bell(h-.478,.083),outside=bell(x-.004,.074)
      const anterior=s(x,.005,.07),posterior=s(-x,.018,.075)
      const belly=bell(h-.352,.062),tendon=bell(h-.254,.039)
      const heads=bell(h-.393+.37*x,.018)*s(az,.178,.212)
      const cleft=bell(x+.014+.14*(h-.341),.015)*lateral*bell(h-.329,.067)
      const braid=bell(h-.158,.089)*lateral
      const bundle=bell(x+.018+.27*(h-.169),.019)
      const distal=s(h,.008,.071)
      // The flexors fill out on the outside of a held tuck. Leave the
      // inside resting against the cloth, at its fitted clearance.
      const tension=arm*s(h,-.030,.036)*(1-s(h,.17,.269))*s(az,.149,.179)
      if(tension>.001){
        forearm.push({i:3*i,key:side>0?0:1,x:.236*(x+.008)*tension,z:.22*side*(az-.183)*tension})
      }
      const tip=bell(h-.474,.043)*s(x,.048,.093)
      const insertion=bell(h-.402-.35*x,.041)*bell(x-.006,.052)
      // The anterior head runs diagonally into the upper third of
      // the humerus. A horizontal ledge here catches a false shadow
      // across the entire arm when the elbow rises in a tight tuck.
      const frontHead=bell(h-.417-.247*x,.047)*anterior
      const brachialis=bell(h-.332,.053)*bell(x-.023,.022)
      dx+=arm*(.0064*belly*anterior-.0052*posterior*bell(h-.363,.068)
        -.018*tip+.0059*frontHead+.0031*anterior*braid-.0018*tendon*anterior+
        .0083*cap*(anterior-.64*posterior)+.0068*posterior*bell(h-.405,.088))
      dy+=.017*cap*lateral*s(h,.423,.539)
      dz+=arm*(.0114*cap*lateral+.0066*belly*lateral+.0008*heads-.0031*cleft
        +.0049*braid*bundle-.001*tendon*lateral+.004*outside*cap*lateral
        +(.0071*insertion+.0034*brachialis)*lateral)
      tint+=arm*(.013*cap*outside+.017*heads-.105*cleft-.063*tendon*anterior
        +.045*braid*bundle+.028*belly*anterior-.041*posterior*braid*distal)
      const lift=arm*anterior*belly
      if(lift>.0001||cap*lateral>.0001){
        const key=side>0?0:1
        muscle.push({i:i*3,key,lift:lift*.011,
          width:side*arm*lateral*(.0031*belly-.0023*cap),
          round:arm*anterior*cap*.002})
      }
    }
    // Continuous transition across the traps instead of the dark cut
    // produced by two cylinders intersecting under the jaw.
    if(h>.525&&az<.12){
      const bridge=s(h,.535,.602)*(1-s(h,.628,.702))
      const nape=s(-x,.004,.055)
      const cord=bell(x-.041+(h-.571)*.64,.011)
      const hollow=bell(az-.019,.008)*bell(h-.562,.018)
      const neck=bridge*s(az,.016,.053)
      dx-=.004*bridge*nape+.002*hollow
      dz+=neck*(-.0066+.0038*cord)
      tint+=bridge*(.112+.10*cord)-.10*hollow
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
  const jersey=fitSinglet(mesh,joints,state,bind)
  const contract=armVolumes(mesh.geometry,sides,state,bind)
  if(bind)Object.assign(bind,{muscle,forearm,raised,elevation})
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
    if(state.grab>0)for(const {i,key,x,z} of forearm){
      const m=sides[key].elbow.matrixWorld.elements
      a[i]+=(x*m[0]+z*m[8])*state.grab
      a[i+1]+=(x*m[1]+z*m[9])*state.grab
      a[i+2]+=(x*m[2]+z*m[10])*state.grab
    }
    contract()
    jersey()
    soften()
    if(state.reach>0){
      const m=joints.chest.matrixWorld.elements
      for(const {i,depth,breadth} of elevation){
        const x=depth*state.reach,z=breadth*state.reach
        a[i]+=x*m[0]+z*m[8];a[i+1]+=x*m[1]+z*m[9];a[i+2]+=x*m[2]+z*m[10]
      }
      for(const {i,key,shift,taper} of raised){
        const e=sides[key].elbow.matrixWorld.elements
        const lateral=(a[i]-e[12])*m[8]+(a[i+1]-e[13])*m[9]+(a[i+2]-e[14])*m[10]
        const dz=(shift-taper*lateral)*state.reach
        a[i]+=dz*m[8];a[i+1]+=dz*m[9];a[i+2]+=dz*m[10]
      }
    }
    grip()
  }
}
