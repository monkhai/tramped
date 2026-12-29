import {platformPad} from '../arenas/platforms.js'
import {backdrop,valance,rgb,gate,banner} from './scenery.js'
import {rowSpacing} from './competition.js'
import {championship} from './format.js'

// The end stage takes the space normally occupied by perimeter signs.
// The remaining strip below the eight judges holds the ten small boards.
const led=[[16,12,576,360],[608,12,576,360]]
const skirt=[1200,12,700,360]
const plaque=i=>[1168+170*(i%5),714+51*Math.floor(i/5),162,41]
const white=rgb('#f4f6ff'),steel=rgb('#a2a8b6'),black=rgb('#12111a')
const even=[1,1,1,1]

// Final totals from the official results, 1 December. They only appear
// on the lateral screens at the far end, independent of the live score.
const results=[
  [['CHN',61.705],['BLR',61.520],['CHN',61.050],['RUS',60.465],['JPN',59.785],['JPN',58.930],['RUS',57.750],['FRA',42.935]],
  [['JPN',55.860],['JPN',55.225],['CAN',54.820],['CHN',54.705],['FRA',54.420],['GBR',54.090],['CAN',53.450],['RUS',6.285]]
]
const boards=['SHIMIZU','NOMURA','TOKIO','FUJITSU','VTB','FIG','PASONA','Mizuno','INTEC','V-CUBE']

function sign(c,i,w,h){
  c.fillStyle='#faf9fb'
  c.fillRect(0,0,w,h)
  c.textAlign='center'
  c.fillStyle=i===3||i===6?'#c12639':i===4||i===7?'#145188':'#252835'
  c.font=(i===7?'italic ':'')+(i===2||i===6?500:700)+' '+h*(i===4?.6:.46)+'px Arial, sans-serif'
  if(i===4){
    c.fillStyle='#127ab3'
    for(let j=0;j<3;j++)c.fillRect(w*(.13-.023*j),h*(.24+.105*j),w*.17,h*.063)
  }
  if(i===9||i===8){
    c.fillStyle=i===9?'#e27633':'#25808a'
    c.beginPath()
    c.moveTo(.07*w,.5*h);c.lineTo(.15*w,.24*h);c.lineTo(.23*w,.5*h);c.lineTo(.15*w,.76*h)
    c.fill();c.fillStyle='#292333'
  }
  c.fillText(boards[i],i>=8||i===4?w*.59:w*.5,h*(i===2?.56:.66),i>=8||i===4?w*.65:w*.88)
  if(i===2){
    c.font='500 '+h*.19+'px Arial, sans-serif'
    c.fillText('INKARAMI',w*.5,h*.8,w*.75)
  }
}

const flags={CHN:17,BLR:37,JPN:16,RUS:15,FRA:1,CAN:25,GBR:28}

// The short manufacturer's patch is printed directly on the blue vinyl.
// The second mark belongs to the floor blocks, just above the carpet.
const patch=[gate[0],gate[1],92,30],edgeMark=[gate[0],gate[1]+42,92,33]
export function tokyoTrim(g,plan){
  // The low rails on the white lane have the same small repeat as
  // the floor mats. Its end changes when looking from Double Mini.
  for(let i=0;i<11;i++){
    const x=plan.trackEnd-plan.finish*(1.1+2.27*i)
    g.front(x,.049,plan.strip+1.028,.52,.113,white,edgeMark)
  }
  for(const x of plan.columns){
    for(const s of [-1,1]){
      for(const z of [plan.z,plan.z-rowSpacing]){
        g.front(x+s*platformPad.x,platformPad.y-.091,z+platformPad.width/2+.006,
          .91,.176,white,patch)
      }
      for(const dz of [3.55,-rowSpacing+3.55]){
        for(const u of [2.18,5.11]){
          g.front(x+s*u,.032,plan.z+dz+.003,.62,.124,white,edgeMark)
        }
      }
    }
  }
}

