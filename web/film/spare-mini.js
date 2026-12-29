import {barHeight,bedLength,bedWidth,corner,endBand,fromBed,mat,matHeight,matLength,matWidth,
  penaltyStart,penaltyEnd,runway,trackHeight} from '../dmt/course.js'
import {feet,frameWidth,front as nose,hem,padThickness,railLevel,railZ,rear} from '../dmt/dimensions.js'
import {badge,grip,rgb,shade,vinyl} from './scenery.js'

const sides=[-1,1],steel=rgb('#c4cdd7'),darkSteel=rgb('#798295')
const rubber=rgb('#172039'),white=rgb('#ebf1f7'),red=rgb('#d63346')

export function doubleMini({box,rod,face,front,top,pad,shadow},z,entry){
  const dir=entry.leftLanding?-1:1,x=entry.course[0]
  const at=u=>x+dir*(u-mat)
  const blue=rgb(entry.pad,.88),edge=shade(blue,.63),foam=rgb(entry.mat)
  const track=rgb(entry.runway)
  box(at(-runway/2),0,z,runway,trackHeight,1,track)
  // The green hurdle guide on a parked lane is just paint. Match the
  // standard run-up without instantiating a player or simulating a pass.
  const early=-4.41,late=-3.17
  top(at((early+late)/2),trackHeight+.001,z,late-early,.995,rgb('#259485'))
  for(const x of [early,late])top(at(x),trackHeight+.003,z,.03,.995,rgb('#a9f9d6'))
  for(const side of sides){
    top(at(-runway/2),trackHeight+.002,z+side*.462,runway-.04,.017,shade(white,.8))
    for(let i=1;i<runway;i++){
      const length=i%5===0?.12:.053
      top(at(-i),trackHeight+.002,z+side*(.44-length/2),.022,length,shade(track,.59))
    }
  }

  // Order the sloping quads in world space so either landing direction
  // keeps the top facing up. Split at the bend before mapping bed marks.
  function strip(a,b,d,w,dye,lift=0,light=[1,1,.88,.88],tilt=0){
    const [l,r]=dir>0?[a,b]:[b,a]
    const y=u=>railLevel(u)+lift
    face([at(l),y(l),z+d+w/2],[at(r),y(r),z+d+w/2],
      [at(r),y(r)+tilt,z+d-w/2],[at(l),y(l)+tilt,z+d-w/2],dye,null,light)
  }

  const halfBed=bedWidth/2
  const bands=[-hem,0,endBand,penaltyStart,penaltyEnd,bedLength-endBand,bedLength,bedLength+hem]
  for(let i=0;i<bands.length-1;i++){
    const a=fromBed(bands[i]),b=fromBed(bands[i+1])
    const ink=i%2===1?red:white
    const spans=a<corner&&b>corner?[[a,corner],[corner,b]]:[[a,b]]
    for(const [l,r] of spans){
      strip(l,r,0,bedWidth,ink)
      for(const side of sides)strip(l,r,side*(halfBed-.014),.027,shade(ink,.65),.002)
    }
  }

  const cover=(frameWidth-bedWidth)/2
  for(const side of sides){
    const p=(u,y,d=railZ)=>[at(u),y,z+side*d]
    const rail=(u,lift=0)=>p(u,railLevel(u)+lift)
    for(const [a,b] of [[nose,corner-.002],[corner+.002,rear]]){
      const mid=(a+b)/2,slope=dir*(railLevel(b)-railLevel(a))/(b-a)
      pad(at(mid),railLevel(mid)+.021,z+side*(halfBed+cover/2),
        b-a,padThickness,cover,blue,edge,slope)
      rod(rail(a,-.004),rail(b,-.004),.033,steel)
    }
    box(at(corner+.082),railLevel(corner)+.004,z+side*railZ,.19,.041,.085,darkSteel)
    top(at(2.16),railLevel(2.16)+padThickness+.023,z+side*.705,.315,.07,white,badge)
    rod(p(corner+.20,.599),p(2.67,.599),.019,darkSteel)
    rod(p(2.67,.599),rail(rear-.12,-.023),.019,steel)
    for(const u of [1.68,2,2.27])box(at(u),.616,z+side*railZ,.12,.074,.022,steel)

    // A row of lit spring faces below the inner piping gives the
    // underside some depth when the bed is close to edge-on.
    for(let i=0;i<24;i++){
      const u=fromBed(bedLength*(i+.5)/24)
      strip(u-.013,u+.013,side*.59,.26,steel,side>0?-.008:-.027,[1,.61,.52,.84],-side*.019)
    }
    for(const {x:u,z:base,pivotX,center} of feet){
      const bottom=center?.045:.079
      const knee=p(u+(pivotX-u)*.32,bottom+.10,base+.06)
      const hinge=rail(pivotX,-.05)
      rod(p(u,bottom,0),p(u,bottom,base-.09),.029,steel)
      rod(p(u,bottom,base-.09),knee,.029,steel)
      rod(knee,hinge,.029,steel)
      rod(p(pivotX,hinge[1],railZ-.039),p(pivotX,hinge[1],railZ+.036),.029,steel)
      const tieEnd=rail(pivotX+(u>2?-.30:.39),-.096)
      const collar=knee.map((v,i)=>v+(tieEnd[i]-v)*.64)
      const cuff=knee.map((v,i)=>v+(tieEnd[i]-v)*.82)
      rod(knee,tieEnd,.008,darkSteel,4)
      rod(collar,cuff,.015,steel,4)
      box(at(u),0,z+side*base,.15,.029,.092,rubber)
      shadow(at(u),0,z+side*base,.16,.11,.68,.09)
    }

    const wingZ=z+(frameWidth/2+.5)*side
    pad(x-dir,0,wingZ,2,.20,.994,foam,blue)
    for(const s of sides)top(x-dir,.202,wingZ+s*.462,1.92,.012,shade(foam,.69))
    if(side>0)for(const u of [.36,1.64])front(x-dir*u,.07,wingZ+.5,.19,.058,blue,grip)
    shadow(x-dir,0,wingZ,2,.994,.43,.13)
  }

  for(const {x:u,cover,center,tilt} of feet){
    const height=center?.084:barHeight
    pad(at(u),height-.081,z,.10,.081,cover,blue,edge,dir*Math.tan(tilt)*.5)
  }
  // Three elastic strands across each open end of the sheet.
  for(const s of [-hem,bedLength+hem]){
    const u=fromBed(s)
    for(const offset of [-.021,0,.021]){
      rod([at(u+offset),railLevel(u)-.021,z-railZ+.04],
        [at(u+offset),railLevel(u)-.021,z+railZ-.04],.007,darkSteel,4)
    }
  }
  shadow(at(1.5),0,z,3.5,1.98,.5,.30)

  const landing=entry.landing?rgb(entry.landing):blue
  const middle=x+dir*matLength/2
  pad(middle,0,z,matLength,matHeight,matWidth,landing,shade(landing,.74))
  const zoneB=rgb(entry.zoneB??'#f7b82e')
  top(x+dir*2,matHeight+.004,z,4,2,zoneB,vinyl)
  top(x+dir*1.95,matHeight+.007,z,2.5,1,red,vinyl)
  for(const side of sides){
    const outside=z+side*matWidth/2
    box(middle,.251,outside,matLength-.07,.009,.009,shade(landing,1.35))
    if(side>0)for(const u of [.28,1.74,2.26,3.74,4.26,5.72]){
      front(x+dir*u,.103,outside+.004,.2,.061,landing,grip)
    }
    for(const u of [2,4])box(x+dir*u,.017,outside,.012,.23,.009,shade(landing,.66))
  }
  for(const u of [1.09,4.96])front(x+dir*u,.113,z+matWidth/2+.002,.315,.07,white,badge)
  for(const u of [2,4]){
    top(x+dir*u,matHeight+.002,z,.014,matWidth-.10,shade(landing,.64))
  }
  top(x+dir*2,matHeight+.009,z,.014,1,shade(red,.8))
  for(const side of sides)top(x+dir*2,matHeight+.006,z+side*.75,.014,.5,shade(zoneB,.8))
  pad(x+dir*(matLength+1),0,z,2,.2,matWidth,foam,blue)
  shadow(x+dir*4,0,z,8,3,.45)
}
