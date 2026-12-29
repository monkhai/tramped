import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {platformPad,platformWedge} from '../arenas/platforms.js'
import {badge,grip,pivotCap,rgb,shade,vinyl} from './scenery.js'

const {height,footX,footZ,hingeX,hingeZ,railZ,railX,sideLip,endJoint,
  width,length,cornerRadius,padBase,padTop,endPadTop}=TRAMPOLINE
const signs=[-1,1],steel=rgb('#c8cbd1'),iron=rgb('#797880'),sole=rgb('#212633')
const enamel=rgb('#154992'),white=[1,1,1]
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)

// Retain the negative space between the two nested bows, the short
// folding bar and the fork at each end. From the side camera even the
// spare behind the player can fill the screen on a deep compression.
function frame({tube,rod,box,face,front,shadow},x,z){
  const y=height-.049,bottom=.04
  for(const s of signs){
    shadow(x,0,z+s*.85,4.76,.28,.28,.23)
    const at=(u,v,w)=>[x+s*u,v,z+w]
    tube(at(footX,bottom,-1.28),at(footX,bottom,1.28),.023,steel)
    tube(at(footX-.081,.163,-1.05),at(footX-.081,.163,1.05),.018,steel)
    shadow(x+s*footX,0,z,.077,2.55,.37,.085)
    for(const t of signs){
      const hinge=at(hingeX,y,t*hingeZ),foot=at(footX,bottom,t*hingeZ)
      const knee=mix(foot,hinge,.12),joint=mix(hinge,foot,.36)
      const bend=at(footX-.026,.073,t*1.378)
      tube(hinge,knee,.029,steel)
      tube(knee,bend,.027,steel)
      tube(bend,at(footX,bottom,t*1.278),.024,steel)
      const inner=at(footX-.081,.163,t*1.155)
      tube(joint,inner,.019,steel)
      tube(inner,at(footX-.081,.163,t*1.041),.018,steel)
      tube(at(footX,bottom,t*.843),at(footX-.081,.163,t*.808),.012,iron,4)

      const pin=at(footX-.071,.14,t*footZ)
      const brace=at(railX,height-.055,t*.87)
      tube(pin,brace,.014,steel)
      tube(mix(pin,brace,.14),at(railX,y,t*.29),.011,steel)
      rod(mix(pin,brace,.035),mix(pin,brace,.108),.023,enamel)
      tube(at(footX,bottom,t*footZ),pin,.028,iron,4)
      box(x+s*footX,0,z+t*footZ,.091,.022,.151,sole)
      shadow(x+s*footX,0,z+t*footZ,.112,.165,.63,.087)

      const anchor=at(.485,height-.098,t*railZ),eye=mix(hinge,foot,.405)
      rod(eye,anchor,.006,iron,4)
      tube(mix(eye,anchor,.53),mix(eye,anchor,.71),.011,steel,4)
      tube(joint,eye,.035,iron)
      if(t>0)front(eye[0],eye[1]-.02,eye[2]+.036,.04,.04,white,pivotCap)
    }
    const edge=(u,v,w=railZ)=>[x+u,height+v,z+s*w]
    tube(edge(-.995,-.087),edge(.995,-.087),.023,steel)
    for(const u of [-hingeX,0,hingeX]){
      box(x+u,y-.092,z+s*(railZ-.018),.111,.126,.041,iron)
      tube(edge(u,-.049,hingeZ-.03),edge(u,-.049,railZ+.026),.029,steel)
      if(s>0)front(x+u,y-.035,z+railZ+.028,.063,.063,white,pivotCap)
    }
    // A thin picket of highlights in the gap below the rolled lip.
    // The covers hide the coils. Only the hooks show over the far hem.
    for(let i=-18;i<=18;i++){
      const u=i*.108
      const hook=(side,q)=>edge(u+s*side*.011,-.006+q*.023,sideLip-.01+q*.11)
      face(hook(-1,1),hook(1,1),hook(1,0),hook(-1,0),iron,null,[.41,.56,1.35,.96])
    }
  }
}