export function tokyoArt(tile,drawFlag){
  tile(patch,(c,w,h)=>{
    c.fillStyle='#125bb0'
    c.fillRect(0,0,w,h)
    c.fillStyle='#03285b'
    c.fillRect(0,0,4,h);c.fillRect(w-4,0,4,h)
    c.textAlign='center'
    c.font='italic bold 21px Arial, sans-serif'
    c.lineWidth=1.7;c.strokeStyle='#e6f0ff'
    c.strokeText('EUROTRAMP',46,23,73)
    c.fillStyle='#3472b1'
    c.fillText('EUROTRAMP',46,23,73)
  })
  tile(edgeMark,(c,w,h)=>{
    c.fillStyle='#153982';c.fillRect(0,0,w,h)
    c.strokeStyle='#f3724f';c.lineWidth=6
    for(const x of [11,81]){
      c.beginPath();c.ellipse(x,16,6.9,10,0,0,Math.PI*2);c.stroke()
    }
    c.fillStyle='#eceffd';c.textAlign='center'
    c.font='italic bold 16px Arial, sans-serif'
    c.fillText('SPIETH',46,23,37)
  })
  boards.forEach((_,i)=>tile(plaque(i),(c,w,h)=>sign(c,i,w,h)))
  tile(valance,(c,w,h)=>{
    const order=[9,8,6,2,7,0,1,4,5,3,6,2,7,8,9,4,5,3,1,0]
    c.scale(1,h/32)
    for(const i of order){
      sign(c,i,w/order.length+1,32)
      c.translate(w/order.length,0)
    }
  })
  for(const [n,screen] of led.entries())tile(screen,(c,w,h)=>{
    c.fillStyle='#090e17';c.fillRect(0,0,w,h)
    c.fillStyle='#03527b';c.fillRect(0,0,w,45)
    c.fillStyle='white';c.textAlign='left'
    c.font='bold 24px Arial, sans-serif'
    c.fillText((n?'Women’s':'Men’s')+' Trampoline · Final',18,30)
    for(const [i,[nation,total]] of results[n].entries()){
      const y=48+33*i
      c.fillStyle=i%2?'#102742':'#0d1725';c.fillRect(12,y,552,31)
      c.fillStyle='#1588b4';c.fillRect(12,y+31,552,2)
      c.fillStyle='#d1f1fb';c.font='600 23px Arial, sans-serif'
      c.fillText(i+1,24,y+24)
      c.fillText(nation,142,y+24)
      c.fillText(total.toFixed(3),454,y+24)
      c.fillStyle='#2283bf';c.fillRect(217,y+12,210*total/62,8)
      c.save()
      c.translate(66,y+4)
      c.scale(.625,.575)
      drawFlag(c,flags[nation])
      c.restore()
    }
    c.fillStyle='#efeefb';c.font='600 25px Georgia, serif'
    c.textAlign='center';c.fillText('LONGINES',w/2,h-9)
  })
  title(tile)
}

// Small vector motifs for the venue screens and the press-side flags.
// Keep a consistent line weight as the title moves from screen to skirt.
function globe(c,x,y,r,ink){
  c.save()
  c.translate(x,y)
  c.scale(r,r)
  c.fillStyle='#efedf4'
  c.beginPath();c.arc(0,0,1,0,Math.PI*2);c.fill()
  c.strokeStyle=ink
  c.lineWidth=.018
  for(const scale of [1,.9,.66,.35]){
    c.beginPath();c.ellipse(0,0,scale,1,0,0,Math.PI*2);c.stroke()
  }
  c.save()
  c.beginPath();c.arc(0,0,1,0,Math.PI*2);c.clip()
  for(let j=-6;j<=6;j++){
    c.beginPath();c.moveTo(-1,j*.14);c.quadraticCurveTo(0,j*.19,1,j*.14);c.stroke()
  }
  c.restore()
  c.fillStyle='#fbf6f6'
  c.fillRect(-.55,-.22,1.1,.44)
  c.fillStyle='#c83e4b'
  c.font='italic bold .43px Georgia, serif'
  c.textAlign='center'
  c.fillText('FIG',0,.15,.97)
  c.restore()
}

function emblem(c,x,y,r,ink){
  c.save()
  c.translate(x,y)
  c.scale(r,r)
  c.lineCap='round'
  c.strokeStyle='#d5ac55';c.lineWidth=.084
  c.beginPath();c.arc(0,0,.91,-.99,4.26);c.stroke()
  c.lineWidth=.174;c.strokeStyle=ink
  c.beginPath();c.moveTo(-.43,-.89);c.bezierCurveTo(1.37,1.46,-1.1,.72,-.46,-.15);c.stroke()
  c.fillStyle='#c63050'
  c.beginPath();c.arc(.22,-.675,.169,0,2*Math.PI);c.fill()
  c.beginPath()
  c.moveTo(-.3,-.65);c.quadraticCurveTo(.18,-.3,.94,-.96)
  c.quadraticCurveTo(.29,-.29,.58,.73);c.lineTo(.31,.33)
  c.quadraticCurveTo(.18,-.24,-.3,-.65);c.fill()
  c.restore()
}

