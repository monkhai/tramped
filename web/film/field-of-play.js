import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {platformPad,platformWedge} from '../arenas/platforms.js'
import {bedLength,bedWidth,corner,endBand,fromBed,mat,matWidth,matLength,matHeight,
  penaltyStart,penaltyEnd,runway,trackHeight} from '../dmt/course.js'
import {feet,frameWidth,front,padThickness,railLevel,railZ,rear} from '../dmt/dimensions.js'
import {skkPodium} from './skk.js'
import {tokyoTrim} from './ariake.js'
import {halfDeck,rowSpacing} from './competition.js'
import {rgb,shade,web,officials,reversePanel,valance,gate} from './scenery.js'

const ends=[-1,1],silver=rgb('#c4cdd7'),rail=rgb('#798295'),rubber=rgb('#172039')
const white=rgb('#ebf1f7'),chalk=rgb('#ece6dd'),red=rgb('#d63346')
const foam=.206
const tracks={blue:'#65bee9',red:'#d74537',ice:'#e5edf2',cyan:'#45c5ee',claret:'#b02937'}

// The other beds are at rest. Model the edge binding and the steel
// outline at their measured heights. The mesh, cross and springs are
// below the far pad for most of the jump, so print those in one piece.
function trampoline(g,x,z,dye){
  const {pad,box,top,rod,front,shadow}=g
  const {width,height,footX,footZ,hingeX,hingeZ,railZ,railX,sideLip,endJoint,length}=TRAMPOLINE
  const y=height,lip=width/2-sideLip
  const edge=shade(dye,.59)
  shadow(x,0,z,7.84,2.52,.31,.66)
  shadow(x,0,z,4.65,1.66,.32,.47)
  top(x,y,z,TRAMPOLINE.bedLength,TRAMPOLINE.bedWidth,white,web)
  for(const s of ends){
    const fx=x+s*footX
    rod([fx,.043,z-footZ],[fx,.043,z+footZ],.034,rail)
    rod([x-railX,y,z+s*railZ],[x+railX,y,z+s*railZ],.034,silver)
    rod([x+s*railX,y,z-railZ],[x+s*railX,y,z+railZ],.034,rail)
    for(const t of ends){
      const shoe=[fx,.039,z+t*footZ]
      rod(shoe,[x+s*hingeX,y,z+t*hingeZ],.028,silver)
      rod(shoe,[x+s*2.46,y,z+t*1.35],.011,rail,4)
      rod(shoe,[x+s*.19,y,z+t*railZ],.008,rail,4)
      box(fx,0,shoe[2],.086,.072,.205,rubber)
      shadow(fx,0,shoe[2],.13,.26,.67,.1)
    }
    pad(x,y+.014,z+s*(sideLip+lip/2),endJoint*2,.079,lip,dye,edge)
    pad(x+s*(endJoint+length/2)/2,y+.014,z,length/2-endJoint,.066,width,dye,edge)
    // Stitched maker's patch, folded straps and pivot collars.
    top(x,y+.097,z+s*1.34,.34,.07,rgb('#f2b726'))
    for(const u of [-1.64,-.94,.94,1.64])box(x+u,y-.038,z+s*1.526,.049,.118,.006,edge)

    const p=platformPad,cx=x+s*p.x,base=p.y-p.thickness/2
    for(const t of ends){
      const j=z+t*1.23
      rod([cx-.78,.028,j],[cx+.78,base,j],.021,silver)
      rod([cx+.78,.028,j+.042],[cx-.78,base,j+.042],.021,silver)
      rod([cx-.84,base,j],[cx+.84,base,j],.021,rail)
      box(cx-.005,.51,j+.019,.057,.052,.09,rail)
      shadow(cx,0,j,1.64,.12,.41,.14)
    }
    pad(cx,base,z,p.length,p.thickness,p.width,shade(dye,.96),edge)
    const wedge=platformWedge
    pad(x+s*wedge.x,wedge.y-wedge.thickness/2,z,wedge.length,wedge.thickness,
      wedge.width,dye,edge,s*Math.tan(wedge.angle))
    for(const u of [-.57,.57]){
      front(cx+u,base+.052,z+p.width/2+.002,.24,.056,edge)
      front(cx+u,base+.065,z+p.width/2+.003,.184,.021,shade(dye,.84))
    }
    // Pale zipper piping, folded webbing and the silver trestle locks.
    front(cx,base+.191,z+p.width/2+.002,p.length-.075,.007,shade(dye,1.7))
    rod([cx-.69,base-.14,z+1.23],[cx+.69,base-.14,z+1.23],.009,rail,4)
    rod([x+s*.79,.09,z+1.43],[x+s*2.16,y-.04,z+1.43],.007,silver,4)
  }
}

