import {championship} from './format.js'
import {oldPetersburg} from './skk.js'
import {ariake} from './ariake.js'
import {backdrop,valance,soffit,banner,gate,rgb,shade,mural,resultsPanel} from './scenery.js'
import {europeans} from '../arenas/catalog.js'

const white=rgb('#f0f4ff'),steel=rgb('#a7b3bd'),black=rgb('#111725')
const bulb=rgb('#ffe7c8',1.45),cool=rgb('#e4f6ff',1.5)
const even=[1,1,1,1]

// These are the back wall and balcony in the TV view. The raked seats
// recede to z = -25.7 at the first landing. Mount the balcony rail just
// in front of them, so the aisle stays put during a pan down the runway.
function rail(g,y,z,width,bright){
  for(const h of [.055,.51,.99])g.rod([-width/2,y+h,z],[width/2,y+h,z],.034,bright)
  for(let i=-10;i<=10;i++){
    const x=width*i/20
    g.rod([x,y,z],[x,y+1,z],.032,bright)
  }
}

function fascia(g,y,z,col,print=false,height=.95){
  g.box(0,y,z,56,height,.39,rgb(col))
  g.box(0,y+height,z,56,.067,.46,steel)
  g.box(0,y-.045,z,56,.048,.54,black)
  for(let i=-3;i<=3;i++){
    const x=i*8
    if(print){
      const scale=.68+.15*Math.cos(2*i)
      g.front(x,y+.03,z+.199,7.986,height-.055,shade(white,scale),valance)
    }
    g.box(x-3.985,y,z+.195,.032,height,.019,black)
  }
}

// A strip of cloth, with reflected light in the raised fibres, bends
// between the two clips that hold it. Flags over the upper tier have
// a wider spacing than the single band along the edge of a balcony.
export function flag(g,x,y,z,w,h,n,vertical=false){
  const [u,v,du,dv]=banner(n)
  const cols=9
  function edge(j,top){
    const t=j/cols
    return [x+(t-.5)*w,y-(top?0:h+.04*Math.sin(t*Math.PI)),
      z+.029*Math.cos(t*17+n)+.034*Math.sin(t*8+n)+(top?0:.051)]
  }
  const light=j=>.72+.18*Math.cos(n+j*1.72)+.06*Math.sin(.5*j+n*.3)
  for(let i=0;i<cols;i++){
    const a=edge(i,0),b=edge(i+1,0),c=edge(i+1,1),d=edge(i,1)
    const l=light(i),r=light(i+1)
    if(vertical){
      g.face(d,a,b,c,white,[u,v+(cols-1-i)*dv/cols,du,dv/cols],[l,l*.73,r*.73,r])
    }else g.face(a,b,c,d,white,[u+i*du/cols,v,du/cols,dv],[l*.73,r*.73,r,l])
  }
}

function flags(g,entry,top,z,pitch=1.88){
  const daytona=entry.stand==='raceway'
  const vertical=daytona||entry.stand==='panorama'||entry.stand==='baku'||entry.stand==='acrobats'
  const order=daytona?[26,29,30,23,31,11,19,10,24,0,25,17,27,2,13,1]:
    entry.series===europeans?[11,19,10,0,27,2,13,1,3,28,14,21,6,5,12,20,22,15,7,4,9,18,8]:
    [1,28,13,11,19,10,0,27,2,3,7,9,14,5,6,4,23,31,24,25,17,16,12,18,20,8,26,15,21,22,30,29]
  const h=vertical?1.91:1.05
  const gap=vertical?1.35:pitch
  for(let row=0;row<entry.flags;row++){
    const y=top-(h+.17)*row
    g.rod([-8*gap,y+.045,z],[8*gap,y+.045,z],.037,steel)
    if(!row)for(const x of [-8*gap,0,8*gap])g.rod([x,y+.04,z],[x,y+4.26,z],.011,black,4)
    for(let i=-8;i<8;i++){
      const index=i+8+row*16
      const n=order[(index+(daytona?0:entry.edition*7%order.length))%order.length]
      flag(g,(i+.5)*gap,y,z,.91*gap,h+.014*Math.sin(i*5),n,vertical)
    }
  }
}

// Folded black drops, with narrow highlights on the ridges and wider
// troughs. One continuous hanging cloth replaces the terrace behind it.
export function drape(g,x,y,z,w,h,colour){
  const count=Math.ceil(w*7)
  function pleat(i){
    const a=i*1.13+.42*Math.cos(i*.17)
    const light=(.66+.32*Math.sin(a))*(.74+.34*Math.sin(i*.063))
    return {u:x+w*(i/count-.5),v:z+.12*Math.cos(a),light}
  }
  let a=pleat(0)
  for(let i=1;i<=count;i++){
    const b=pleat(i)
    g.face([a.u,y,a.v],[b.u,y,b.v],[b.u,y+h,b.v],[a.u,y+h,a.v],colour,null,
      [a.light,b.light,b.light*.5,a.light*.5])
    a=b
  }
}

function beam(g,y,z,w){
  const a=shade(steel,.7),b=shade(steel,.43)
  for(const dy of [0,.47])g.rod([-w/2,y+dy,z],[w/2,y+dy,z],.052,a)
  const bars=Math.floor(w/.6)
  for(let i=0;i<bars;i++){
    const x=w*(i/bars-.5),dy=(i%2)*.47
    g.rod([x,y+dy,z],[x+w/bars,y+.47-dy,z],.03,b,5)
  }
}