function title(tile){
  for(const surface of [backdrop,skirt])tile(surface,(c,w,h)=>{
    const strip=surface===skirt,ink=strip?'#ffffff':'#183252'
    c.fillStyle=strip?'#006d9c':'#eceff7';c.fillRect(0,0,w,h)
    c.scale(w/320,h/140)
    emblem(c,55,69,46,'#1c3056')
    globe(c,267,69,41,'#38466a')
    c.fillStyle=ink;c.textAlign='center'
    for(const [line,y,size] of [['34th  FIG',42,15],['TRAMPOLINE',60,17],
      ['GYMNASTICS',77,17],['WORLD CHAMPIONSHIPS',90,9],['TOKYO 2019',109,14]]){
      c.font='bold '+size+'px Arial, sans-serif'
      c.fillText(line,162,y,108)
    }
    c.fillRect(111,93,102,1.5)
  })
  tile(banner(33),(c,w,h)=>{
    c.fillStyle='#133688';c.fillRect(0,0,w,h)
    globe(c,w/2,h/2,11,'#313e6c')
  })
  tile(banner(34),(c,w,h)=>{
    c.fillStyle='#f5f6fe';c.fillRect(0,0,w,h)
    emblem(c,w/2,h/2,12,'#1c3056')
  })
}

function stage(g,side,z){
  // Screen order and the staircase reverse together as the camera
  // crosses to the Double Mini side. Keep the printing readable.
  function panel(x,y,u,w,h,dye,texture){
    const a=z+side*(u-w/2),b=z+side*(u+w/2)
    g.face([side*x,y,a],[side*x,y,b],[side*x,y+h,b],[side*x,y+h,a],dye,texture,even)
  }
  g.box(side*29.1,0,z,.24,14.2,33.6,black)
  for(let i=-1;i<=1;i++){
    const u=i*9.99,w=i?7.81:9.68,h=i?4.73:5.68
    g.box(side*28.6,9.64-h,z+side*u,.43,h+.19,w+.19,rgb('#06070b'))
    panel(28.37,9.73-h,u,w,h,white,i?led[(1+i)/2]:backdrop)
    for(const d of [-2.64,2.64]){
      g.rod([side*28.71,9.75,z+side*(u+d)],[side*28.71,14.2,z+side*(u+d)],.028,steel)
    }
  }
  g.box(side*28.2,0,z,1.46,2.63,32.85,rgb('#0676a9'))
  g.box(side*28.19,2.63,z,1.52,.085,32.86,rgb('#c72040'))
  for(const s of [-1,1])panel(27.454,.12,s*6.96,6.74,2.36,white,skirt)
  for(let j=0;j<13;j++){
    const x=side*(27.42-.265*j),y=2.51-.199*j
    g.box(x,y,z,.275,.075,3.58,rgb('#1b344a'))
    for(const v of [-1,0,1])g.box(x,y-.119,z+v*1.68,.091,.26,.063,black)
  }
  for(const v of [-1,0,1]){
    g.rod([side*27.43,2.55,z+v*1.69],[side*23.99,.01,z+v*1.69],.06,black)
  }
  for(let i=-7;i<=7;i++)if(i){
    g.box(side*27.92,2.704,z+2.11*i,.27,.19,.28,black)
  }
}