// Cross sections sampled from the active covers. Each row runs from
// the underside of the skirt over the lit shoulder to the inside seam.
// The corner pads follow the rounded perimeter at the four ends.
function covers({face,front},x,z,cloth){
  const outer=width/2,tip=length/2
  const long=[
    [outer-.004,-.025,.16],[outer,.064,.56],[outer-.012,.086,1.2],
    [outer-.074,padTop,.98],[sideLip+.022,padBase+.033,.84],
    [sideLip,padBase+.024,.58],[sideLip,padBase,.24]
  ]
  const short=[
    [tip,-.026,.17],[tip,.048,.49],[tip-.018,endPadTop,1.09],
    [tip-.117,endPadTop,.93],[tip-.279,endPadTop,.83],
    [endJoint+.013,endPadTop,.94],[endJoint,padBase,.27]
  ]
  for(const s of signs){
    for(const end of [false,true]){
      const rows=end?short:long
      function point([q,h],side){
        const bend=Math.max(0,q-tip+cornerRadius)
        const w=outer-cornerRadius+Math.sqrt(Math.max(0,cornerRadius**2-bend**2))
        return end?[x+s*q,height+h,z-s*side*w]:[x+s*side*endJoint,height+h,z+s*q]
      }
      for(let i=1;i<rows.length;i++){
        const a=rows[i-1],b=rows[i]
        const lit=[a[2],a[2],b[2],b[2]]
        face(point(a,-1),point(a,1),point(b,1),point(b,-1),cloth,
          a[1]>.04&&b[1]>.04?vinyl:null,lit)
      }
      if(end)for(const t of signs){
        // Wrap the short pad down around the bend, with a dark seam
        // above the rounded steel rim visible below the vinyl.
        const low=([u,,v])=>[u,height-.025,v]
        for(let i=2;i<rows.length-1;i++){
          const a=point(rows[t<0?i-1:i],t),b=point(rows[t<0?i:i-1],t)
          const hem=([u,,v])=>[u,height+.002,v]
          face(hem(a),a,b,hem(b),cloth,null,[.19,.68,.59,.2])
          face(low(a),hem(a),hem(b),low(b),iron,null,[.16,.77,.55,.12])
        }
      }
    }
    const lip=z+s*outer
    if(s>0){
      front(x,height+.051,lip+.002,endJoint*2,.0035,shade(cloth,1.25))
      front(x,height+.055,lip+.002,endJoint*2,.003,shade(cloth,.44))
    }
    for(const u of [.485,1.237,1.917])for(const t of signs){
      const a=x+t*u
      front(a,height-.044,lip+.004,.041,.096,shade(cloth,.42))
    }
    // The wider centre sleeve laps the hinge. Both labels face the gallery.
    const p=(u,q,lift=0)=>[x+s*u,height+padTop+.005+(q-outer+.074)*.132+lift,z+s*q]
    face(p(-.30,outer-.068),p(.30,outer-.068),p(.19,sideLip+.028),p(-.19,sideLip+.028),
      cloth,vinyl,[.87,.96,.88,.84])
    const a=sideLip+.314,b=sideLip+.214
    const near=s>0?a:b,far=s>0?b:a
    face(p(-s*.169,near,.002),p(s*.169,near,.002),
      p(s*.169,far,.002),p(-s*.169,far,.002),white,badge,[1,1,1,1])
  }
}

// Two folding frames, each with one axle between the offset scissor
// joints. A dark lower welt keeps the cushion separate from its rails.
function platform({pad,front,tube,box,shadow},x,z,s,cloth){
  const p=platformPad,cx=x+s*p.x,seat=p.y-p.thickness/2
  const edge=shade(cloth,.59),tie=shade(cloth,.16)
  const low=.05,high=.974,leg=.85,pivot=.716,depth=1.244
  const mid=low+(high-low)*leg/(leg+pivot)
  shadow(cx,0,z,1.7,2.32,.26,.39)
  tube([cx,mid,z-depth],[cx,mid,z+depth],.014,iron,4)
  for(const side of signs){
    const wz=z+side*depth
    tube([cx-leg,seat-.016,wz],[cx+leg,seat-.016,wz],.02,iron)
    tube([cx,mid,wz-.048],[cx,mid,wz+.048],.027,iron)
    const foot=cx+side*leg
    tube([foot,low,z-1.29],[foot,low,z+1.29],.021,steel)
    shadow(foot,0,z,.071,2.56,.39,.115)
    for(const t of signs){
      const j=wz+t*side*.023
      tube([cx+t*leg,low,j],[cx-t*pivot,high,j],.02,steel)
      box(cx-t*pivot,high-.017,j,.089,seat-high+.017,.068,iron)
      box(cx+t*leg,0,wz,.145,.03,.107,sole)
    }
    const handle=cx+side*.486
    front(handle,seat+.075,z+p.width/2+.004,.245,.073,cloth,grip)
    front(cx+side*.784,seat-.036,z+p.width/2+.005,.042,.085,tie)
  }
  front(cx,mid-.026,z+depth+.05,.052,.052,white,pivotCap)
  pad(cx,seat,z,p.length,p.thickness,p.width,cloth,edge)
  const w=platformWedge
  pad(x+s*w.x,w.y-w.thickness/2,z,w.length,w.thickness,w.width,
    shade(cloth,.95),edge,s*Math.tan(w.angle))
  front(cx,seat+.027,z+p.width/2+.002,p.length-.034,.013,tie)
  front(cx,seat+.194,z+p.width/2+.002,p.length-.041,.008,shade(cloth,.42))
}

export function trampoline(g,x,z,entry){
  // A cool reflected component is visible even on very dark upholstery.
  const cloth=rgb(entry.pad,1.49).map((v,i)=>v+[.026,.028,.045][i])
  g.shadow(x,0,z,8.24,2.36,.32,.52)
  g.shadow(x,0,z,4.57,2.06,.25,.45)
  frame(g,x,z)
  covers(g,x,z,cloth)
  for(const s of signs)platform(g,x,z,s,cloth)
  g.gauze(x,height,z,TRAMPOLINE.bedLength,TRAMPOLINE.bedWidth,[1.42,1.44,1.53,.748])
}