function stripLights(g,y,z,count,step,length,glow){
  for(let i=0;i<count;i++){
    const x=(i-(count-1)/2)*step
    g.box(x,y-.15,z,length+.093,.178,.31,black)
    g.front(x,y-.135,z+.158,length,.107,glow,null,even)
    g.face([x-length/2,y-.152,z-.14],[x+length/2,y-.152,z-.14],
      [x+length/2,y-.152,z+.14],[x-length/2,y-.152,z+.14],glow,null,even)
  }
}

function screen(g,x,y,z,w,h,texture=backdrop){
  g.box(x,y-.087,z-.14,w+.18,h+.17,.26,rgb('#182032'))
  g.front(x,y,z,w,h,white,texture,even)
}

// A suspended four-sided scoreboard over the apron. Keep the cables
// vertical and give each side its own perspective, also from the end.
function cube(g,x,texture=backdrop){
  const y=7.82,z=-10.78,half=2.1,h=2.55
  const point=(i,d,v)=>{
    const a=.44+i*Math.PI/2
    return [x+d*Math.sin(a),y+v,z+d*Math.cos(a)]
  }
  for(let i=0;i<4;i++){
    const k=i+1
    g.face(point(i,half,0),point(k,half,0),point(k,half+.41,h),point(i,half+.41,h),
      rgb('#ebf6ff',.92),texture,even)
    g.rod(point(i,half,0),point(i,half+.41,h),.077,black)
    for(const [top,r] of [[0,half],[h,half+.41]])g.rod(point(i,r,top),point(k,r,top),.105,black)
    g.rod(point(i,half+.41,h),point(i,half+.41,8.98),.024,black,4)
  }
  g.face(...[3,2,1,0].map(i=>point(i,half,0)),black)
}

// The floor can be watched from either end. The entrance set sits
// outside the run-up at one end of the hall, the end screen at the other.
function endWall(g,side,w,h,z,texture=backdrop){
  const x=side*28.1
  g.box(x+side*.132,0,z,.254,h+.37,w+.45,black)
  const near=z-side*w/2,far=z+side*w/2
  g.face([x,.18,near],[x,.18,far],[x,h+.18,far],[x,h+.18,near],
    white,texture,even)
}

// Large physical features replace the suites in halls without a
// second bank. Shading is continuous through the arch and at each bay.
function panelling(g,y,z,h,ink,w=3.5){
  const count=Math.ceil(27/w)
  for(let i=-count;i<count;i++){
    const x=i*w
    const light=u=>.62+.21*Math.cos(u*.67)+.086*Math.cos(u*1.05)
    const a=light(x),b=light(x+w)
    g.front(x+w/2,y,z,w,h,ink,soffit,[a*.45,b*.45,b,a])
    g.box(x,y,z+.1,.089,h,.24,shade(ink,.31))
  }
}

function portimao(g){
  // The steel ribs of the Portimão barrel vault run across the room.
  // The inner curve is inset from the shell by the truss depth.
  const panels=16
  function point(x,j,offset=0){
    // Carry the crown over both pairs and the near-side lanes.
    // Wide looks from behind the near landing, high over the rail.
    const a=2.04*j/panels
    return [x,4.82+(11.12-offset)*Math.sin(a),19.21-(41.75-offset)*Math.cos(a)]
  }
  const metal=rgb('#31282a'),roof=rgb('#eed6c4')
  const level=(i,j)=>.51+.09*Math.cos(i*1.79)+.36*Math.sin(.12*j)+.16*Math.cos(2*i-.65*j)
  for(let k=-7;k<=6;k++){
    const x=k*4.28
    for(let j=0;j<panels;j++){
      g.face(point(x,j),point(x+4.28,j),point(x+4.28,j+1),point(x,j+1),roof,soffit,
        [level(k,j),level(k+1,j),level(k+1,j+1),level(k,j+1)])
      g.rod(point(x,j,.05),point(x,j+1,.05),.107,metal,4)
      g.rod(point(x,j,.48),point(x,j+1,.48),.062,metal,4)
      g.rod(point(x,j,j%2?.48:.05),point(x,j+1,j%2?.05:.48),.042,metal,4)
    }
  }
  fascia(g,3.25,-22.18,'#24232b',false,1.72)
  rail(g,4.96,-22.56,55,steel)
  g.front(5.22,4.08,-21.96,.74,.60,white,gate)
  flag(g,-4.48,5.82,-21.76,1.48,.94,20)
  flag(g,11.72,5.82,-21.76,1.51,.94,2)
  // Off-white rows of air ducts with small halogen cans underneath.
  for(const [y,z] of [[9.25,-15.86],[13.54,-2.98],[14.42,14.34]]){
    g.rod([-27.91,y,z],[27.91,y,z],.264,rgb('#dfd4c6'),12)
    stripLights(g,y-.46,z,13,4.28,.29,bulb)
    for(let i=-11;i<=11;i++){
      const x=i*2.14
      g.rod([x,y,z+.24],[x,y,z+.28],.069,black,8)
      g.box(x,y+.18,z,.03,.57,.028,steel)
    }
  }
}

function windows(g,y,z,gap){
  g.box(0,y-.22,z-.13,55.7,1.24,.18,steel)
  for(let i=-12;i<=12;i++){
    const x=i*gap
    g.front(x,y,z,gap-.079,.67,cool,null,[.51,.61,1.18,1.17])
    g.box(x-gap/2,y-.15,z+.03,.066,.96,.24,black)
  }
}