// The two pairs sit on one surface. The central infill runs from
// front to back, with the small outer wings only at the ends of the
// bank. Leave the recess between those wings free for the chalk bowl.
function surrounds({pad,shadow},plan,entry){
  const face=rgb(entry.mat,.91),edge=rgb(entry.matEdge??entry.pad,.88)
  const start=plan.z,end=start-rowSpacing
  function section(x,z,w,d){
    pad(x,0,z,w-.008,foam-.002,d-.008,face,edge)
  }
  const l=-halfDeck,r=halfDeck
  const left=Math.min(...plan.columns)+l,right=Math.max(...plan.columns)+r
  for(const x of plan.columns){
    for(const sign of ends){
      const w=r-4.48
      for(const z of [start,end]){
        if(!x&&!z)continue
        for(const dz of [-.775,.775])section(x+sign*(r-w/2),z+dz,w,1.55)
        shadow(x+sign*(r-w/2),0,z,w,3.1,.44,.15)
      }
    }
    for(const dz of [2.55,-rowSpacing/2,-rowSpacing-2.55]){
      if(!x&&start===0&&dz>-rowSpacing)continue
      const z=start+dz
      for(let j=0;j<4;j++)section(x+l+(j+.5)*(r-l)/4,z,(r-l)/4,2)
      shadow(x,0,z,r-l,2,.36,.18)
    }
  }
  const depth=rowSpacing+7.10
  if(plan.columns.length===2){
    const gap=Math.abs(entry.pair)-2*r
    const pieces=Math.ceil(gap/2.02)
    for(let i=0;i<pieces;i++)for(let j=0;j<4;j++){
      section(plan.centre+gap*((i+.5)/pieces-.5),end-3.55+depth*(j+.5)/4,gap/pieces,depth/4)
    }
  }
  if(entry.wings){
    for(const sign of ends){
      const out=sign>0?right:left
      for(let j=0;j<4;j++)section(out+sign*.33,end-3.55+depth*(j+.5)/4,.66,depth/4)
      for(const z of [start+.37,end-.37]){
        section(out+sign*1.66,z,2,3)
        shadow(out+sign*1.66,0,z,2,3,.3,.18)
      }
    }
  }
}

function tumbling({box,top,shadow,pad},{strip:z,track,finish,trackEnd},entry){
  const surface=rgb(tracks[track],.97),side=rgb(entry.matEdge??entry.pad,.73)
  const at=u=>trackEnd+u*finish,middle=at(-12.5),landing=at(3)
  box(at(-30.5),.006,z,11,.035,1.1,surface)
  pad(middle,0,z,25,.248,2.05,surface,side)
  for(const s of ends)top(middle,.251,z+.936*s,24.92,.048,white)
  for(const p of [-19,-.32])top(at(p),.251,z,.043,1.86,white)
  for(let i=0;i<15;i++)box(at(-23.5+i*1.59),.016,z+1.025,.037,.147,.01,shade(side,.49))
  shadow(middle,0,z,25,2.04,.41,.24)
  pad(landing,0,z,6,.295,3,side)
  const target=entry.target?rgb(entry.target):surface
  top(at(2),.301,z,3.98,2,target)
  pad(at(7),0,z,2,.20,3,rgb(entry.mat),side)
  shadow(at(4),0,z,8,3,.46)
}

