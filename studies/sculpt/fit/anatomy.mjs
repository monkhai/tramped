// Shape internal contours that an outline fit cannot see. The coordinates
// are on the original fitted HM08 mesh in metres. Use the front and profile
// paintings for these adjustments. Keep the diagonals for the second fit.
import {MathUtils} from 'three'
const {smoothstep:s}=MathUtils
const bell=(x,r)=>Math.exp(-(x*x)/(r*r))

function upper(p,j,b,i,name){
  const x=p[j],y=p[j+1],z=p[j+2],a=Math.abs(z),side=Math.sign(z)
  const h=b.getY(i),limb=b.getW(i),lateral=Math.abs(b.getZ(i))
  const arm=s(limb,.02,.82)
  const chest=(1-arm)*s(h,.175,.33)*(1-s(h,.53,.61))
  let dx=0,dy=0,dz=0

  if(name==='tuck'){
    // Round the rib cage into the hollow above the thighs. Continue the
    // nape into the bowed head. Keep the waistband buried at the seat.
    dx+=chest*(.025*bell(y-.37,.152)+.006)
    const nape=(1-arm)*s(h,.47,.63)
    dy-=nape*.013
    dx-=nape*.010
    // The painted deltoid is down and forward. Its lower boundary slopes
    // into the biceps. Take out the horizontal shelf between muscle heads.
    const cap=bell(h-.463,.093)
    const belly=bell(h-.344,.069)
    const elbow=bell(h-.224,.056)
    const wrist=bell(h-.009,.073)
    dx+=arm*(.005*cap+.006*elbow-.005*belly)
    dy+=arm*(-.014*cap+.004*elbow+.003*wrist+.004*bell(h-.112,.068))
    dz-=arm*(.013*bell(h-.373,.200)+.005*elbow)*s(a,.148,.272)
    // Preserve contact on the inside of the forearm, slim the lower edge
    // and carry a small ridge from the outside of the elbow down the radius.
    const fore=s(h,-.047,.027)*(1-s(h,.19,.247))
    const height=y-(.191-.15*h)
    dy+=arm*(.18*wrist*height-.079*fore*height)
    dz+=arm*(fore*bell(height-.013,.017)*.0035-.012*wrist)
    dx+=arm*(.09*(x+.027)*elbow+.006*bell(h-.189,.074))
    const peak=arm*bell(h-.348,.067)
    dx-=.065*(x+.033)*peak
    dx+=arm*(.008*bell(h-.398,.037)-.006*bell(h-.306,.042))*s(x,-.04,.029)
    dz+=arm*s(lateral,.195,.245)*(.014*bell(h-.432,.066)-.003*bell(h-.367,.029)+.008*bell(h-.313,.052))
    dx+=arm*(.008*bell(h-.448,.061)-.003*bell(h-.39,.029))*s(x,-.046,.05)
    // Compressed pads sit against the front panel. Round the outside
    // of the metacarpals without moving the inside of the gripping hand.
    const hand=arm*s(-h,.045,.113)
    const thumb=s(b.getX(i),.018,.036)*(1-s(lateral,.155,.171))*s(-h,.068,.135)
    const ridge=bell(h+.117,.027)*s(lateral,.168,.201)
    const fist=hand*s(x,.255,.325)
    dx+=.004*ridge-.015*fist+.004*thumb
    dx+=.0022*hand*s(-h,.18,.218)*s(b.getX(i),-.023,.005)
    const tips=s(-h,.134,.220)
    const lift=hand*(.009-.012*tips)-.005*thumb
    dx+=.18*lift
    dx+=.0022*hand*bell(h+.144,.028)
    // The distal pad of the index rolls off last. Broaden contact on
    // the adjacent digits while keeping the crease above the fabric.
    dx+=.00116*hand*bell(h+.187,.019)*bell(b.getX(i)-.024,.018)
    dx-=.00046*hand*bell(h+.197,.028)*(1-s(b.getX(i),.008,.023))
    dy+=hand*(.003*bell(h+.112,.048)+.057*bell(h+.175,.044)*b.getX(i))+lift+.002*thumb
    dz+=.008*thumb+.006*hand*bell(h+.125,.045)+.003*arm*bell(h+.069,.032)
  }else if(name==='takeoff'){
    // Shoulder blades turn up towards the ears and the lower lats fan
    // out from the trunk. Fill the folded axilla from the inside instead
    // of inflating the outside of the upper arm.
    const axilla=bell(y-.466,.102)
    const inner=arm*(1-s(a,.112,.173))
    const upper=arm*bell(y-.625,.138)
    const trap=bell(y-.554,.077)*bell(a-.093,.071)
    dx+=.012*chest-.008*upper
    dy+=.039*trap+.014*inner*axilla-.006*upper
    dz+=.011*chest*axilla*s(a,.045,.149)-.010*upper-.010*inner*bell(y-.628,.113)
    dz-=.006*arm*bell(y-1.216,.169)
    // Seat of the thumb and heel of the palm.
    dx+=.009*arm*s(y,1.08,1.22)
    dz-=.005*arm*bell(y-1.212,.056)*(1-s(a,.098,.122))
  }else{
    // The hands in straight flight are parallel to the thigh, pads
    // facing in. Let the forearm taper over the wrist instead of pinching.
    dz+=.014*arm*bell(h-.012,.15)
    dx+=.006*chest
  }
  p[j]+=dx
  p[j+1]+=dy
  p[j+2]+=side*dz
}