// The short wall at Multiusos carried a green podium and a large screen.
// The long side was still concrete and glass, with a cantilevered box.
// In 2014 the red equipment was in front of a timber-lined hall instead.
function guimaraes(g,old,end){
  const z=-23.65,y=4.14,top=10.85
  const wall=rgb(old?'#af8970':'#ada895'),beam=rgb(old?'#cabdaf':'#b2ab91')
  const interval=3.62
  for(let i=-8;i<8;i++){
    const x=(i+.5)*interval
    g.front(x,y,z,interval,top-y,wall,null,[.32,.53,.83,.55])
    g.box(x-interval/2,y-.12,z+.14,.29,top-y+.12,.88,beam)
    if(old){
      g.front(x,y+.19,z+.085,2.81,5.46,rgb('#685d68'),null,[.45,.35,1.12,.89])
      g.box(x,y+.16,z+.115,.058,5.53,.086,black)
      g.box(x,y+3.96,z+.115,2.81,.073,.086,black)
      g.box(x,y-.05,z+.17,interval,.21,.22,steel)
    }else{
      g.front(x,9.58,z+.02,interval,1.21,cool,null,[.35,.73,.88,1.33])
      g.front(x+.73,y+.69,z+.15,.43,.8,white,gate)
    }
  }
  if(old){
    fascia(g,3.47,z+.66,'#19513c',true,.83)
    panelling(g,.04,-17.76,1.73,rgb('#ba7747'))
    // Swags of off-white cloth under the ceiling, hung at the pitch
    // of the glazing. Four sections are enough from floor level.
    for(let j=-8;j<8;j++)for(let i=0;i<4;i++){
      const u=(j+i/4)*interval,v=u+interval/4
      const a=top-.53*Math.sin(i*Math.PI/4),b=top-.53*Math.sin((i+1)*Math.PI/4)
      const cloth=rgb('#ece2ca')
      for(let k=0;k<4;k++){
        const lift=level=>3.5*Math.sin(level*Math.PI/5)
        const x=z+k*15
        g.face([u,a+lift(k),x],[v,b+lift(k),x],[v,b+lift(k+1),x+15],[u,a+lift(k+1),x+15],
          cloth,null,[.62,.74,.91,.85].map(f=>f*(.64+i*.09)))
      }
    }
    for(const d of [-19.4,-12.93])stripLights(g,10.15,d,16,interval,.61,bulb)
    // The municipal lettering, flag and score display were on the
    // timber end wall, behind the beginning of the red run-up.
    for(let i=-5;i<=5;i++){
      const x=i*3.04
      end.front(x,.01,-28.14,3.04,4.45,rgb('#995e38'),null,[.76,.52,.8,.97])
      end.box(x,4.46,-28.15,3.03,6.28,.31,rgb('#383343'))
      end.box(x-1.52,4.43,-27.86,.21,6.46,.78,beam)
      end.box(x,8.43,-27.89,3.02,.05,.13,steel)
    }
    end.front(0,3.64,-28.09,10.43,.82,white,[12,396,1132,96])
    flag(end,-6.08,4.49,-27.94,1.64,1.03,20)
    end.box(4.63,5.13,-27.62,5.9,2.31,.23,black)
    end.front(4.63,5.19,-27.5,5.74,2.17,white,[12,504,1132,372],even)
    for(const x of [1.91,7.34])end.rod([x,7.38,-27.68],[x,10.84,-27.68],.034,steel)
    for(const [i,n] of [28,1,3,13,10,19].entries())flag(end,6.2+i*1.53,4.41,-27.83,1.43,.76,n)
  }else{
    fascia(g,3.74,z+.32,'#57423e',false,.65)
    const x=6.63
    g.box(x,7.68,z+1.08,14.32,3.15,3.01,rgb('#70695e'))
    for(let i=-3;i<4;i++){
      const u=x+i*1.97
      g.front(u,8.04,z+2.6,1.91,2.25,rgb('#1c1921'),null,[.39,.54,.97,.79])
      g.box(u-.8,7.86,z+2.62,.06,2.55,.12,black)
    }
    for(let i=0;i<4;i++)g.box(x-6+i*4,4.31,z+1.36,.37,3.38,.42,beam)
    g.front(0,top,z,58,4.31,rgb('#383742'),null,[.63,.54,.22,.19])
    roof(g,14.93,rgb('#91919d'))
    for(let i=-3;i<=3;i++)for(let j=0;j<5;j++){
      const u=i*7.58,v=j*7.84-18
      g.box(u,14.82,v,.59,.092,.58,black)
      g.box(u,14.807,v,.51,.014,.5,cool)
    }
    for(const d of [-20.56,-11.25])stripLights(g,10.47,d,13,4.2,.43,cool)
    // Two green stair flights, a rostrum and the central opening.
    const turf=rgb('#1ba945')
    end.box(0,0,-27.1,14.82,.77,1.96,rgb('#111d3e'))
    end.box(0,.77,-27.1,14.82,.046,1.96,turf)
    for(const side of [-1,1]){
      for(let i=0;i<5;i++)end.box(3.32*side,0,-24.77-.301*i,1.89,.163*(i+1),.3,turf)
      end.box(4.21*side,.82,-27.51,5.66,2.15,1.02,rgb('#101943'))
      end.front(4.21*side,1.09,-26.99,5.37,.96,white,valance)
      end.front(6*side,.13,-26.11,2.37,.462,white,valance)
    }
    for(const [i,h] of [[-1,.31],[0,.53],[1,.21]])end.box(i*1.07,.82,-26.55,1.06,h,.71,white)
  }
}

