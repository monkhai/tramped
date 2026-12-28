import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {platformPad} from '../arenas/platforms.js'
import {bedLength,bedWidth,corner,endBand,fromBed,mat,matWidth,matLength,matHeight,
  penaltyStart,penaltyEnd,runway,trackHeight} from '../dmt/course.js'
import {feet,frameWidth,front,padThickness,railLevel,railZ,rear} from '../dmt/dimensions.js'
import {layout,matEdges,rowSpacing} from './competition.js'
import {rgb,shade,web,officials,valance,gate} from './scenery.js'
import {drape,flag} from './grandstand.js'

const ends=[-1,1],silver=rgb('#c4cdd7'),rail=rgb('#798295'),rubber=rgb('#172039')
const white=rgb('#ebf1f7'),chalk=rgb('#ece6dd'),red=rgb('#d63346')
const foam=.206
const tracks={blue:'#65bee9',red:'#d74537',ice:'#e5edf2',cyan:'#45c5ee',green:'#76b84e'}
// Reuse the same crew sheet for both sports. Pick the shirt visible
// at the bed, a second spotter, and the marshal down the runway.
const crews={
  tricolour:[0,3,5],scoreCube:[1,3,6],squares:[2,7,3],indoor:[5,3,7],
  clerestory:[1,7,3],barrel:[5,7,0],panorama:[3,2,1],multiusos:[6,3,7],
  lightGrid:[5,7,2],ariake:[5,3,1],raceway:[5,3,7],baku:[3,6,7],
  loop:[5,3,5],orange:[2,0,7],iceberg:[3,3,2],pisuerga:[1,7,2]
}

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
    pad(x+s*2.72,1.235,z,.52,.079,2.61,dye)
    front(cx,base+.052,z+p.width/2+.002,.24,.056,edge)
  }
}

// Each strip of surrounding foam is laid once, including the aisle
// shared with the active trampoline. The end of one set may be closer
// than two full end mats to the next one.
function surrounds({pad,shadow},plan,entry){
  const face=rgb(entry.mat,.82),edge=rgb(entry.matEdge??entry.pad)
  function section(x,z,w,d){
    pad(x,0,z,w-.009,foam-.002,d-.009,face,edge)
  }
  for(const [i,x] of plan.columns.entries()){
    const start=plan.z
    const [l,r]=matEdges(plan,i)
    for(const sign of [1,-1]){
      const a=sign>0?r:-l
      const w=a-4.48
      for(const z of [start,start-rowSpacing]){
        if(!x&&!z)continue
        for(const dz of [-.775,.775])section(x+sign*(a-w/2),z+dz,w,1.55)
        shadow(x+sign*(a-w/2),0,z,w,3.1,.44,.15)
      }
    }
    const near=plan.mini?[2.24,1.38]:[2.55,2]
    for(const [dz,depth] of [near,[-rowSpacing/2,2],[-rowSpacing-2.37,1.64]]){
      if(!x&&start===0&&dz>-rowSpacing)continue
      const z=start+dz
      const n=8,w=(r-l)/n
      for(let j=0;j<n;j++)section(x+l+(j+.5)*w,z,w,depth)
      shadow(x+(r+l)/2,0,z,r-l,depth,.36,.18)
    }
  }
}

// A full tumbling track with sprung base, narrower runway, parallel
// edge tape and a deeper landing. Put the landing beyond the bank of
// trampolines so the two disciplines have separate approaches.
function tumbling({box,top,shadow,pad},{strip:z,track,finish},entry){
  const surface=rgb(tracks[track],.97),side=rgb(entry.pad,.73)
  const middle=2.02*finish,landing=17.53*finish
  box(-15.32*finish,.006,z,9.68,.035,1.1,surface)
  pad(middle,0,z,25,.248,2.05,surface,side)
  for(const s of ends)top(middle,.251,z+.936*s,24.92,.048,white)
  for(const p of [-4.5,14.2])top(p*finish,.251,z,.043,1.86,white)
  for(let i=0;i<15;i++)box((-9+i*1.59)*finish,.016,z+1.025,.037,.147,.01,shade(side,.49))
  shadow(middle,0,z,25,2.04,.41,.24)
  pad(landing,0,z,6,.295,3,side)
  top(landing,.299,z,4.3,2.15,surface)
  shadow(landing,0,z,6,3,.46)
}

function doubleMini({box,rod,face,top,pad,shadow},z,entry){
  const dir=entry.leftLanding?-1:1,x=entry.offset??0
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
    pad(x-dir,0,z+1.45*s,2,.196,.994,rgb(entry.mat),blue)
  }
  for(const [a,b] of [[0,corner],[corner,mat]])stripe(a,b,0,bedWidth,white)
  for(const [a,b] of [[0,fromBed(endBand)],[fromBed(penaltyStart),corner],
    [corner,fromBed(penaltyEnd)],[fromBed(bedLength-endBand),fromBed(bedLength)]]){
    stripe(a,b,0,bedWidth,red,.004)
  }
  stripe(front,0,0,bedWidth,blue,padThickness+.021)
  shadow(at(1.5),0,z,3.5,1.98,.5,.3)
  pad(x+dir*matLength/2,0,z,matLength,matHeight,matWidth,entry.landing?rgb(entry.landing):blue)
  top(x+dir*2,matHeight+.004,z,4,2,rgb(entry.zoneB??'#f7b82e'))
  top(x+dir*1.95,matHeight+.007,z,2.5,1,red)
  pad(x+dir*(matLength+1),0,z,2,.2,matWidth,rgb(entry.mat),blue)
  shadow(x+dir*4,0,z,8,3,.45)
}