// Follow the rig's connected thumb patch around the web of the hand.
// The back of each digit can round over the shin while the compressed
// contact patch (zero pocket depth) stays on the fitted cloth.
function grip(p,start,hands){
  for(const hand of hands)for(const {i,t,sign,opposed,pocket} of hand){
    const j=3*(start+i)
    const dorsal=s(pocket,.002,.017)
    const thumb=opposed*s(t,69,126)
    const knuckles=bell(t-128,32)*dorsal*(1-opposed)
    const finger=s(t,146,182)*dorsal*(1-opposed)
    const pad=.00038*(1-dorsal)*s(t,135,154)
    p[j]+=thumb*(.009*dorsal+pad)+.004*knuckles+.0025*finger
    p[j+1]+=thumb*(.0024+.003*dorsal+.001*s(t,128,161))-.002*knuckles+.003*finger
    p[j+2]+=sign*(-.005*thumb*dorsal+.002*knuckles+.002*finger)
  }
}

function lower(p,j,uv,i,name){
  const u=uv.getX(i)*Math.PI*2,d=uv.getY(i)
  const sgn=Math.sign(p[j+2])
  if(name==='tuck'){
    const knee=bell(d-.435,.104)
    // Soften the front corner of the bent knee and the back of the seat.
    // Fall off above the shin grip. The heel stays inside the cuff.
    p[j]-=knee*(.013+.013*s(p[j],.244,.319))
    p[j+1]-=.024*knee
    p[j+2]+=sgn*.014*knee*s(Math.abs(p[j+2]),.012,.076)
    p[j]-=.012*bell(d-.025,.098)*s(-p[j],.02,.12)
    const cuff=s(d,.712,.840)
    p[j]+=cuff*(.009-.013*s(-Math.cos(u),0,.99))
    p[j+1]-=.020*cuff
  }else{
    // In flight the fabric stretches across the knee. The inner edge
    // stays still where the two legs meet along their common seam.
    p[j]-=.013*s(Math.cos(u),.03,.95)*bell(d-.513,.22)
    p[j]+=.012*s(-Math.cos(u),.04,.96)*bell(d,.099)
  }
}

function head(p,j,m,i,name){
  // Shape the same blank planes of the jaw and temple in every pose.
  // Local changes rotate with the head even when the neck is folded.
  const b=m.geometry.attributes.position
  const x=b.getX(i),h=b.getY(i),z=b.getZ(i)
  const a=Math.abs(z),e=m.matrixWorld.elements
  let dx=0,dy=0,dz=0
  if(m.name==='Ear'){
    dx=-.014-.18*(x-.018)+.14*(h-.145)
    dy=-.005-.19*(h-.145)
    dz=-.0005*Math.sign(z)
  }else if(m.name==='Featureless study head'){
    const face=s(x,.053,.106)
    const cheek=bell(h-.137,.036)*s(x,.037,.098)
    const jaw=bell(h-.086,.033)
    dx+=face*(.0024*bell(h-.13,.021)*bell(a,.018)-.002*bell(h-.106,.032)+.002*bell(h-.065,.021))
    dy-=.002*face*jaw
    dz+=z*(.03*cheek-.086*jaw)
  }else{
    dx+=.005*s(x,.06,.114)*s(h,.191,.241)
    dy+=.006*s(h,.195,.274)
  }
  p[j]+=dx*e[0]+dy*e[4]+dz*e[8]
  p[j+1]+=dx*e[1]+dy*e[5]+dz*e[9]
  p[j+2]+=dx*e[2]+dy*e[6]+dz*e[10]
  if(name==='tuck'){
    p[j]-=.009+.010*s(p[j],.143,.295)
    p[j+1]-=.015*(1-s(p[j+1],.47,.683))
    p[j+1]+=.012*s(x,.064,.116)
  }
}