function rimini(g){
  // The clerestory runs below recessed, diamond-shaped timber coffers.
  // Push the centre joint into the roof to catch the window light on
  // the lower edges of each cell when the camera follows a high jump.
  const y=6.79,z=-23.03
  g.front(0,3.64,z,55.97,3.26,rgb('#94afa6'),null,[.48,.43,.99,1.1])
  windows(g,y,z+.15,2.22)
  fascia(g,3.34,z+.35,'#a9ccae',false,.47)
  const wood=rgb('#886d50'),edge=rgb('#e9c499')
  // Continue the lattice past the centre of the hall. The first rows
  // rise steeply out of the clerestory, then flatten over the floor.
  const height=j=>y+1.04+7.95*Math.sin(Math.min(1,j/7)*Math.PI/2)
  for(let j=0;j<16;j++){
    const a=height(j),b=height(j+1),u=z+3.61*j,v=u+3.61
    const dx=j%2?1.54:0
    for(let i=-11;i<10;i++){
      const l=i*3.08+dx,r=l+3.08,m=l+1.54
      const point=[m,a-.11,u+.24]
      g.face([l,a,u],[r,a,u],[r,b,v],[l,b,v],wood,soffit,[.41,.7,.28,.21])
      for(const x of [l,r]){
        const t=x<m?1:-1
        g.face(point,[x,b-.11,v+.24],[x+.17*t,b+.18,v-.16],[m+.09*t,a+.18,u-.16],
          shade(edge,x<m?.8:.59))
        if(j<7)g.rod(point,[x,b-.11,v+.24],.064,edge,4)
        else g.face(point,[m+.12,a-.11,u+.24],[x+.12,b-.11,v+.24],[x,b-.11,v+.24],edge)
      }
    }
  }
  stripLights(g,y-.23,z+.64,16,3.16,.43,cool)
  for(let i=-4;i<=4;i++){
    const x=6.32*i
    g.rod([x,y+1.73,z+1.32],[x,y-.32,z+1.32],.029,black)
    if(i%2)g.box(x,y-1.44,z+1.32,.44,1.21,.43,black)
    g.front(x,y-.68,z+.29,1.37,.58,cool,null,[.48,.49,1.2,1.2])
  }
  stairwell(g,-3.29,-20.62,1.35,'#768680',false)
  g.front(-3.29,1.46,-20.42,2.07,1.74,cool,null,[.33,.49,.79,.61])
  g.box(-3.29,1.46,-20.41,.052,1.74,.08,black)
  g.box(-3.29,2.58,-20.41,2.08,.045,.08,black)
  // Small team flags tied to the front rail, with a gap over the doors.
  const teams=[28,2,19,3,13,1,21,10,20,5,7,9,0,6,11,18,14,22]
  for(const [i,n] of teams.entries()){
    const x=-16+i*1.61
    if(Math.abs(x+3.29)>1.34)flag(g,x,3.81,z+.74,1.43,.74,n)
  }
  fascia(g,.03,-17.47,'#9575c9',true,1.38)
}

// The Pisuerga roof is much paler than the retractable seating below.
// Use the steel trusses across the upper windows and a lowered service
// beam down the middle, visible in the 2016 synchronised final.
function pisuerga(g){
  const grey=rgb('#b1bcc3'),ink=rgb('#1b2341')
  // Low blue gallery with shallow windows below the unlit upper bank.
  g.front(0,4.84,-23.72,55.8,1.83,rgb('#424159'),null,[.71,.43,.19,.26])
  g.box(0,6.23,-23.65,55.76,.49,.31,rgb('#364779'))
  for(let i=-8;i<=8;i++){
    const x=3.14*i
    g.front(x,5.02,-23.63,2.87,1.13,ink,null,[.84,.39,1.94,2.69])
    for(const offset of [-1.51,0])g.box(x+offset,4.79,-23.568,.082,1.44,.11,grey)
    if(i%3===1)g.box(x,6.02,-23.61,.58,.08,.09,cool)
  }
  rail(g,4.62,-23.49,55,steel)
  for(const x of [-21,-12.6,-4.2,4.2,12.6,21]){
    for(let j=0;j<10;j++)g.box(x,.6+.345*j,-17.49-.82*j,1.01,.072,.121,rgb('#ffd235'))
    g.rod([x+.56,.83,-17.35],[x+.56,4.24,-25.54],.046,white)
  }
  for(const x of [-14.87,14.87]){
    g.box(x,1.75,-22.13,2.71,5.91,2.3,ink)
    g.front(x,4.49,-20.93,2.74,1.49,white,backdrop)
    g.box(x,7.58,-22.13,2.9,.19,2.43,white)
    for(let i=-3;i<=3;i++)flag(g,x+i*1.56,7.56,-20.67,1.44,.77,[7,13,3,28,1,2,0][3+i])
  }
  for(let i=-10;i<10;i++){
    const x=2.8*i
    const roof=i%2?rgb('#ccd0c8'):rgb('#a3a9a2')
    g.face([x,12.16,-24.1],[x+2.8,12.16,-24.1],[x+2.8,12.16,4],[x,12.16,4],
      roof,soffit,[.21,.31,.62,.93])
    g.rod([x,11.99,-23.9],[x,11.99,4],.074,steel,4)
  }
  for(const z of [-21.5,-17.2,-12.9,-8.6,-4.3]){
    g.rod([-28,10.86,z],[28,10.86,z],.067,grey,4)
    g.rod([-28,11.98,z],[28,11.98,z],.074,white,4)
    for(let i=0;i<40;i++){
      const x=-28+1.4*i
      g.rod([x,i%2?10.86:11.98,z],[x+1.4,i%2?11.98:10.86,z],.044,grey,4)
    }
    stripLights(g,11.93,z+.5,10,5.6,3.83,cool)
  }
  g.box(-1.16,10.84,-11.76,1.36,.83,24.35,rgb('#cabfa7'))
  g.box(-1.16,10.82,-11.76,.065,.05,24.32,steel)
}