// Portraits have real floor coordinates and face the station. Their
// feet, a folded throw mat and a shadow anchor them to the same foam.
function official({face,shadow},x,y,z,person,scale,seated=false,mirror=false){
  const [u,v]=officials
  const r=.43*scale,h=(seated?1.347:1.84)*scale
  const rect=[u+person*108+1,v+(seated?235:2),106,seated?170:230]
  if(mirror){rect[0]+=rect[2];rect[2]*=-1}
  const bottom=y-.026,upper=bottom+h
  const c=seated?.81:1
  face([x-r,bottom,z],[x+r,bottom,z],[x+r,upper,z],[x-r,upper,z],
    [c,.99*c,c],rect,[.49,.52,1.02,.96],r)
  if(!seated){
    shadow(x,y,z,.47,.24,.56,.19)
    shadow(x+.065,y,z-.14,.46,.32,.26,.31)
  }
}

function judging(g,entry,x,z,width,height,count,row){
  const {box,front,shadow,top}=g
  const colour=rgb(entry.desk,.85),black=rgb('#101423')
  const step=width/count,y=height+.78
  if(height>0)box(x,0,z-.54,width+.27,height,1.88,black)
  shadow(x,0,z-.54,width+.27,1.88,.53,.34)
  box(x,height,z,width,.755,.74,colour)
  box(x,y-.031,z,width+.04,.045,.78,rgb('#353a49'))
  const panels=Math.ceil(width/8.8)
  if(['barrel','panorama','conference','loop','multiusos'].includes(entry.stand)){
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
    box(position,height+.4,z-.78,.49,.52,.083,black)
    official(g,position,height,z-.59,(i*5+row+entry.year)%8,.97+.049*Math.sin(i),true)
    // Open notebooks, matte backs of scoring terminals and small
    // white placards along the judges' side of the table.
    if((i+row)%3!==2){
      box(position-.128,y+.013,z-.08,.37,.228,.025,rubber)
      front(position-.128,y+.028,z-.065,.352,.191,rail)
      box(position-.128,y+.016,z-.15,.37,.016,.236,black)
    }else top(position-.12,y+.016,z,.32,.23,chalk)
    front(position+.242,y+.009,z+.258,.218,.091,white)
    if((i+row)%4===0)box(position+.33,y+.017,z-.106,.071,.155,.07,rgb('#82bde3'))
  }
}

// Judges stay at their desks. The head of a runway also has an athletes'
// enclosure, and in Ariake there is a bank of flags above the blue partition.
function holdingArea(g,entry){
  const japan=entry.stand==='ariake'
  const x=-20.96,z=-7.39
  const colour=rgb(japan?'#135699':entry.desk,.86)
  g.box(x,0,z,6.26,1.046,.17,colour)
  const team=entry.stand==='acrobats'?[valance[0]+752,valance[1],376,108]:valance
  g.front(x,.13,z+.088,entry.stand==='acrobats'?3.08:6.21,.71,white,team)
  g.shadow(x,0,z,6.45,.35,.55,.29)
  for(const s of ends){
    g.box(x+3.07*s,0,z+.88,.105,.87,1.89,colour)
    g.shadow(x+3.07*s,0,z+.88,.13,1.89,.51,.25)
  }
  // A row of folding chairs. Their top rails and cushions share the
  // lighting on the result boards, with dark rubber shoes on the carpet.
  const seat=rgb(japan?'#9b2234':entry.pad)
  for(let j=0;j<6;j++){
    const u=x-2.19+j*.86,v=z+.89
    for(const s of ends){
      g.rod([u+s*.184,.018,v+.21],[u+s*.184,.86,v-.22],.017,rail,4)
      g.rod([u+s*.184,.018,v-.19],[u+s*.184,.44,v+.18],.016,silver,4)
    }
    g.box(u,.414,v,.475,.056,.43,seat)
    g.box(u,.59,v-.21,.474,.30,.065,seat)
    g.shadow(u,0,v,.54,.51,.52,.19)
  }
  official(g,x-1.96,0,z+1.78,[0,2,6,3][entry.edition%4],1)
  official(g,x+1.63,0,z+1.81,japan?5:[1,5,7][entry.edition%3],.978,false,true)
  if(japan){
    drape(g,x,.02,z-.26,9.23,5.57,rgb('#273050'))
    g.rod([x-3,4.3,z],[x+3,4.3,z],.028,silver)
    for(const [i,id] of [16,17,1,7,0,3,28].entries()){
      flag(g,x+(i-3)*.827,4.24,z,.74,1.58,id,true)
    }
  }
}