function point(p,j,uv,i,name){
  const d=uv.getY(i),u=Math.cos(uv.getX(i)*2*Math.PI)
  const toe=s(d,.107,.184)
  const instep=bell(d-.127,.057)
  const outer=s(Math.abs(p[j+2]),.002,.058)
  const arch=bell(d-.072,.020)*s(u,.07,.85)
  if(name==='tuck'){
    p[j]+=.006+.022*toe+.009*instep-.008*u*instep+.005*arch-.013*bell(d-.017,.043)*s(u,-.5,.85)
    p[j+1]-=.017*(1-s(d,.018,.162))
    p[j+2]+=Math.sign(p[j+2])*.003*toe*outer
  }else p[j]+=-.006*toe+.005*arch
  // The ball of the foot, then the small creases where the knit
  // gathers over curled toes. The sole stays clear of the heel seam.
  p[j]-=u*(.0018*bell(d-.136,.012)-.002*bell(d-.163-.013*outer,.006)
    +.0022*bell(d-.176-.009*outer,.009)-.0018*bell(d-.192,.005))
  p[j+1]+=.006*s(d,.194,.209)
}

// Relax the broad shoulder and elbow masses in surface coordinates. Soft
// boundaries avoid a hard ring at either end, even through a full reach.
function polish(p,start,g){
  const b=g.attributes.bindPoint,index=g.index.array
  const strength=new Float32Array(b.count),degree=new Uint16Array(b.count)
  for(const i of index)degree[i]++
  for(let i=0;i<b.count;i++){
    const h=b.getY(i),arm=s(b.getW(i),.015,.45)
    const hand=s(-h,.023,.131)*(1-s(-h,.127,.175))
    strength[i]=arm*(.45*s(h,-.026,.102)*(1-s(h,.53,.614))+.30*hand)/(degree[i]||1)
  }
  const v=p.subarray(3*start,3*(start+b.count)),sum=v.slice()
  for(let i=0;i<6;i++){
    sum.fill(0)
    for(let k=0;k<index.length;k+=3){
      const a=index[k]*3,c=index[k+1]*3,d=index[k+2]*3
      for(let j=0;j<3;j++){
        sum[a+j]+=v[c+j]+v[d+j]
        sum[c+j]+=v[d+j]+v[a+j]
        sum[d+j]+=v[a+j]+v[c+j]
      }
    }
    for(let k=0;k<v.length;k++){
      const i=k/3|0
      v[k]+=(.5*sum[k]-degree[i]*v[k])*strength[i]
    }
  }
}

// The fan of triangles at the knee can change tangent very quickly
// from the tight upper surface to the straight shin. Fair across that
// fan in the direction of the yarn, leaving the hand's contact rows.
function fairKnee(p,start,g){
  const {cutPoint,uv}=g.attributes,{stride}=g.userData.rings
  const row=3*stride
  const section=p.subarray(start*3,(start+uv.count)*3)
  const tmp=section.slice()
  for(let pass=0;pass<21;pass++){
    tmp.set(section)
    for(let i=stride;i<uv.count-stride;i++){
      const d=cutPoint.getX(i)
      if(d<.297||d>.555)continue
      const k=.35*s(d,.297,.391)*(1-s(d,.467,.555))
      // The first and last samples in a row share the fabric seam.
      // Fair in the round too, so several creases can meet the cap
      // without pinching the outside into a single point.
      const a=i%stride===0?i+stride-2:i-1
      const b=i%stride===stride-1?i-stride+2:i+1
      for(let c=0;c<3;c++){
        const j=3*i+c
        const along=tmp[j-row]+tmp[j+row]-2*tmp[j]
        const around=tmp[3*a+c]+tmp[3*b+c]-2*tmp[j]
        section[j]+=k*(along+.17*around)
      }
    }
  }
}

export function sculpt(model,name,hands){
  const {xyz:p,list}=model
  const tailored=['tuck','takeoff','straight'].includes(name)
  for(const {m,start} of list){
    const {position,bindPoint,uv}=m.geometry.attributes
    if(!tailored&&(bindPoint||m.material.name.startsWith('Silver')||m.material.name.startsWith('Rib')))continue
    for(let i=0;i<position.count;i++){
      const j=3*(start+i)
      if(bindPoint)upper(p,j,bindPoint,i,name)
      else if(m.material.name.startsWith('Silver'))lower(p,j,uv,i,name)
      else if(m.material.name.startsWith('Rib'))point(p,j,uv,i,name)
      else head(p,j,m,i,name)
    }
    if(bindPoint){
      if(name==='tuck')grip(p,start,hands)
      polish(p,start,m.geometry)
    }
    else if(name==='tuck'&&m.geometry.attributes.cutPoint)fairKnee(p,start,m.geometry)
  }
}