function landingWings({pad},entry,{mini,apronHalf}){
  if(!entry.apron)return
  const [x,z]=mini?[mat,0]:entry.course
  const dir=mini||!entry.leftLanding?1:-1
  const blue=rgb(entry.pad,.88),foam=rgb(entry.apron)
  for(const s of ends)for(const u of [1.5,4.5]){
    const w=apronHalf-matWidth/2
    pad(x+dir*u,0,z+(matWidth+w)*.5*s,2.996,.20,w-.005,foam,blue)
  }
}

function doubleMini({box,rod,face,top,pad,shadow},z,entry){
  const dir=entry.leftLanding?-1:1,x=entry.course[0]
  const at=u=>x+dir*(u-mat),blue=rgb(entry.pad,.88)
  box(at(-runway/2),0,z,runway,trackHeight,1.04,rgb(entry.runway))
  const stripe=(a,b,d,w,col,h=0)=>face([at(a),railLevel(a)+h,z+d+dir*w/2],[at(b),railLevel(b)+h,z+d+dir*w/2],
    [at(b),railLevel(b)+h,z+d-dir*w/2],[at(a),railLevel(a)+h,z+d-dir*w/2],col)
  const cover=(frameWidth-bedWidth)/2
  for(const s of ends){
    for(const [a,b] of [[front,corner],[corner,rear]]){
      stripe(a,b,(bedWidth+cover)/2*s,cover,blue,padThickness+.021)
      rod([at(a),railLevel(a),z+railZ*s],[at(b),railLevel(b),z+railZ*s],.037,silver)
    }
    for(const {x,z:base,pivotX} of feet){
      rod([at(x),.017,z+base*s],[at(pivotX),railLevel(pivotX),z+railZ*s],.029,silver)
    }
    pad(x-dir*1.44,0,z+1.45*s,2.87,.196,.994,rgb(entry.mat),blue)
  }
  for(const [a,b] of [[0,corner],[corner,mat]])stripe(a,b,0,bedWidth,white)
  for(const [a,b] of [[0,fromBed(endBand)],[fromBed(penaltyStart),corner],
    [corner,fromBed(penaltyEnd)],[fromBed(bedLength-endBand),fromBed(bedLength)]]){
    stripe(a,b,0,bedWidth,red,.004)
  }
  stripe(front,0,0,bedWidth,blue,padThickness+.021)
  shadow(at(1.5),0,z,3.5,1.98,.5,.3)
  const coverDye=entry.landing?rgb(entry.landing):blue
  pad(x+dir*matLength/2,0,z,matLength,matHeight,matWidth,coverDye)
  for(const u of [.12,1.65,3.15,4.65,5.88]){
    box(x+dir*u,.067,z+matWidth/2,.073,.18,.012,shade(coverDye,.65))
  }
  top(x+dir*2,matHeight+.004,z,4,2,rgb(entry.zoneB??'#f7b82e'))
  top(x+dir*1.95,matHeight+.007,z,2.5,1,red)
  pad(x+dir*(matLength+1),0,z,2,.2,matWidth,rgb(entry.mat),blue)
  shadow(x+dir*4,0,z,8,3,.45)
}

// The only people on the floor sit in the judging booths. Tokyo's
// near-side panel uses the reverse angle of the same eight officials.
function judge({face},x,y,z,person,scale,back){
  const [u,v,w,h]=back?reversePanel:officials
  const r=.43*scale,bottom=y-.026,upper=bottom+1.347*scale
  face([x-r,bottom,z],[x+r,bottom,z],[x+r,upper,z],[x-r,upper,z],
    [.81,.8,.81],[u+person*w/8+1,v+1,w/8-2,h-4],[.49,.52,1.02,.96],r)
}