// The opposite grandstand is visible from the Double Mini lane. The
// white covers step up in triples along the press side. Keep the timber
// seats, spectators and blue rail of the lower bank exposed below them.
function pressSide(g,flag){
  const step=rgb('#797688'),fabric=rgb('#ddd9e0'),cap=rgb('#aca8bc')
  g.front(0,7.1,-34.7,59,5.92,black)
  for(let bay=-3;bay<=3;bay++){
    const x=8.4*bay
    for(let row=0;row<5;row++){
      const z=-25.91-1.61*row,y=7.38+.829*row,h=.836
      const ends=(row===0&&Math.abs(bay)%2===1)||(row===4&&Math.abs(bay)===3)
      const width=ends?4.7:7.12
      const light=.63-.07*row-.039*Math.abs(bay)
      g.front(x,y,z,width,h,fabric,null,[light*.67,light*.62,light,light*.92])
      g.top(x,y+h,z-.81,width,1.65,cap,null,[light,light,light*.43,light*.43])
      g.front(x,y+h-.05,z+.01,width,.041,step)
      for(const s of [-1,1])g.front(x+s*width*.25,y,z+.008,.016,h,step)
      if(bay<3){
        for(let j=0;j<4;j++){
          g.front(x+4.2,y+j*.207,z-.4*j,1.28,.211,step)
          g.top(x+4.2,y+(j+1)*.207,z-.4*j-.2,1.28,.406,cap)
        }
      }
    }
  }
  for(const sign of [-1,1]){
    for(const y of [7.6,7.92,8.24]){
      g.rod([sign*2.03,y,-25.19],[sign*27.6,y,-25.19],.022,steel)
    }
    for(let i=0;i<16;i++)g.rod([sign*(2.06+1.7*i),7.21,-25.2],[sign*(2.06+1.7*i),8.26,-25.2],.021,steel)
  }
  g.rod([-4.09,13.51,-29],[4.09,13.51,-29],.027,black)
  for(const [x,n] of [[-2.08,33],[0,16],[2.08,34]])flag(g,x,13.44,-28.95,1.86,1.08,n)
}

function finalsSide(g,flag){
  // Floating flags above the upper bank follow the actual finals order.
  const order=[16,0,1,5,27,12,20,15,9,4,18,8,26,2,3]
  g.rod([-11.5,13.19,-29.21],[11.5,13.19,-29.21],.033,black)
  for(const [i,n] of order.entries())flag(g,(i-7)*1.52,13.12,-29.21,1.5,.97,n)
  for(const [x,n] of [[-18.6,4],[-11.43,31],[-2.34,8],[.16,16],[1.83,16],[6.04,16],[14.15,28]]){
    flag(g,x,5.4,-25.22,1.46,.92,n)
  }
}

export function ariake(g,plan,flag,drape){
  const blue=rgb('#064794'),lining=rgb('#138ac8')
  // The separate plaques hang from the spectator balustrade. Its
  // lower edge clears the white podium fascia even in a low shot.
  const rail=plan.mini?2.12:2.86
  drape(g,0,.01,-17.17,56,rail-.03,blue)
  g.rod([-28,rail,-17.09],[28,rail,-17.09],.023,steel)
  for(let i=0;i<10;i++){
    const x=(i-4.5)*3.57
    g.front(x,rail-.55,-17,2.13,.54,white,plaque(i),even)
  }
  if(plan.mini)pressSide(g,flag)
  else finalsSide(g,flag)
  if(!plan.mini){
    // Continuous sponsor stock covers the grey riser behind both tables.
    g.box(0,0,-16,31.8,1.15,1.46,rgb('#aca5a6'))
    g.front(0,.23,-15.266,31.8,.084,steel)
    g.front(0,1.055,-15.266,31.8,.095,rgb('#323956'))
    g.box(0,1.15,-16,31.8,.74,1.46,white)
    g.front(0,1.15,-15.262,31.8,.74,white,valance,even)
    for(let j=0;j<7;j++)g.box(16.6,.995-.16*j,-16.64+j*.267,1.24,.135,.27,steel)
    for(const x of [16,17.2])g.rod([x,2.01,-16.71],[x,.76,-14.9],.032,steel)
  }
  for(const side of [-1,1]){
    g.box(side*22.6,0,-14.78,9.94,1.1,.124,lining)
    g.shadow(side*22.6,0,-14.78,9.94,.19,.24)
    for(const x of [19.34,25.1]){
      g.box(x*side,0,-16.36,1.31,1.42,.95,black)
      for(let j=0;j<3;j++)g.box(x*side,1.43+.27*j,-16.36,1.16,.244,.74,black)
    }
  }
  // The floor is anchored to the playable apparatus in each sport, but
  // the stage is on the same end and centred between the two long rails.
  const side=plan.endSide
  const z=plan.endZ+plan.rear-championship.rear
  stage(g,side,z)
  g.box(-28.44*side,0,z,.18,1.06,33.42,lining)
}
