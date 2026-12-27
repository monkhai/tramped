import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {paint} from '../dmt/materials.js'
import {backdrop,ribbon} from './art.js'

// Six distinct rows on one cutout atlas. Each row sits on its own concrete
// step, so nearby seats occlude the next row as the camera rises.
const rows=6,seats=16
function audience(entry){
  const uniforms=['#10223d','#4a6384','#a8b4bc','#4e639a','#314459','#942f4a','#29709b','#173949','#c9cad3']
  const skin=['#cb9374','#dcaf8e','#935f4f','#edb899','#7c5043']
  return paint(1024,rows*144,(c,w,h,random)=>{
    const pick=a=>a[Math.floor(random()*a.length)]
    function rect(x,y,w,h,r,color){
      c.fillStyle=color
      c.beginPath();c.roundRect(x,y,w,h,r);c.fill()
    }
    function oval(x,y,rx,ry,color){
      c.fillStyle=color
      c.beginPath();c.ellipse(x,y,rx,ry,0,0,2*Math.PI);c.fill()
    }
    for(let row=0;row<rows;row++){
      let occupied=false
      for(let i=0;i<seats;i++){
        c.save()
        c.translate(i*64,row*144)
        const color=pick(entry.seats)
        rect(26,110,12,34,1,'#111727')
        rect(2,43,60,81,9,'#0d121e')
        rect(4,42,56,72,8,color)
        rect(6,43,52,4,2,'#ffffff52')
        rect(7,50,50,62,6,'#0e122b46')
        rect(2,99,60,20,4,color)
        rect(3,99,58,4,2,'#ffffff38')
        rect(26,52,12,5,1,'#eeeeee77')
        if(random()<.44)occupied=random()<(entry.art==='peaks'?.13:.55)
        if(occupied){
          const tone=pick(skin),shirt=pick(uniforms)
          const lean=random()*9-4.5,top=19+random()*13
          const hair=pick(['#1d151c','#252431','#513735','#b69063'])
          rect(25+lean,top+6,14,22,5,tone)
          oval(32+lean,top,11,14,tone)
          oval(32+lean,top-7,12,9,hair)
          rect(9,top+19,46,86-top,11,shirt)
          rect(6,top+23,10,43,5,shirt)
          rect(48,top+23,10,43,5,shirt)
          rect(17,top+39,30,53-top,9,'#08112e2b')
          rect(25,top+16,14,6,3,tone)
          for(const x of [16,37]){
            rect(x,92,16,49,7,'#151b2c')
            rect(x+1,94,13,7,3,'#33394a')
          }
          if(random()<.4)rect(17,top+29,29,4,1,'#eff3fb7d')
          rect(9,top+59,45,9,4,tone)
        }
        rect(0,0,64,144,0,'rgba(0,6,23,'+(.15+random()*.24)+')')
        c.restore()
      }
    }
  })
}