// A fixed broadcast position outside the run-up with a grey lens hood,
// viewfinder and three splayed feet. The operator looks along the court.
function camera(g,x,z){
  const graphite=rgb('#232639')
  const dir=x<0?1:-1
  for(const a of [0,2.094,4.189]){
    const u=Math.cos(a),v=Math.sin(a)
    g.rod([x+.51*u,.017,z+.51*v],[x+.064*u,1.32,z+.064*v],.026,graphite)
    g.rod([x+.43*u,.25,z+.43*v],[x,.17,z],.011,rail,4)
    g.shadow(x+.51*u,0,z+.51*v,.104,.11,.62,.08)
  }
  g.box(x,1.26,z,.244,.153,.227,rubber)
  g.box(x,1.4,z,.48,.223,.184,graphite)
  g.box(x-.095*dir,1.624,z,.193,.127,.19,rail)
  g.box(x+.29*dir,1.412,z,.24,.185,.222,silver)
  g.box(x+.431*dir,1.397,z,.1,.226,.25,rubber)
  g.rod([x-.09*dir,1.37,z+.081],[x-.294*dir,1.192,z+.144],.019,rubber)
  g.shadow(x,0,z,.79,.62,.35,.33)
  official(g,x-.41*dir,0,z+.012,4,1,false,dir<0)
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
  const {mini,strip}=plan
  const dye=rgb(entry.pad)
  const [near,far,marshal]=crews[entry.stand]??[
    [1,3,7,5,2,0,6][entry.edition%7],[3,7,1,0,5,6,2][entry.edition%7],
    [6,1,2,7,0,3,5][entry.edition%7]]
  if(mini){
    // The approach, hurdle and landing are all clear. Keep all figures
    // on the far side of the one-metre run-up and its two-metre side mats.
    official(g,-15.73,0,-1.62,marshal,1.02)
    official(g,2.72,0,-2.196,entry.stand==='ariake'?1:near,1,false,entry.pair<0)
    official(g,9.61,0,-1.86,far,1.03)
    g.pad(mat-.79,.202,-1.46,1.42,.12,.75,dye)
    holdingArea(g,entry)
    camera(g,-16.14,-5.75)
    if(entry.stand!=='ariake')judging(g,entry,-19.48,-10.6,7.87,.23,7,1)
    judging(g,entry,15.15,-9.5,8.8,.23,8,0)
    if(plan.judges)judging(g,entry,-3.7,-3.37,10.6,0,9,1)
  }else{
    official(g,-1.74,foam,-2.72,near,1.022,false,near===1||near===7)
    official(g,1.86,foam,-2.67,far,.978,false,far===2||far===5||far===6)
    // The throw mat sits across the near edge of the far trampoline.
    // Its leading lip projects slightly over the pad into the aisle.
    const x=-1.49,y=TRAMPOLINE.height+.095,z=-3.78
    g.pad(x,y,z,1.49,.131,.73,dye,shade(dye,.65))
    for(const s of ends){
      g.box(x+.42*s,y+.022,z+.373,.041,.09,.019,shade(dye,.38))
      g.box(x+.42*s,y+.01,z+.39,.20,.026,.031,rubber)
    }
    g.front(x,y+.034,z+.367,.31,.053,silver)
    g.shadow(x,foam,-3.12,1.49,.61,.18,.20)
    official(g,3.43,foam,-7.61,marshal,1)
    if(entry.pair)official(g,entry.pair-Math.sign(entry.pair)*2.13,foam,-2.71,near,1.01)
    camera(g,entry.pair>0?-6.65:6.67,-6.76)
    if(plan.judges)judging(g,entry,-2.36,6.02,10.6,0,9,1)
    if(['barrel','panorama','lightGrid'].includes(entry.stand)){
      judging(g,entry,-.3,-11.5,17.5,.33,13,0)
      judging(g,entry,-.42,-13.68,15.8,.99,11,2)
    }else if(strip===null||strip>0){
      judging(g,entry,.4,-11.62,15.5,.41,12,1)
    }else{
      judging(g,entry,-1.1,-16.24,14.18,.83,11,0)
    }
  }
  if(mini)chalkStand(g,-20.77,0,-1.04)
  else chalkStand(g,4.79,foam,-4.05)
}

export function fieldOfPlay(g,entry,sport){
  const plan=layout(entry,sport)
  surrounds(g,plan,entry)
  const dye=rgb(entry.pad,.91)
  for(const {x,z} of plan.beds)trampoline(g,x,z,dye)
  if(plan.strip!==null)tumbling(g,plan,entry)
  if(plan.secondary!==null)doubleMini(g,plan.secondary,entry)
  if(entry.stand==='loop'){
    // These are floor markings, so they stay on the carpet in the
    // angled view and disappear behind the apparatus in a low shot.
    if(plan.mini)g.top(-9.35,.006,-1.32,5.74,1.2,white,[gate[0],gate[1]+40,92,37])
    else{
      g.top(10.66,.006,-4.2,6.21,1.62,white,[gate[0],gate[1],92,37])
      g.top(8.74,.006,-12.02,5.97,1.52,white,[gate[0],gate[1]+40,92,37])
    }
  }
  officialsArea(g,entry,plan)
}