function judging(g,entry,{x,z,width,height,count,back},row){
  const {box,front,shadow,top}=g
  const side=back?1:-1
  const colour=rgb(entry.desk,.85),black=rgb('#101423')
  const step=width/count,y=height+.78
  if(height>0)box(x,0,z+side*.54,width+.27,height,1.88,black)
  shadow(x,0,z+side*.54,width+.27,1.88,.53,.34)
  box(x,height,z,width,.755,.74,colour)
  box(x,y-.031,z,width+.04,.045,.78,back?shade(chalk,.74):rgb('#353a49'))
  const panels=Math.ceil(width/8.8)
  if(back){
    // Balcony rail, blue cloth and silver uprights behind the panel.
    box(x,height,z+1.38,width,1,.047,rgb('#104ea3'))
    box(x,height+1,z+1.38,width+.08,.049,.082,silver)
    for(let i=0;i<=count*3;i++){
      box(x+(i/3-count*.5)*step,height,z+1.419,.022,.99,.021,rail)
    }
  }else if(['barrel','conference','loop','multiusos'].includes(entry.stand)){
    for(let i=0;i<panels;i++){
      const w=width/panels
      front(x+(i+.5-panels/2)*w,height+.012,z+.372,w-.012,.727,white,valance)
    }
  }else{
    for(let i=1;i<count;i++){
      front(x+(i-count/2)*step,height+.012,z+.372,.016,.72,shade(colour,.3))
    }
  }
  for(let i=0;i<count;i++){
    const position=x+step*(i+.5-count/2)
    box(position,height+.4,z+side*.78,.49,.52,.083,black)
    judge(g,position,height,z+side*.59,(i*5+row+entry.year)%8,.97+.049*Math.sin(i),back)
    // Open notebooks, matte backs of scoring terminals and small
    // white placards along the judges' side of the table.
    if(back){
      // Stagger the operator screens. Each has a folded base, a
      // short horizontal live panel and a small work sheet beside it.
      const terminal=position+.143+.094*Math.sin(4.7*i)
      const base=z-.088+.039*Math.sin(1.34*i)
      const night=i%3!==1
      box(terminal,y+.018,base,.4,.256,.027,rubber)
      front(terminal,y+.042,base+.014,.363,.207,rgb(night?'#243c58':'#7c9bb0'))
      front(terminal,y+.191,base+.016,.357,.027,rgb(night?'#457baa':'#edf3fa'))
      top(terminal,y+.031,base+.145,.397,.251,rail)
      top(terminal,y+.033,base+.103,.358,.137,rubber)
      top(terminal-.343,y+.031,base+.121,.218,.282,white)
      if(i%4!==1)front(position-.404,y+.018,z-.203,.238,.107,white)
      top(position,y+.021,z+.312,.67,.092,shade(colour,.68))
    }else if((i+row)%3!==2){
      box(position-.128,y+.013,z-.08,.37,.228,.025,rubber)
      front(position-.128,y+.028,z-.065,.352,.191,rail)
      box(position-.128,y+.016,z-.15,.37,.016,.236,black)
    }else top(position-.12,y+.016,z,.32,.23,chalk)
    if(!back)front(position+.242,y+.009,z+.258,.218,.091,white)
    if((i+row)%4===0)box(position+(back?-.42:.33),y+.017,z-.106,.071,.155,.07,rgb('#82bde3'))
  }
}

function chalkStand(g,x,h,z){
  const bowl=rgb('#7792a5'),edge=rgb('#345567')
  for(const a of [0,2.094,4.189]){
    const u=x+.226*Math.sin(a),v=z+.226*Math.cos(a)
    g.rod([u,h,v],[x,h+.45,z],.018,edge)
    g.shadow(u,h,v,.05,.062,.65,.05)
  }
  g.rod([x,h+.32,z],[x,h+.83,z],.021,silver)
  const point=(i,r,y)=>[x+r*Math.sin(i*Math.PI/8),h+y,z+r*Math.cos(i*Math.PI/8)]
  for(const [r,a,s,b,ink] of [[.094,.753,.226,.874,bowl],[.226,.874,.235,.914,edge],
    [.235,.914,.196,.925,white],[.196,.925,.164,.898,silver],[.164,.898,.023,.905,chalk]]){
    for(let i=0;i<16;i++){
      const light=.74+.23*Math.cos(i*.39+.42)
      g.face(point(i,r,a),point(i+1,r,a),point(i+1,s,b),point(i,s,b),shade(ink,light))
    }
  }
  g.top(x,h+.904,z,.055,.055,chalk)
  g.shadow(x,h,z,.46,.4,.31,.14)
}