// The exhibition halls have a low, continuous lid. Draw it at
// depth so light rails retain the right spacing on the approach.
function roof(g,height,colour){
  // A continuous plane above the press balcony. In particular, don't
  // expose the house roof beyond the last row of temporary luminaires.
  for(let i=0;i<16;i++){
    const z=-25+4.1*i
    g.face([-32,height,z],[32,height,z],[32,height,z+4.1],[-32,height,z+4.1],
      colour,null,[.53,.47,.79,.72])
    g.box(0,height-.074,z,64,.077,.108,shade(colour,.37))
  }
  for(let x=-29.4;x<30;x+=4.2)g.box(x,height-.086,7.8,.15,.092,65.6,shade(colour,.62))
}

function odense(g,entry,end){
  panelling(g,4.45,-23.32,7.97,rgb('#95795c'))
  fascia(g,3.31,-22.89,'#242324',false,1.16)
  for(let i=0;i<3;i++)g.front((i-1)*6.17,5.48,-23.01,1.17,2.41,
    shade(white,.79),[gate[0]+31*i,gate[1]+6,30,66])
  drape(g,0,.04,-17.14,55.87,1.69,rgb('#282225'))
  g.rod([-27,1.74,-17.06],[27,1.74,-17.06],.035,steel)
  g.front(0,12.35,-23.32,56,2.83,rgb('#282320'))
  roof(g,14.89,rgb('#50555d'))
  for(let j=-6;j<=5;j++){
    const z=3.5*j
    stripLights(g,13.74,z,16,3.28,1.73,cool)
    // A line of triangulated grey steel under the deck, between
    // every other row of downlights in the low rectangular grid.
    if(j%2)continue
    g.box(0,14.01,z+1.75,56,.13,.15,shade(steel,.38))
    for(let i=0;i<32;i++){
      const x=1.75*i-28
      g.rod([x,i%2?14.81:14.07,z+1.75],[x+1.75,i%2?14.07:14.81,z+1.75],.049,shade(steel,.49),4)
    }
  }
  flags(g,entry,8.92,-21.72)
  // Stadium Arena Fyn's orange AV balcony spans the short side,
  // between two concrete posts. The projection is on the wall to
  // its right, across the corner from the hanging flags.
  const screenCrop=[backdrop[0]+616,backdrop[1]+268,516,212]
  end.front(0,0,-28.95,48,14.92,rgb('#79684e'),null,[.21,.24,.82,.67])
  drape(end,-3.67,.012,-28.76,20.24,3.72,rgb('#202025'))
  end.box(-3.67,3.74,-28.28,20.6,8.31,1.24,rgb('#a93b18'))
  for(const dx of [-8.42,8.42])end.box(-3.67+dx,0,-27.81,.52,3.74,.48,steel)
  for(const x of [-8.84,1.5]){
    end.box(x,3.75,-27.57,10.27,1.46,.2,rgb('#bab6af'))
    for(let i=-2;i<=2;i++)end.front(x+1.97*i,3.8,-27.46,.036,1.41,shade(steel,.46))
  }
  end.front(-3.67,3.76,-27.45,8.83,1.39,white,[backdrop[0],backdrop[1]+278,601,198])
  for(let i=0;i<2;i++)end.front(-8.23+i*9.21,5.28,-27.63,8.8,5.01,white,
    [backdrop[0]+i*522,backdrop[1],511,248])
  end.front(11.87,5.71,-28.91,7.08,4.72,white,screenCrop)
}

function conference(g,farEnd){
  // The LED display is on the short wall. Alongside the track the
  // conference centre has one temporary rake and a tall acoustic wall.
  const z=-24.32
  const blue=rgb('#60768a')
  fascia(g,4.14,z+.32,'#333b48',false,.46)
  rail(g,4.59,z+.16,55,steel)
  for(let i=-7;i<7;i++){
    const x=4.02*(i+.5)
    for(let j=0;j<4;j++){
      const y=4.55+2.17*j
      const band=[.39,.91,1.18,.59,.35]
      const a=band[j],b=band[j+1],hot=i%2===0
      g.front(x,y,z,4.02,2.17,rgb('#a7a29e'),null,
        hot?[a*.46,a,b,b*.46]:[a,a*.46,b*.46,b])
    }
    g.box(x-2,4.53,z+.01,.028,8.82,.057,blue)
    if(i%2===0){
      g.box(x+1.89,8.78,z+.15,.51,.136,.35,black)
      g.front(x+1.89,8.788,z+.33,.36,.061,bulb)
    }
  }
  // Freestanding flags run along the end rail opposite the screen.
  for(let i=0;i<9;i++){
    const x=(i-4)*.84
    farEnd.rod([x,0,-27.28],[x,1.94,-27.28],.019,steel)
    flag(farEnd,x+.28,1.92,-27.26,.52,1.03,[17,23,31,11,10,24,25,3,2][i],true)
  }
  roof(g,13.26,rgb('#21273a'))
  beam(g,11.91,-15.73,55)
  stripLights(g,11.87,-15.77,15,3.6,.77,cool)
}

