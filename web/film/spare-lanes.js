import {mat,matWidth} from '../dmt/course.js'
import {halfDeck,rowSpacing} from './competition.js'
import {grip,rgb,shade,vinyl} from './scenery.js'

const ends=[-1,1],white=rgb('#ebf1f7')
const foam=.206
const tracks={blue:'#65bee9',red:'#d74537',ice:'#e5edf2',cyan:'#45c5ee',claret:'#b02937'}

// Follow the pad's tapered skirt so the trim lies just above its surface.
function skirt({face},x,z,w,h,d,low,high,color,side,print){
  const edge=y=>z+side*(d/2-.008*(1-y/(h-.012*1.3))+.0015)
  const a=x-side*w/2,b=x+side*w/2
  face([a,low,edge(low)],[b,low,edge(low)],
    [b,high,edge(high)],[a,high,edge(high)],color,print)
}

function handle(g,x,z,h,d,color,side){
  skirt(g,x,z,.247,h,d,.062,.137,color,side,grip)
}

// The two pairs sit on one surface. The central infill runs from
// front to back, with the small outer wings only at the ends of the
// bank. Leave the recess between those wings free for the chalk bowl.
export function surrounds(g,plan,entry){
  const {pad,shadow,top}=g
  const face=rgb(entry.mat,.73),edge=rgb(entry.matEdge??entry.pad,.75)
  const start=plan.z,end=start-rowSpacing
  function section(x,z,w,d){
    const h=foam
    pad(x,0,z,w-.006,h,d-.006,face,edge)
    // A broken highlight just inside the crown suggests the welded seam.
    const s=Math.sin(x*2.3+z*.8)
    top(x+s*w*.14,h+.0015,z+d/2-.068,w*.43,.017,shade(face,1.11))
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
      // Align the eight floor blocks with the row at the live bed.
      const w=(r-l)/8
      for(let j=0;j<8;j++){
        const cx=x+l+(j+.5)*w
        section(cx,z,w,2)
        if(dz===2.55)for(const s of ends)handle(g,cx+s*.39,z,foam,1.994,edge,1)
      }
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
        const x=out+sign*1.66
        section(x,z,2,3)
        for(const s of ends)handle(g,x,z,foam,2.994,shade(edge,.62),s)
        shadow(out+sign*1.66,0,z,2,3,.3,.18)
      }
    }
  }
}

export function tumbling(g,{strip:z,track,finish,trackEnd},entry){
  const {box,top,shadow,pad}=g
  const surface=rgb(tracks[track],.97),side=rgb(entry.matEdge??entry.pad,.73)
  const at=u=>trackEnd+u*finish,middle=at(-12.5),landing=at(3)
  box(at(-30.5),.006,z,11,.035,1.1,surface)
  pad(middle,0,z,25,.248,2.05,surface,side)
  for(const s of ends){
    top(middle,.251,z+.936*s,24.92,.048,white)
    skirt(g,middle,z,24.92,.248,2.05,.027,.056,shade(side,.48),s)
    skirt(g,middle,z,24.92,.248,2.05,.155,.174,shade(side,1.12),s)
    for(const u of [-22,-15.4,-8.7,-2.3]){
      skirt(g,at(u),z,1.18,.248,2.05,.179,.19,shade(side,1.41),s)
    }
  }
  // Flush joints stop inside the painted lane lines.
  for(const u of [-20,-15,-10,-5]){
    top(at(u),.25,z,.014,1.78,shade(surface,.80))
  }
  for(const u of [-32.3,-28.7])top(at(u),.043,z,.024,1.04,shade(surface,.86))
  for(const p of [-19,-.32])top(at(p),.251,z,.043,1.86,white)
  for(let i=0;i<15;i++)box(at(-23.5+i*1.59),.016,z+1.025,.037,.147,.01,shade(side,.49))
  shadow(middle,0,z,25,2.04,.41,.24)
  pad(landing,0,z,6,.295,3,side)
  const target=entry.target?rgb(entry.target):surface
  top(at(2),.301,z,3.98,2,target,vinyl)
  const extension=rgb(entry.mat)
  pad(at(7),0,z,2,.20,3,extension,side)
  top(at(7),.202,z,.02,2.86,shade(extension,.89))
  for(const s of ends){
    skirt(g,landing,z,5.91,.295,3,.034,.058,shade(side,.49),s)
    skirt(g,landing,z,5.91,.295,3,.224,.24,shade(side,1.19),s)
    for(const u of [1,3,5,7]){
      const extra=u===7
      handle(g,at(u),z,extra ? .20 : .295,3,shade(side,.53),s)
    }
    for(const u of [1.5,4.65]){
      top(at(u),.297,z+s*1.417,.94,.021,shade(side,1.10))
    }
  }
  shadow(at(4),0,z,8,3,.46)
}

export function landingWings(g,entry,{mini,apronHalf}){
  if(!entry.apron)return
  const [x,z]=mini?[mat,0]:entry.course
  const dir=mini||!entry.leftLanding?1:-1
  const blue=rgb(entry.pad,.88),foam=rgb(entry.apron)
  const w=apronHalf-matWidth/2
  for(const s of ends)for(const u of [1.5,4.5]){
    const cx=x+dir*u,cz=z+(matWidth+w)*.5*s,d=w-.005
    g.pad(cx,0,cz,2.996,.20,d,foam,blue)
    skirt(g,cx,cz,2.91,.20,d,.032,.049,shade(blue,.52),s)
    skirt(g,cx,cz,2.91,.20,d,.134,.149,shade(blue,1.05),s)
    handle(g,cx,cz,.20,d,shade(blue,.61),s)
    g.top(cx+dir*.31,.202,cz+s*(d/2-.066),.86,.02,shade(foam,1.10))
  }
}