function officialsArea(g,entry,plan){
  const {mini,centre,desks}=plan
  const style=entry.stand
  const first=desks[0]
  if(style==='skk')skkPodium(g,first)
  if(style==='panorama'){
    // Lime-green podium with a black skirt. The white advertising
    // rail stands in front of the desks and stops short of the steps.
    const z=first.z
    g.box(centre,0,z-1.52,30.1,.345,4.97,rgb('#252435'))
    g.box(centre,.345,z-1.52,30.1,.041,4.97,rgb('#20c557'))
    g.box(centre,.39,z+.66,24.2,.74,.13,rgb('#192657'))
    for(const i of [-1,0,1])g.front(centre+i*7.66,.445,z+.731,7.65,.637,white,valance)
    for(const side of ends){
      const x=centre+13.87*side
      for(let i=0;i<2;i++)g.box(x,.144*i,z+1.38-.285*i,1.54,.15,.285,rgb('#21a14c'))
    }
  }
  for(const [i,desk] of desks.entries())judging(g,entry,desk,i)
  if(style==='iceberg'&&mini){
    // Single platform on the mountain side, a dark print under a white fascia.
    for(let i=-1;i<=1;i++){
      const w=first.width/3
      g.front(centre+i*w,.025,first.z+.41,w,.861,white,valance)
    }
  }
  if(style==='ariake'&&mini){
    g.front(centre,.07,first.z+.412,first.width,.558,white,valance)
    g.front(centre,.68,first.z+.412,first.width,.67,white,valance)
  }
  if(mini){
    chalkStand(g,-20.77,0,-1.04)
  }
  if(entry.wings){
    for(const side of ends){
      chalkStand(g,centre+side*(Math.abs(entry.pair)/2+7.51),0,plan.z-rowSpacing/2)
    }
  }else if(!mini)chalkStand(g,4.79,foam,-4.05)
}

export function fieldOfPlay(g,entry,plan){
  surrounds(g,plan,entry)
  if(entry.stand==='ariake')tokyoTrim(g,plan)
  const dye=rgb(entry.pad,.91)
  for(const {x,z} of plan.beds)trampoline(g,x,z,dye)
  if(plan.strip!==null)tumbling(g,plan,entry)
  if(plan.mini||plan.secondary!==null)landingWings(g,entry,plan)
  if(plan.secondary!==null)doubleMini(g,plan.secondary,entry)
  if(entry.stand==='wood'){
    const green=rgb('#1c8154')
    for(let i=-1;i<=1;i++){
      const x=plan.centre+i*9.16,z=plan.mini?plan.z-rowSpacing-4.5:-15.47
      g.box(x,0,z,9.16,.735,.093,green)
      g.front(x,.01,z+.049,9.15,.721,white,valance)
      g.shadow(x,0,z,9.14,.21,.38)
    }
  }
  if(entry.stand==='loop'){
    // These are floor markings, so they stay on the carpet in the
    // angled view and disappear behind the apparatus in a low shot.
    if(plan.mini)g.top(-9.35,.006,-1.32,5.74,1.2,white,[gate[0],gate[1]+40,92,37])
    else{
      g.top(9.7,.006,-9.7,6.21,1.62,white,[gate[0],gate[1],92,37])
      g.top(9.7,.006,-17.5,5.97,1.52,white,[gate[0],gate[1]+40,92,37])
    }
  }
  officialsArea(g,entry,plan)
}