function navarra(g){
  fascia(g,4.33,-23.84,'#121021',true,.79)
  rail(g,5.18,-24.21,55,steel)
  // The city graphic sits across the short end. A crop of its loop
  // appears on the four faces of the scoreboard over the carpet.
  cube(g,5.86,[backdrop[0]+7,backdrop[1]+8,543,407])
  const concrete=rgb('#857c90'),screen=rgb('#233548')
  for(let i=-5;i<=5;i++){
    const x=5.1*i,z=-25.08
    g.front(x,10.09,z,5.09,3.42,concrete,null,[.38,.21,.41,.62])
    g.box(x-2.52,10.09,z,.13,3.46,.27,screen)
    g.front(x+1.81,10.1,z+.22,.92,3.39,screen)
    g.box(x,10.08,z,5.1,.083,.39,black)
  }
  for(let i=-7;i<=7;i++)g.box(i*3.7,12.37,-15.4,.12,.21,20.1,steel)
  flag(g,-5.1,4.49,-23.48,1.49,.81,7)
  beam(g,11.71,-18.85,53.6)
  stripLights(g,11.68,-18.85,17,3.13,.43,cool)
}

function oceanCenter(g,entry){
  fascia(g,5.74,-23.75,'#dac797',false,1.11)
  for(let i=-1;i<=1;i++){
    const x=.14+i*7.58
    g.front(x,6.01,-23.53,1.98,.57,shade(white,.8),[gate[0],gate[1]+26*(1+i),92,26])
  }
  // Portal C lies at the head of a stair flight, below the cream fascia.
  const x=-6.18,z=-19.95
  const yellow=rgb('#ebbe28')
  g.front(x,1.14,z,3.78,2.64,black)
  g.front(x,3.08,z+.34,3.78,.69,white,backdrop)
  for(const dir of [-1,1]){
    const u=x+dir*1.79
    g.box(u,1.14,z+.12,.204,2.05,.48,shade(yellow,.85))
    g.rod([u,1.58,z+.17],[u,2.22,z+.17],.026,steel)
    g.rod([u,2.22,z+.17],[u,2.81,z-.51],.025,steel)
  }
  for(let j=0;j<5;j++)g.box(x,1.13+j*.155,z+1.47-.32*j,3.39,.16,.33,shade(yellow,.32))
  flags(g,entry,9.61,-18.45,1.38)
  fascia(g,1.07,-17.48,'#191925',true,.74)
}

function sofia(g,entry){
  if(entry.stand==='tricolour'){
    // Qualifying hall in 2017. The video wall and flags were flown on
    // the same truss, several metres in front of a black room divider.
    drape(g,0,0,-19.35,56,13.61,rgb('#312d32'))
    const x=-3.96
    screen(g,x,4.02,-18.75,7.24,5.38)
    flag(g,x-4.94,9.47,-18.68,2.53,5.33,32,true)
    g.front(x+4.97,4.23,-18.69,2.52,5.19,rgb('#1670a3'))
    g.front(x+4.97,5.72,-18.67,2.44,2.23,white,gate)
    beam(g,9.5,-18.66,22.25)
    for(const u of [x-4,x+4]){
      g.rod([u,9.93,-18.66],[u,14,-18.66],.022,black)
      g.box(u,10.23,-18.66,.34,.44,.47,black)
    }
    return
  }
  const old=entry.stand==='sofia'
  fascia(g,4.35,-24.17,'#c0c1bc',false,.59)
  rail(g,4.98,-24.25,55,steel)
  cube(g,old?4.9:-5.1,old?resultsPanel:backdrop)
  if(old){
    flags(g,entry,10.52,-26.33,2.03)
    flag(g,-6.62,11.04,-16.71,2.13,5.54,32,true)
  }
  else{
    flags(g,entry,5.92,-23.59,1.74)
    // The 2022 floor has a deep, freestanding blue surround. Only the
    // top few rows of the lower tier can be seen behind it from the bed.
    g.box(0,.02,-18.22,55.69,3.5,.19,rgb('#152659'))
    g.box(0,3.52,-18.22,55.69,.034,.21,steel)
    for(const i of [-1,0,1])g.front(i*19.35,1.58,-18.12,19.35,1.90,shade(white,.72),valance)
  }
  beam(g,11.31,-17.72,51)
  stripLights(g,11.18,-17.72,15,3.25,.26,cool)
}

