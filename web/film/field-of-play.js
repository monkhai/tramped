import {frameShadows} from './spare-trampoline.js'
import {doubleMini} from './spare-mini.js'
import {surrounds,tumbling,landingWings} from './spare-lanes.js'
import {skkPodium} from './skk.js'
import {tokyoTrim} from './ariake.js'
import {rowSpacing} from './competition.js'
import {rgb,shade,officials,reversePanel,valance,gate} from './scenery.js'

const ends=[-1,1],silver=rgb('#c4cdd7'),rail=rgb('#798295'),rubber=rgb('#172039')
const white=rgb('#ebf1f7'),chalk=rgb('#ece6dd')
const foam=.206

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
  surrounds(plan,entry,{shadow:g.shadow})
  if(entry.stand==='ariake')tokyoTrim(g,plan)
  for(const {x,z} of plan.beds)frameShadows(g,x,z)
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