export function stands(venue,entry,centre,look){
  const {root,box,plane}=venue
  const panels=[],rail='#a0a6af',dark='#141c2b'
  const large=entry.stage,tiers=look?12:rows
  const screen=paint(2048,640,(c,w,h)=>backdrop(c,w,h,entry))
  const advertising=paint(1024,128,(c,w,h)=>ribbon(c,w,h,entry))
  const halo=look&&paint(128,128,(c,w,h)=>{
    const g=c.createRadialGradient(64,64,0,64,64,64)
    for(const [r,a] of [[0,1],[.07,.96],[.12,.52],[.21,.18],[.44,.04],[1,0]]){
      g.addColorStop(r,'rgba(217,230,255,'+a+')')
    }
    c.fillStyle=g;c.fillRect(0,0,w,h)
  })
  if(halo)halo.userData.blend=T.AdditiveBlending
  const side=entry.art==='brush'||entry.art==='stripes'?'#27323e':'#141b28'
  const flags=paint(2048,128,(c,w,h)=>{
    const colors=['#df3448','#f6f5eb','#1764ac','#278860','#ffca39','#171928','#ee7a2b']
    const list=['v210','504','251','v310','010','013','v540','012','v240','v316','130','040']
    for(const [i,code] of list.entries()){
      c.save()
      c.translate(i*w/list.length,0)
      const vertical=code.startsWith('v')
      if(vertical)c.transform(0,1,1,0,0,0)
      for(let j=0;j<3;j++){
        c.fillStyle=colors[code.slice(-3)[j]]
        if(vertical)c.fillRect(0,j*50,96,51)
        else if(code==='040')c.fillRect(0,[0,24,72][j],150,j===1?48:24)
        else c.fillRect(0,j*32,150,32)
      }
      c.restore()
    }
  })
  // Local +Z faces the field. Short end stands close the runway cameras.
  function bank(cx,cz,angle,count,main){
    const sin=Math.sin(angle),cos=Math.cos(angle)
    const X=(x,z)=>cx+x*cos+z*sin,Z=(x,z)=>cz-x*sin+z*cos
    function block(x,y,z,w,h,d,color){
      box(X(x,z),y,Z(x,z),w,h,d,color,angle)
    }
    function board(map,x,y,z,w,h,brightness=1){
      plane(map,X(x,z),y,Z(x,z),w,h,angle,brightness)
    }
    const span=10*count
    // Keep the event stage on the short end, outside the flight path.
    const stage=look?angle>0:main
    const levels={brush:10,wave:8,tiles:9,peaks:10,sunrise:14,river:8,loops:12,castle:9,speedway:14}[entry.art]??18
    const rise=entry.art==='sunrise'?.33:entry.art==='stripes'?.47:.42
    block(0,8,-13,span+24,18,1,side)
    block(0,.53,0,span,1.06,.35,dark)
    block(0,1.1,0,span,.052,.45,rail)
    if(main&&['tiles','brush','wave','castle'].includes(entry.art)){
      // The timber band and clerestory sit above the smaller stands.
      for(let i=0;i<30;i++)block(0,6+i*.25,-9,span,.236,.25,i%2?'#955331':'#aa6737')
      if(entry.art==='tiles'||entry.art==='castle')for(let i=-16;i<=16;i++){
        block(i*2,10.56,-8.7,1.91,3.01,.18,'#a7cbdc')
        block(i*2,10.56,-8.6,1.91,.09,.18,rail)
        block(i*2-1,9.56,-8.4,.22,6.41,.88,'#acaaa1')
      }
    }
    for(let section=0;section<count;section++){
      const x=(section-(count-1)*.5)*10
      board(advertising,x,.62,.2,9.98,.86,look?.56:.78)
      if(stage&&large&&Math.abs(x)<10)continue
      for(let row=0;row<levels;row++){
        const y=1.13+row*rise,z=-.75-row*.62
        block(x,y-.255,z,10,.51,.72,row%2?'#303443':'#2e3341')
        const index=(row*5+section*3)%tiers
        const geo=new T.PlaneGeometry(8.72,1.23)
        const uv=geo.attributes.uv
        for(let i=0;i<4;i++){
          const s=(row+section)%3?uv.getX(i):1-uv.getX(i)
          uv.setXY(i,s,1-(index+1-uv.getY(i))/tiers)
        }
        // A pool of light travels up each section towards the aisle.
        // Bake the two end intensities so the same strip can reappear in
        // a lit or shaded bay without repeating the lighting pattern.
        const light=look?(.105+.54*(1-row/levels)**1.7)*(.92+.14*Math.sin(x*31+row*1.4)):
          (1-.62*row/levels)*(entry.art==='pixels'?.48:.83)
        const color=new T.Float32BufferAttribute(new Float32Array(12).fill(light),3)
        if(look)for(let i=0;i<4;i++){
          const pool=1+.28*Math.cos(.51*x+(i%2)*2.6+.48*row)
          const value=light*pool*(i<2?1.15:.7)
          color.setXYZ(i,value*.96,value,value*1.09)
        }
        geo.setAttribute('color',color)
        geo.rotateY(angle).translate(X(x,z),y+.615,Z(x,z))
        panels.push(geo)
        for(const j of [0,1]){
          const edge=z+.2-j*.31
          block(x+5,y+(j-1)*rise/2-.01,edge,1.04,rise/2,.31,entry.art==='stripes'?'#d1a927':'#535362')
          if(look){
            block(x+5,y+rise*.5*j,edge+.15,.95,.023,.025,'#64616a')
            if(!j){
              block(x+4.69,y-.054,edge+.17,.124,.035,.024,'#ffdfa1')
              board(halo,x+4.69,y-.054,edge+.20,.63,.48,.46)
            }
          }else block(x+5,y+rise*.5*j,edge+.15,.95,.023,.025,'#e6c880')
        }
      }
      for(const s of [-1,1]){
        block(x+s*4.32,1.57,-.26,.04,.94,.04,rail)
        block(x+s*4.32,1.59,-.3,.044,.94,.05,dark)
      }
      block(x,2.03,-.26,8.64,.04,.039,rail)
      block(x,1.64,-.26,8.64,.025,.025,rail)
    }
    const top=1.2+levels*rise
    block(0,top+.66,-levels*.62-.4,span,1.63,.93,dark)
    for(let i=0;i<count;i++){
      const x=(i-(count-1)*.5)*10
      board(advertising,x,top+.76,-levels*.62+.09,9.98,1.05,look?.22:.85)
    }
    if(look&&main){
      // Broadcast light bridge. Bright cores are occluded by actual
      // geometry. Their soft veils share a single additive batch.
      const bridge=top+2.5,z=-levels*.62+.78
      for(const dy of [-.31,.32])block(0,bridge+dy,z-.21,span,.11,.58,'#1b2430')
      for(let x=-span/2+1;x<span/2;x+=2){
        block(x,bridge,z-.15,.69,.62,.65,'#080d15')
        block(x,bridge,z+.19,.43,.21,.06,'#fffff1')
        board(halo,x,bridge,z+.24,3.65,3.6,1.13)
      }
      for(const s of [-1,1]){
        board(flags,s*18,top-.72,-levels*.62+1.14,15,1.11,.43)
        block(s*18,top-.14,-levels*.62+1.08,15,.052,.08,rail)
        const x=s*10.55
        block(x,1.11,.46,9.16,2.22,.19,dark)
        board(s<0?screen:advertising,x,1.13,.59,8.94,s<0?2.04:1.12,.54)
      }
    }
    if(!stage)return

    // A draped end stage, a courtside banner or a continuous balcony.
    if(large){
      block(0,6,.26,21.5,12,.28,'#080d17')
      for(const s of [-1,1]){
        for(let i=0;i<11;i++)block(s*(9.6+i*.155),5.96,.49,.154,11.9,.18+i%2*.16,i%2?'#0d121e':'#191e2d')
        for(let i=0;i<5;i++)block(s*9.65,1.8+i*1.21,.7,.064,1.1,.065,entry.colors[1+i%2])
        if(entry.art==='pixels'){
          // The light panels sit against the draped wings beside the screen.
          const panelX=10.45,panelY=4.36,front=.78
          const colors=['#12a8de','#20c980','#ed5947']
          block(s*panelX,panelY,front-.12,1.48,6.18,.24,'#202838')
          for(let row=0;row<8;row++)for(let column=0;column<4;column++){
            const x=s*(panelX+(column-1.5)*.34),y=panelY+(row-3.5)*.79
            block(x,y,front+.02,.24,.24,.06,colors[(column+row)%colors.length])
          }
        }
      }
      board(screen,0,4.05,.64,19,5.94)
    }else{
      block(0,2.31,.22,19.9,2.8,.15,'#101c30')
      board(screen,0,2.34,.33,19.8,2.65)
      block(0,3.73,.29,20,.054,.25,rail)
    }
    const flagsY=large?8.37:['tiles','stripes','castle'].includes(entry.art)?5.12:7.28
    board(flags,0,flagsY,.74,22.5,1.68,.78)
    block(0,flagsY+.85,.69,23,.048,.08,rail)
  }
  bank(centre,-14,0,7,true)
  for(const s of [-1,1])bank(centre+s*35,0,-s*Math.PI/2,4,false)
  const map=look?look.spectators(entry,tiers,seats):audience(entry)
  // Blend the mipmapped silhouettes from the highest row down the
  // terrace. A hard alpha cutoff flickers on narrow gaps and hair.
  const chairs=new T.Mesh(mergeGeometries(look?panels.reverse():panels),new T.MeshBasicMaterial({
    map,alphaTest:look?.04:.44,transparent:!!look,depthWrite:!look,vertexColors:true,fog:!look
  }))
  chairs.name='Grandstands'
  if(look)chairs.renderOrder=1
  root.add(chairs)

  // Lighting gantries, diagonal ties and an enclosed roof for high bounces.
  const wood=entry.art==='wave'||entry.art==='sunrise'
  const wash=look&&['pixels','orbit','ribbons','cross','laurel'].includes(entry.art)
  const beam=wood?'#915332':wash?'#4f476c':'#485363'
  box(centre,16.35,0,101,.64,72,wood?'#c29061':'#151d28')
  if(look){
    // Coloured uplights reach the underside of the roof, leaving a
    // shadow under each beam. The play area stays under white light.
    const canopy=paint(1024,768,(c,w,h,r)=>{
      c.fillStyle=wood?'#976a48':'#343c4a'
      c.fillRect(0,0,w,h)
      for(let z=0;z<h;z+=64){
        const shadow=c.createLinearGradient(0,z,0,z+64)
        shadow.addColorStop(0,'#080c1a96')
        shadow.addColorStop(.5,'#11172700')
        shadow.addColorStop(1,'#080c1a96')
        c.fillStyle=shadow;c.fillRect(0,z,w,64)
        for(let x=0;x<w;x+=86){
          const g=c.createRadialGradient(x,z,0,x,z,58)
          g.addColorStop(0,wash?'#b557ef71':wood?'#ffdeb238':'#95b3e446')
          g.addColorStop(1,'#111b3900')
          c.fillStyle=g;c.fillRect(x-58,z-58,116,116)
        }
        for(let y=0;y<64;y+=3){
          c.fillStyle=r()>.5?'#ffffff0a':'#00000026'
          c.fillRect(0,z+y,w,1)
        }
      }
    })
    plane(canopy,centre,16.02,0,96,72,0,1,Math.PI/2)
    for(let x=-40;x<=40;x+=8){
      box(centre+x,15.23,0,.27,1.67,59,beam)
      box(centre+x,14.46,0,.38,.14,59,beam)
    }
  }
  for(let i=0;i<6;i++){
    const z=-24+i*6
    for(const y of [13.56,14.26])box(centre,y,z,86,.092,.15,beam)
    for(let j=-36;j<36;j++){
      box(centre+j,13.92,z,.05,1.22,.06,beam,0,j%2?.96:-.96)
      if(j%3)continue
      box(centre+j,13.31,z,1.08,.42,.55,'#131822')
      box(centre+j,13.25,z+.29,.92,.24,.06,'#fffde8')
      box(centre+j,13.09,z,.92,.04,.48,'#f5fbff')
      if(look&&z<=-6)plane(halo,centre+j,13.25,z+.34,2.4,2.2,0,.66)
    }
  }
}