// A set faces into the short end of the hall. The drawings are in its
// own local coordinates, with +Z towards the apparatus. Do not mirror
// the fabric, type or staircase when we go around to the DMT runway.
function acrossEnd(g,side,z){
  const turn=([x,y,d])=>[-side*d,y,z+side*x]
  const face=(a,b,c,d,...args)=>g.face(turn(a),turn(b),turn(c),turn(d),...args)
  return {
    face,
    rod(a,b,...args){g.rod(turn(a),turn(b),...args)},
    box(x,y,d,w,h,l,tint){g.box(...turn([x,y,d]),l,h,w,tint)},
    front(x,y,d,w,h,...args){
      const a=x-w/2,b=x+w/2
      face([a,y,d],[b,y,d],[b,y+h,d],[a,y+h,d],...args)
    }
  }
}

function baku(g,entry,end){
  const worlds=entry.stand==='acrobats'
  fascia(g,4.63,-24.24,worlds?'#162438':'#095867',!worlds,1.14)
  if(worlds){
    // The two lines of flags hung over the orange figures on the
    // black end wall. The long side had a dark ribbon and bank covers.
    end.box(0,8.26,-28.22,23.85,4.87,.28,black)
    flags(end,entry,12.68,-27.8)
    for(let i=-3;i<=3;i++){
      const x=i*8.4
      const word=i===0?1:i===-1?0:2
      if(i>=-1&&i<=1)g.front(x,4.75,-24,6.6,.91,shade(white,.77),
        [valance[0]+376*word,valance[1],376,108])
      for(const side of [-1,1])g.box(x+side*3.88,4.61,-23.91,.22,1.17,.15,steel)
    }
    for(const [i,x] of entry.covers.entries()){
      const w=entry.coverWidth/2,tile=i===0?0:1
      g.face([x-w,.66,-17.49],[x+w,.66,-17.49],[x+w,4.46,-23.78],[x-w,4.46,-23.78],
        white,[gate[0]+46*tile,gate[1],46,78],[.65,.57,.76,.92])
    }
    rail(g,5.82,-24.25,55,steel)
    fascia(g,.14,-17.26,'#372074',false,1.15)
    g.box(-2.16,1.29,-17.03,37.8,.15,.1,rgb('#e86a3d'))
  }else{
    flags(g,entry,10.78,-21.33)
    flag(g,-7.57,11.86,-13.85,3.46,5.71,19,true)
    // In 2018 the broad seat covers ran up the rake between the blocks
    // of red, white, blue and green pans on the long wall.
    for(const x of entry.covers){
      const w=entry.coverWidth/2
      g.face([x-w,.64,-17.5],[x+w,.64,-17.5],[x+w,4.3,-23.33],[x-w,4.3,-23.33],
        white,backdrop,[.47,.47,.88,.88])
    }
    fascia(g,1.02,-17.04,'#0b4147',true,.71)
  }
  beam(g,11.99,-13.92,50)
  stripLights(g,11.97,-13.92,17,3.02,.34,cool)
}

function stairwell(g,x,z,y,col,label){
  const ink=rgb(col)
  // The throat is narrower behind the gate, with a white tube
  // overhead and silver handrails framing the flight of stairs.
  g.front(x,y,z-.86,2.34,2.08,rgb('#0b0b12'))
  g.box(x,y+1.99,z-.38,2.29,.085,1.09,shade(steel,.26))
  g.box(x,y+1.78,z-.61,1.05,.026,.22,bulb)
  g.box(x,y,z-.38,2.29,.093,1.09,shade(ink,.16))
  g.box(x,y+2.05,z+.04,2.43,.44,.22,ink)
  if(label)g.front(x,y+2.08,z+.16,.74,.4,white,gate)
  for(const s of [-1,1]){
    const u=x+1.16*s
    g.box(u,y,z-.38,.156,2.07,1.09,shade(ink,.14))
    g.box(u,y,z+.13,.134,2.07,.33,ink)
    g.rod([u,y+.89,z+.25],[u,y-.34,z+2.72],.033,white)
    g.rod([u,y+.54,z+.25],[u,y-.69,z+2.72],.019,steel)
    g.rod([u,y+.89,z+.25],[u,y+.89,z-.45],.033,steel)
    for(let i=0;i<4;i++){
      const v=z+.25+.81*i,a=y+.9-.41*i
      g.rod([u,a-.83,v],[u,a,v],.027,steel)
    }
  }
  for(let j=0;j<9;j++){
    const v=z+.31+j*.29,h=y-j*.145
    g.box(x,h-.082,v,2.24,.15,.304,shade(ink,.42))
    g.front(x,h+.016,v+.154,2.24,.05,shade(ink,.92))
  }
}

export function grandstand(g,entry,plan){
  const s=entry.stand
  const ink=entry.colors[0]
  const endZ=plan.endZ+plan.rear-championship.rear
  const end=acrossEnd(g,plan.endSide,endZ)
  if(s==='skk')return oldPetersburg(g,flag)
  if(s==='panorama'){
    // The continuous print turns through both corners in St Petersburg.
    const centre=(plan.centre-plan.mid)*championship.half/plan.half,half=17.55
    const wall=-17.27
    g.front(centre,.01,wall,2*half,11.41,white,mural.centre)
    for(const side of [-1,1]){
      const edge=centre+half*side,corner=28.66*side
      const a=[edge,.01,wall],b=[corner,.01,-1.54]
      const c=[corner,11.42,-1.54],d=[edge,11.42,wall]
      const crop=side===-1?mural.left:mural.right
      g.face(...(side===1?[a,b,c,d]:[b,a,d,c]),shade(white,.78),crop)
      g.rod([edge,0,-17.25],[edge,11.45,-17.25],.05,steel)
      const x=centre+side*15.6
      g.box(x,2.98,-15.23,3.38,2.29,.14,black)
      g.front(x,3.04,-15.154,3.24,2.17,white,resultsPanel,even)
      g.rod([x,5.25,-15.23],[x,12.12,-15.23],.018,black)
    }
    flags(g,entry,12.71,-12.66)
    // The panorama ends where the inclined wings meet the side
    // curtains. The arch and horseman should each appear only once.
    for(const side of [-1,1]){
      const turn=acrossEnd(g,side,7)
      drape(turn,0,0,-28.69,17,12.86,rgb('#212744'))
    }
    return
  }
  if(s==='conference')conference(g,acrossEnd(g,-plan.endSide,endZ))
  if(s==='loop')navarra(g)

  // These temporary rooms stop below the permanent upper tier.
  // Close the corners between the rake and the shorter ceiling so
  // the upper bank never shows through the sides of the pavilion.
  if(['barrel','multiusos','wood','clerestory','lightGrid','conference'].includes(s)){
    for(const side of [-1,1]){
      const cap=acrossEnd(g,side,7)
      cap.front(0,4.01,-29.14,65,12.2,rgb('#1b1b24'),null,[.63,.51,.29,.26])
      g.front(side*30.49,4.01,-23.82,6.98,12.2,rgb('#22212a'))
    }
  }

  if(s==='barrel')portimao(g)
  if(s==='wood'||s==='multiusos')guimaraes(g,s==='wood',end)
  if(s==='clerestory')rimini(g)
  if(s==='lightGrid')return odense(g,entry,end)
  if(s==='ariake')return ariake(g,plan,flag,drape)
  if(s==='squares'||s==='indoor'){
    fascia(g,3.97,-24.01,ink,s==='squares',.74)
    if(s==='squares'){
      beam(g,10.61,-18.9,53)
      stripLights(g,10.6,-18.9,21,2.54,.48,cool)
      for(const x of [-13.46,13.46])g.box(x,7.67,-18.94,.51,2.87,.66,black)
    }else{
      // Blue advert boards ran along the barrier at carpet level.
      // The upper fascia was bare, with the monitor above it.
      fascia(g,.025,-17.11,'#0063a8',true,1.1)
      screen(g,-8.04,5.98,-23.22,6.91,3.27,resultsPanel)
      rail(g,4.71,-24.05,55,steel)
      drape(end,0,.01,-28.71,36,13.2,rgb('#202433'))
      screen(end,0,3.42,-28.21,8.44,4.36,resultsPanel)
      fascia(end,.025,-28.26,'#0063a8',true,1.1)
      return
    }
  }
  if(s==='scoreCube'||s==='tricolour'||s==='sofia')sofia(g,entry)
  if(s==='acrobats'||s==='baku')baku(g,entry,end)
  if(s==='raceway')oceanCenter(g,entry)
  if(s==='iceberg'){
    // Opposite faces in the finals. C2 and the balcony are behind
    // the tumbling lane from the trampoline camera. Double Mini
    // looks over the beds to the cloth behind the trampoline jury.
    if(plan.mini){
      g.front(0,.02,-16.97,56.52,12.87,white,backdrop,even)
      beam(g,12.71,-16.64,55)
      stripLights(g,12.52,-16.56,27,2.03,.37,cool)
    }else{
      fascia(g,4.74,-24.64,'#d6e3ee',false,.86)
      rail(g,5.56,-24.9,55,steel)
      flags(g,entry,6.39,-24.19,1.66)
      fascia(g,.06,-17.26,'#c4d5ea',true,1.17)
      fascia(g,1.27,-17.24,'#edeced',false,.57)
      stairwell(g,6.7,-21.44,2.17,'#c0d4ee',true)
      stairwell(g,-10.63,-21.44,2.17,'#c0d4ee',false)
    }
    endWall(g,plan.endSide,32.1,12.88,endZ)
    return
  }
  if(s==='pisuerga'){
    fascia(g,4.74,-24.64,'#e0e1ea',false,.86)
    rail(g,5.56,-24.9,55,steel)
    pisuerga(g)
  }
  if(s==='raceway'||s==='wood')return
  if(s==='sofia'){
    end.front(0,.08,-28.51,26.6,7.08,white,backdrop)
    end.box(-13.9,0,-28.52,1.22,7.19,.13,rgb('#0b6096'))
    for(const [i,tone] of ['#f1f4f3','#117458','#b22932'].entries()){
      end.box(13.52+i*.43,0,-28.52,.435,7.18,.13,rgb(tone))
    }
    return
  }
  if(s==='tricolour'){
    drape(end,0,0,-28.61,31,13,black)
    return
  }
  if(s==='scoreCube'){
    // Blue set with a free-standing rostrum and tricolour at its end.
    end.box(0,0,-28.45,28.55,7.32,.52,rgb('#192855'))
    end.front(0,3.09,-28.17,13.14,3.88,white,valance)
    for(const side of [-1,1]){
      end.front(side*10,1.23,-28.17,5.98,2.64,white,backdrop)
      end.box(side*13.69,0,-28.06,.75,7.32,.25,rgb('#08834c'))
    }
    return
  }
  if(['multiusos','loop','barrel','acrobats','conference'].includes(s)){
    drape(end,0,0,-28.55,36,14,black)
  }
  endWall(g,plan.endSide,s==='conference'?26:23.4,s==='acrobats'?8.31:10.58,endZ)
}
