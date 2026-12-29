import {oldPetersburgArt} from './skk.js'
import {tokyoArt} from './ariake.js'
import {backdrop,valance,officials,reversePanel,web,badge,grip,pivotCap,banner,soffit,vinyl,gate,mural,resultsPanel} from './scenery.js'

// Most of each flight takes place above the advertising panels. Keep a
// single print for the end wall or scoreboard and a separate, much wider
// one for the press tables and balcony. The other narrow rectangles are
// cutouts shared by all the bays in this room.
export function fieldArt(c,entry,art,staff,skyline){
  if(staff){
    const [,,w,h]=officials
    c.drawImage(staff,0,0,w,h,...officials)
    if(entry.stand==='ariake')c.drawImage(staff,0,h,w,h,...reversePanel)
  }
  function tile([x,y,w,h],draw){
    c.save()
    c.translate(x,y)
    c.beginPath()
    c.rect(0,0,w,h)
    c.clip()
    draw(c,w,h)
    c.restore()
  }
  tile(web,bed)
  tile(badge,(c,w,h)=>{
    c.fillStyle='#f7b739'
    c.fillRect(0,0,w,h)
    c.textAlign='center'
    c.font='italic 900 21px Arial, sans-serif'
    c.fillStyle='#241b2a'
    c.fillText('TRAMPED',w/2,27,w-14)
  })
  // Hardware smaller than a few pixels in a normal side view. These
  // two stamps use the same cutout pass as the seated judges.
  tile(grip,(c,w,h)=>{
    c.fillStyle='#656579'
    c.fillRect(2,2,21,h-6);c.fillRect(w-23,2,21,h-6)
    c.strokeStyle=gradient(c,0,7,0,h,['#31324a','#6e7489','#35364b'])
    c.lineWidth=14
    c.beginPath();c.moveTo(10,13);c.quadraticCurveTo(w/2,44,w-10,13);c.stroke()
    c.fillStyle='#a1a1af'
    for(const x of [4,w-22])c.fillRect(x,3,18,2)
  })
  tile(pivotCap,(c,w,h)=>{
    c.translate(w/2,h/2)
    for(const [r,col] of [[27,'#303440'],[24,'#c7ccd4'],[19,'#555462'],[10,'#dad8d2'],[6,'#3f404b']]){
      c.fillStyle=col;c.beginPath();c.arc(0,0,r,0,2*Math.PI);c.fill()
    }
  })
  tile(soffit,(c,w,h)=>panels(c,w,h,entry.stand))
  tile(vinyl,cloth)
  if(entry.stand!=='ariake')tile(gate,(c,w,h)=>{
    c.fillStyle=entry.stand==='raceway'?'#e9d9b2':'#0d7367'
    c.fillRect(0,0,w,h)
    if(entry.stand==='tricolour'){
      c.fillStyle='#006197'
      c.fillRect(0,0,w,h)
      c.strokeStyle=ice;c.lineWidth=1.2
      for(let i=0;i<=4;i++)for(const axis of [0,1]){
        c.beginPath()
        c.ellipse(46,39,5+6*i,29,axis*Math.PI/2,0,2*Math.PI)
        c.stroke()
      }
    }else if(entry.stand==='acrobats'){
      // Sloped seat covers. The white one has a dark top and orange
      // hem. The adjacent bank is bottle green with a pale rosette.
      c.fillStyle='#115649';c.fillRect(0,0,92,78)
      c.fillStyle='#f1f4fb';c.fillRect(0,0,46,78)
      c.fillStyle='#192838';c.fillRect(0,0,46,28)
      c.fillStyle='#fc9526'
      c.beginPath();c.ellipse(0,78,24,9,.08,0,2*Math.PI);c.fill()
      for(let i=0;i<9;i++){
        const a=i*2*Math.PI/9
        c.fillStyle=i%2?'#ced8b3':'#8cb57e'
        c.beginPath();c.ellipse(69+7*Math.cos(a),38+12*Math.sin(a),5.8,1.82,a+.8,0,Math.PI*2);c.fill()
      }
      for(const x of [1,47])for(let i=0;i<45;i++){
        c.fillStyle='rgba(3,16,24,'+(.035+.03*Math.cos(i*.96))+')'
        c.fillRect(x+i,0,.9,78)
      }
    }else if(entry.stand==='iceberg'){
      c.fillStyle='#192645';c.fillRect(0,0,w,h)
      text(c,'С2',46,56,51,76,ice,600)
    }else if(entry.stand==='raceway'){
      for(let i=0;i<3;i++)text(c,217+i,46,20+26*i,21,65,'#1c1719')
    }else if(entry.stand==='lightGrid'){
      c.fillStyle='#947653';c.fillRect(0,0,w,h)
      for(let i=0;i<3;i++)text(c,'HGF'[i],15+31*i,54,31,27,'#291e1a')
    }else if(entry.stand==='loop'){
      // Lettering printed directly on the pale Navarra carpet.
      c.clearRect(0,0,w,h)
      text(c,'TRAMPOLINE',46,25,15,88,'#77695c',900)
      text(c,'DOUBLE MINI',46,65,15,88,'#77695c',900)
    }else text(c,'↓',46,67,89,68,ice)
  })
  const ariake=entry.stand==='ariake'
  if(ariake)tokyoArt(tile,flag)
  else if(entry.stand==='skk')oldPetersburgArt(tile)
  else{
    tile(valance,()=>desk(c,entry,art))
    tile(backdrop,()=>stage(c,entry,art,skyline))
    if(['panorama','sofia','indoor'].includes(entry.stand))tile(resultsPanel,(c,w,h)=>{
      const blue=entry.stand!=='panorama'
      c.fillStyle=blue?'#123167':'#153447'
      c.fillRect(0,0,w,h)
      text(c,'TRAMPOLINE    /    FINALS',w/2,24,19,w-42,ice)
      for(let i=0;i<8;i++){
        const y=34+i*17
        c.fillStyle=blue?(i%2?'#1950a6':'#2164bc'):(i%2?'#1f5363':'#286277')
        c.fillRect(4,y,w-8,16)
        text(c,String(i+1),25,y+13,14,22,'#dff5fb')
        // Status bars in lieu of live marks or results for the player.
        for(const [x,d] of [[48,84+i%3*16],[226,17],[268,17],[322,31]]){
          c.fillStyle='#b1d2d7'
          c.fillRect(x,y+6,d,4)
        }
      }
      text(c,'LONGINES',w/2,192,18,146,ice,500)
    })
  }
  if(entry.flags||['sofia','tricolour','barrel','conference','ariake','loop','wood'].includes(entry.stand)){
    for(let i=0;i<33;i++)tile(banner(i),(c,w,h)=>{
      c.scale(w/80,h/40)
      // Reuse five idle cells for Kazakhstan, Mexico, Uzbekistan,
      // Venezuela and New Zealand on Ariake's upper flag rail.
      flag(c,ariake&&i<4?33+i:ariake&&i===27?38:i)
    })
  }
}

// Shallow creases in the vinyl catch the light along the welded edge.
// Keep the grain irregular so receding mats don't turn into ruled lines.
function cloth(c,w,h){
  c.fillStyle=gradient(c,0,0,w,h,['#dbe1eb','#f2f4f7','#f2f3fe','#e0e5f1'])
  c.fillRect(0,0,w,h)
  let seed=7301
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  for(let i=0;i<114;i++){
    const x=noise()*w,y=noise()*h,r=4+noise()*15
    const glow=c.createRadialGradient(x,y,0,x,y,r)
    glow.addColorStop(0,i%2?'#ffffff20':'#08142b05')
    glow.addColorStop(1,'#ffffff00')
    c.fillStyle=glow
    c.fillRect(x-r,y-r,2*r,2*r)
  }
  for(let edge=0;edge<4;edge++){
    c.save()
    c.translate(edge===1||edge===2?w:0,edge>=2?h:0)
    c.rotate(Math.PI*edge/2)
    for(let i=0;i<13;i++){
      const x=noise()*(edge%2?h:w),run=(noise()-.5)*18,d=5+noise()*16
      for(const side of [-1,1]){
        c.fillStyle=side>0?'#0d1e3210':'#ffffff47'
        c.beginPath()
        c.moveTo(x,0);c.lineTo(x+run,d);c.lineTo(x+side*2.3,0);c.fill()
      }
    }
    c.restore()
  }
  c.lineWidth=.65
  c.strokeStyle='#3449674b';c.strokeRect(1,1,w-2,h-2)
  c.strokeStyle='#ffffffb6';c.strokeRect(2,2,w-4,h-4)
}

// Corrugation on the barrel vault, oak panelling in the two Portuguese
// halls and brushed metal on the arena fascias share the last strip.
function panels(c,w,h,style){
  const timber=['ariake','wood','multiusos','lightGrid'].includes(style)
  const bands=style==='barrel'?['#e9dfd7','#e7e0d3','#ded9d0']:
    timber?['#daaf85','#c59874','#ebc79d']:['#c7cdd0','#bac0cc','#c6ccd4']
  for(let i=0;i<12;i++){
    const x=i*w/12
    c.fillStyle=bands[i%3];c.fillRect(x,0,9,h)
    c.fillStyle='#1516296b';c.fillRect(x,0,1.6,h)
    c.fillStyle='#ffffff60';c.fillRect(x+2,0,1.2,h)
    for(let j=0;j<6;j++){
      c.fillStyle=j%2?'#200d030a':'#e3e6ef12'
      c.fillRect(x+2+j,0,.8,h)
    }
  }
  for(let i=0;i<=2;i++){
    c.fillStyle='#13182d75'
    c.fillRect(0,i*(h-1)/2-1,w,1.15)
    for(const x of [5,87])c.fillRect(x-1,i*h/2+3,2,2)
  }
}

// The live loom has 27 cells from the centre to the first vertical
// line. Keep the stencil registered to the weave even after mipmapping.
function bed(c,w,h){
  c.fillStyle='#f7f4ed'
  c.fillRect(0,0,w,h)
  c.translate(6,6)
  c.fillStyle='#a41828'
  c.fillRect(160.25,-6,3.5,h)
  c.fillRect(-6,79.25,w,3.5)
  c.fillRect(79.25,-6,3.5,87)
  c.fillRect(-6,-1.85,59.5,3.7)
  c.fillRect(-1.85,-6,3.7,59.5)
  // One translucent pass. Vary coverage across the crossing and
  // use the folded hem to hide the cut ends of the nylon tapes.
  c.globalCompositeOperation='destination-out'
  c.fillStyle='#0006'
  for(let x=-6;x<w;x+=3)c.fillRect(x+1,-6,1.34,h)
  for(let y=-6;y<h;y+=3)c.fillRect(-6,y+1,w,1.34)
  c.globalCompositeOperation='source-over'
  for(const end of [false,true]){
    c.save()
    if(end)c.transform(0,1,1,0,0,0)
    const length=end?162:324,edge=end?324:162
    c.fillStyle=gradient(c,0,edge-20,0,edge,['#2e243000','#48395423','#2c253b81'])
    c.fillRect(-6,edge-20,length+12,20)
    c.fillStyle='#596177';c.fillRect(-6,edge-5,length+12,11)
    c.fillStyle='#253259';c.fillRect(-6,edge-4,length+12,10)
    c.fillStyle='#e7dfdc'
    for(let i=end?8:0;i<length;i+=end?16.1:16.43)c.fillRect(i-2,edge-5,4,4)
    c.restore()
  }
}

const ice='#fafafa',scarlet='#ec293e',blue='#1159a4',green='#039653',gold='#ffcd1e'
function flag(c,i){
  function rect(col,x=0,y=0,w=80,h=40){
    c.fillStyle=col
    c.fillRect(x,y,w,h)
  }
  function stripes(list,vertical=false){
    const n=list.length
    list.forEach((v,k)=>vertical?rect(v,k*80/n,0,1+80/n):rect(v,0,k*40/n,80,1+40/n))
  }
  function cross(col){
    rect(col,21,0,7,40)
    rect(col,0,16.5,80,7)
  }
  function dot(x,y,r,col){
    c.beginPath()
    c.arc(x,y,r,0,2*Math.PI)
    c.fillStyle=col;c.fill()
  }
  function star(x,y,r,col,n=5){
    c.beginPath()
    for(let k=0;k<2*n;k++){
      const a=k*Math.PI/n,rad=(k%2?.45:1)*r
      c.lineTo(x+rad*Math.sin(a),y-rad*Math.cos(a))
    }
    c.closePath();c.fillStyle=col;c.fill()
  }
  switch(i){
    case 0:stripes([ice,green,scarlet]);break
    case 1:stripes([blue,ice,scarlet],true);break
    case 2:rect(scarlet);cross(ice);break
    case 3:stripes(['#181818',scarlet,gold]);break
    case 4:rect(blue);cross(gold);break
    case 5:stripes([scarlet,ice,blue]);break
    case 6:stripes([green,ice,scarlet],true);break
    case 7:stripes([scarlet,gold,gold,scarlet]);break
    case 8:stripes([blue,gold]);break
    case 9:rect(scarlet);rect(ice,26,16,28,8);rect(ice,36,6,8,28);break
    case 10:stripes(['#17171a',gold,scarlet],true);break
    case 11:stripes([scarlet,ice,scarlet]);break
    case 12:stripes([ice,scarlet]);break
    case 13:rect(ice);cross(blue);break
    case 14:stripes([scarlet,ice,green]);break
    case 15:stripes([ice,blue,scarlet]);break
    case 16:rect(ice);dot(40,20,12,'#c51e46');break
    case 17:rect(scarlet);star(16,13,8,gold)
      for(const [x,y] of [[25,3],[30,9],[30,16],[25,22]])star(x,y,2.3,gold)
      break
    case 18:rect(scarlet);dot(31,20,12,ice);dot(34,20,9.5,scarlet);star(45,20,6,ice);break
    case 19:stripes(['#009dbe','#d52d47','#079567'])
      dot(37,20,5.8,ice);dot(39,20,4.9,'#d52d47');star(45,20,3.3,ice,8);break
    case 20:rect(scarlet);rect(green,0,0,32);dot(32,20,8,gold);dot(32,20,5,scarlet);break
    case 21:stripes(['#078843',ice,'#f89226'],true);break
    case 22:stripes(['#204293',gold,scarlet],true);break
    case 23:stripes(['#82c1ef',ice,'#82c1ef']);dot(40,20,4,'#eaae20');break
    case 24:rect('#077840');c.fillStyle=gold
      c.beginPath();c.moveTo(40,3);c.lineTo(72,20);c.lineTo(40,37);c.lineTo(8,20);c.fill()
      dot(40,20,10,blue);break
    case 25:rect(scarlet);rect(ice,19,0,42);star(40,20,13,scarlet,9);rect(scarlet,39,21,2,13);break
    case 26:rect(ice)
      for(let j=0;j<13;j+=2)rect('#bc2543',0,40*j/13,80,3.12)
      rect('#253455',0,0,33,21)
      for(let j=2;j<20;j+=4)for(let i=2;i<32;i+=5)rect(ice,i,j,1.4,1.4)
      break
    case 27:stripes([ice,scarlet]);c.beginPath();c.moveTo(0,0);c.lineTo(31,20);c.lineTo(0,40);c.fillStyle=blue;c.fill();break
    case 28:rect('#1b3872')
      for(const side of [0,1])for(const [ink,w] of [[ice,7],[scarlet,2.8]]){
        c.strokeStyle=ink;c.lineWidth=w;c.beginPath();c.moveTo(0,40*side);c.lineTo(80,40*(1-side));c.stroke()
      }
      rect(ice,0,13,80,14);rect(ice,33,0,14,40);rect(scarlet,0,16,80,8);rect(scarlet,36,0,8,40);break
    case 29:stripes([green,ice],true);dot(40,20,11,scarlet);dot(43,20,9,ice);star(44,20,6,scarlet);break
    case 30:stripes([scarlet,'#161619']);star(40,20,8,gold);break
    case 31:rect('#18336c');rect(ice,0,7,32,5);rect(ice,13,0,6,19);rect(scarlet,0,8,32,3);rect(scarlet,14,0,4,19)
      for(const [x,y] of [[15,30],[53,7],[64,18],[45,17],[56,33]])star(x,y,4,ice,7)
      break
    case 32:stripes([scarlet,green,ice]);break // Vertical hoist, Sofia 2017
    case 33:rect('#03a9c3');rect(gold,6,1,2,38);star(40,17,10,gold,16);dot(40,17,6,gold);break
    case 34:stripes(['#076842',ice,scarlet],true);dot(40,20,5,'#7d6c37');break
    case 35:stripes(['#1ea0cf',ice,green]);rect(scarlet,0,13,80,1);rect(scarlet,0,26,80,1)
      dot(9,6,5,ice);dot(11,6,4.5,'#1ea0cf');break
    case 36:stripes([gold,blue,scarlet])
      for(let j=0;j<8;j++)star(22+5*j,22-5*Math.sin(Math.PI*j/7),1.8,ice)
      break
    case 37:rect(scarlet);rect(green,0,27,80,13);rect(ice,0,0,6,40);break
    case 38:rect('#122758')
      c.save();c.scale(.5,.5);flag(c,28);c.restore()
      for(const [x,y] of [[59,7],[49,17],[68,14],[59,31]]){
        star(x,y,4.7,ice);star(x,y,3.5,scarlet)
      }
      break
  }
}

function gradient(c,x,y,u,v,colours){
  const gradient=c.createLinearGradient(x,y,u,v)
  colours.forEach((color,i)=>gradient.addColorStop(i/(colours.length-1),color))
  return gradient
}

function text(c,string,x,y,size,width,ink,weight=700){
  c.textAlign='center'
  c.fillStyle=ink
  c.font=weight+' '+size+'px "Helvetica Neue", Arial, sans-serif'
  c.fillText(string,x,y,width)
}

function desk(c,entry,art){
  const {stand,city,year,series}=entry
  const light=['barrel','panorama','raceway','clerestory','pisuerga'].includes(stand)
  const ink=light?'#162446':ice
  const base=stand==='barrel'||!light?entry.desk:'#f0eff0'
  c.fillStyle=base
  c.fillRect(0,0,1132,108)
  if(stand==='panorama'){
    text(c,'GYMNOVA',200,74,51,246,'#132a52',900)
    text(c,'LONGINES',562,72,47,316,'#263b5b',500)
    text(c,'VTB',950,75,60,191,'#005c93',900)
    c.fillStyle='#158dcd'
    for(let i=0;i<3;i++)c.fillRect(799-i*7,26+i*12,67,8)
    for(const x of [0,1080]){
      c.fillStyle='#163a8b'
      c.fillRect(x,0,52,108)
    }
  }else if(stand==='scoreCube'||stand==='sofia'){
    const navy=stand==='scoreCube'
    c.fillStyle=gradient(c,0,0,1001,108,navy?['#0e205d','#38386d','#162654']:['#e4e1e8','#ece9ed','#d6e1eb'])
    c.fillRect(0,0,1132,108)
    for(let i=0;i<5;i++){
      c.beginPath()
      c.moveTo(119+i*226,0);c.lineTo(305+i*226,108);c.lineTo(362+i*226,108)
      c.fillStyle='#9ab8df13';c.fill()
    }
    c.drawImage(art,20,1,131,105)
    const tone=navy?ice:'#1c2d59'
    text(c,'SOFIA '+year,314,71,45,292,tone)
    text(c,'TRAMPOLINE GYMNASTICS',802,48,29,509,tone,500)
    text(c,'WORLD CHAMPIONSHIPS',802,83,33,549,tone)
  }else if(stand==='indoor'){
    c.fillStyle=gradient(c,0,0,1132,0,['#065499','#0984ca','#0468b8'])
    c.fillRect(0,0,1132,108)
    text(c,'BIRMINGHAM',188,63,45,294,ice)
    text(c,'2011     WORLD CHAMPIONSHIPS',188,85,13,280,ice)
    text(c,'uk sport',465,71,39,188,ice)
    text(c,'VTB',707,79,61,178,ice)
    text(c,'eurotramp',955,72,39,226,ice,900)
  }else if(stand==='acrobats'){
    c.fillStyle='#11283c';c.fillRect(0,0,1132,108)
    for(const [i,s] of ['BURADAN','BAŞLAYIR','BAKU 2021'].entries()){
      text(c,s,188+i*376,85,77,328,'#e3ddc9')
    }
  }else if(stand==='baku'){
    c.fillStyle='#104457';c.fillRect(0,0,1132,108)
    for(let i=0;i<18;i++){
      c.fillStyle=['#097278','#0d5369','#7da5b1','#b3cbaa'][i%4]
      const x=65*i
      c.beginPath();c.moveTo(x,0);c.lineTo(x+65,0);c.lineTo(x+32,i%3===0?51:19);c.fill()
    }
    text(c,'BAKU  2018',252,83,44,326,ice)
    text(c,'EUROPEAN CHAMPIONSHIPS',817,80,34,521,ice,600)
  }else if(stand==='squares'){
    // The light wall repeats in the fascia as small blocks, on black.
    c.fillStyle='#15162c';c.fillRect(0,0,1132,108)
    for(let i=0;i<35;i++)for(let j=0;j<3;j++){
      if(i>=11&&i<24)continue
      c.fillStyle=sea[(i+3*j)%sea.length]
      c.globalAlpha=(i+j)%4?.85:.43
      c.fillRect(10+32*i,10+j*33,20,19)
    }
    c.globalAlpha=1
    text(c,'BIRMINGHAM 2023',566,69,39,381,ice,800)
  }else if(stand==='iceberg'){
    c.fillStyle=gradient(c,0,0,1132,0,['#193e7b','#0065a8','#162c79','#ec427a','#ed755f'])
    c.fillRect(0,0,1132,108)
    for(const [x,y,w,h,colour] of [[90,102,128,83,'#1d4b9a'],[1008,92,146,78,'#8d2e83'],[510,60,307,126,'#def0fc']]){
      c.fillStyle=colour
      c.beginPath();c.ellipse(x,y,w,h,-.17,0,2*Math.PI);c.fill()
    }
    text(c,'SOCHI 2021',322,72,21,134,'#1b4088')
    text(c,'27ᵗʰ European Championships',576,51,25,339,'#172758',500)
    text(c,'in Trampoline Gymnastics',558,80,25,311,'#172758',500)
  }else if(stand==='loop'){
    const colours=['#31217c','#b7247f','#fb3e49','#fc7057','#3778e4']
    c.fillStyle='#100b20'
    c.fillRect(0,0,1132,108)
    for(let i=0;i<32;i++){
      const t=i/31
      const y=54+(t-.5)*54
      c.strokeStyle=gradient(c,0,0,1132,0,colours)
      c.beginPath()
      c.moveTo(-4,y)
      for(const x of [0,566]){
        c.bezierCurveTo(114+x,-92+128*t,167+x,162+18*t,288+x,70)
        c.bezierCurveTo(442+x,-89+49*t,445+x,130+55*t,566+x,y)
      }
      c.lineWidth=i%8===0?2:6
      c.globalAlpha=.42+.51*Math.sin(t*Math.PI)
      c.stroke()
    }
    c.globalAlpha=1
    c.shadowColor='#180627';c.shadowBlur=9
    text(c,'PAMPLONA 2025',566,69,45,408,ice,800)
  }else if(stand==='raceway'){
    for(const sign of [-1,1]){
      for(let i=0;i<5;i++){
        c.beginPath()
        c.arc(566+sign*349,152,89+i*13,0,Math.PI*2)
        c.strokeStyle=[scarlet,ice,blue,'#152238','#dac579'][i]
        c.lineWidth=10
        c.stroke()
      }
    }
    text(c,'2014 TRAMPOLINE & TUMBLING',566,40,25,447,ink)
    text(c,'WORLD CHAMPIONSHIPS',566,81,43,559,'#942b26')
  }else if(stand==='conference'){
    c.fillStyle=gradient(c,0,0,1132,0,['#0044bc','#36b7e1','#0066cb'])
    c.fillRect(0,0,1132,108)
    c.save();c.scale(1,.23)
    wave(c,['#4bafda','#93cbfb','#768fe4','#e48188','#34d7e5'],318,278,129)
    c.restore()
    text(c,'NANJING  2026',560,70,46,422,'#dcfafa',500)
  }else if(stand==='wood'){
    // Green sponsor strips between the red decks in Guimarães.
    for(const [i,label] of ['continente','Vitalis','Hertz','CISION®','KAPITAL BANK'].entries()){
      text(c,label,106+i*221,72,48,196,ice,i===3?400:700)
    }
  }else if(['barrel','multiusos','pisuerga','clerestory'].includes(stand)){
    if(stand==='clerestory'){
      c.fillStyle=gradient(c,0,0,1055,0,['#bada4d','#78c696','#a1b5de','#7ecba5','#cfcdec'])
      c.fillRect(0,0,1132,108)
    }
    text(c,city.toUpperCase()+' '+year,303,68,43,408,ink)
    text(c,'TRAMPOLINE',783,46,23,342,ink,500)
    text(c,series.toUpperCase(),783,78,30,365,ink)
    if(stand==='barrel')c.drawImage(art,987,-4,141,112)
  }else{
    // A low-contrast panel across the judges' rostrum, readable during
    // the run-up without putting a second score display behind the player.
    c.fillStyle=entry.desk
    c.fillRect(0,0,1132,108)
    text(c,city.toUpperCase()+' '+year,309,66,43,444,ink)
    text(c,series.toUpperCase(),821,66,35,456,ink,500)
  }
  for(let i=0;i<1132;i+=9){
    c.fillStyle='rgba(10,12,19,'+(.026+.025*Math.sin(1.7*i))+')'
    c.fillRect(i,0,3,108)
  }
  c.fillStyle=gradient(c,0,0,0,108,['#01234145','#41223008','#41223013','#030e2721'])
  c.fillRect(0,0,1132,108)
}

// LED colour sweeps and the physical folds of the Navarra ribbon
// follow different curves across the board. Leave a dark silhouette
// behind the jumper and keep the brightest bank off centre.
const sea=['#283ec6','#0bc9e4','#22b689','#fdd04a','#ee744a','#cd275b','#ba45b5']
function wave(c,stops,y,bend,spread){
  for(let i=0;i<39;i++){
    const f=i/38
    c.beginPath()
    c.moveTo(-2,y+spread*f)
    c.bezierCurveTo(361,y-bend+240*f,726,y+bend-205*f,1136,y-135+spread*f)
    c.lineWidth=i%3===0?2:7
    c.strokeStyle=gradient(c,0,0,1132,0,stops)
    c.globalAlpha=.25+.56*Math.sin(f*Math.PI)**2
    c.stroke()
  }
  c.globalAlpha=1
}

function pamplona(c){
  c.fillStyle=gradient(c,0,0,0,480,['#0b0d18','#180e20','#27143f','#381247'])
  c.fillRect(0,0,1132,480)
  const ribbons=['#842ac9','#ee374f','#f13c63','#ba2c71','#414ce5','#d33157']
  wave(c,ribbons,366,196,93)
  // The crossing returns of the suspended loop are red satin on the
  // outside and pale silver on the inside.
  c.save()
  c.translate(289,143)
  c.rotate(-.31)
  c.beginPath()
  c.moveTo(-238,107)
  c.bezierCurveTo(-114,111,-88,-127,76,-85)
  c.bezierCurveTo(213,-49,102,98,28,34)
  c.bezierCurveTo(-54,-41,-2,-141,-119,-93)
  c.bezierCurveTo(-246,-45,-148,121,-24,72)
  c.bezierCurveTo(85,30,68,-121,154,34)
  c.lineWidth=25
  c.shadowBlur=16;c.shadowColor='#070a1b'
  c.strokeStyle=gradient(c,-119,0,126,56,['#796491','#eb2e3c','#fc7865','#f1cfe9','#a4abca','#ee3534'])
  c.stroke()
  c.restore()
  text(c,'2025',800,369,234,536,gradient(c,0,152,0,385,['#37376c','#a95c99','#ae3189']),900)
  c.shadowColor='#180a39'
  c.shadowBlur=12
  text(c,'PAMPLONA',817,129,55,496,'#ffdedc')
  text(c,'TRAMPOLINE',806,211,30,492,ice,500)
  text(c,'WORLD CHAMPIONSHIPS',806,251,41,553,ice)
}

// An original city print inspired by the wall behind the 2018 judges.
// The two flanking pieces use the quiet centre of the same riverfront.
// The green ground and seams run across the width of the hanging vinyl.
function petersburg(c,skyline){
  // The upper band contains the city. The lower band is the two
  // landmarks either side of it. Paint the event colours over the print.
  for(const [i,key] of ['left','right'].entries()){
    const [x,y,w,h]=mural[key]
    c.save()
    c.translate(x-backdrop[0],y-backdrop[1])
    c.drawImage(skyline,i*566,480,566,384,0,0,w,h)
    c.fillStyle='#76859923'
    c.fillRect(0,0,w,h)
    if(i){c.translate(w,0);c.scale(-1,1)}
    for(const [y,ink] of [[161,'#91b157'],[175,'#f1f7ef'],[178,'#23784a']]){
      c.fillStyle=ink
      c.beginPath()
      c.moveTo(0,h);c.quadraticCurveTo(.46*w,h-6,w,y)
      c.lineTo(w,h);c.closePath();c.fill()
    }
    c.restore()
  }
  c.scale(mural.centre[2]/1132,1)
  c.drawImage(skyline,0,0,1132,480,0,0,1132,480)
  c.fillStyle=gradient(c,0,0,0,480,['#5261713a','#f9efe71f','#d5d5b522','#37443c3b'])
  c.fillRect(0,0,1132,480)
  for(let x=42;x<1132;x+=125){
    c.fillStyle='#25334216';c.fillRect(x,0,1,480)
    c.fillStyle='#fff2';c.fillRect(x+1,0,1,480)
  }
  for(const [y,bend,ink] of [[330,101,'#91b157'],[360,84,'#f1f7ef'],[366,79,'#23784a']]){
    c.fillStyle=ink
    c.beginPath()
    c.moveTo(0,y)
    c.bezierCurveTo(278,y-bend*.19,151,437,492,419)
    c.bezierCurveTo(864,402,817,y-bend*.11,1132,y-11)
    c.lineTo(1132,480);c.lineTo(0,480);c.closePath();c.fill()
  }
}

function pixels(c){
  c.fillStyle='#0a0c17'
  c.fillRect(0,0,1132,480)
  for(let j=0;j<9;j++)for(let i=0;i<23;i++){
    const x=16+i*49,y=16+j*54
    const hot=(i+j)%5<2
    c.fillStyle=sea[(2*i+j*j+Math.floor(i/2))%7]
    c.globalAlpha=hot?.88:.37
    c.fillRect(x,y,20,22)
    c.fillStyle='#daf8ff71'
    c.fillRect(x,y+1,20,5)
  }
  c.globalAlpha=1
  c.fillStyle=gradient(c,315,0,819,51,sea)
  c.fillRect(304,38,524,178)
  c.fillStyle='#0b1d32'
  c.fillRect(335,66,462,123)
  text(c,'BIRMINGHAM 2023',566,125,41,420,ice)
  text(c,'WORLD CHAMPIONSHIPS',566,162,21,392,ice)
}

// The cloth on the judges' side of the Iceberg is a continuous snowy
// panorama. Sweep a height field toward the front, lighting its slopes
// from the left. Draw into the existing stage tile once per room.
function sochi(c){
  const w=1132,h=480
  c.fillStyle=gradient(c,0,0,0,h,['#5085c1','#a9dffa','#3554b4','#281e6b'])
  c.fillRect(0,0,w,h)
  const cloth=document.createElement('canvas')
  cloth.width=w;cloth.height=h
  const ctx=cloth.getContext('2d'),pixels=ctx.createImageData(w,h)
  const crest=[230,179,221,144,200,154,99,191,150,56,136,194,110,164,127,188,149,225]
  let state=2019
  const noise=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)-.5
  const row=new Float32Array(w+1)
  for(let x=0;x<=w;x++){
    const t=x*(crest.length-1)/(w+1),i=t|0
    row[x]=crest[i]+(crest[i+1]-crest[i])*(t-i)
  }
  // The successive octaves erode the spurs without a regular sawtooth.
  for(let span=32;span;span>>=1){
    let a=noise(),b=noise()
    for(let x=0;x<=w;x++){
      if(x%span===0){a=b;b=noise()}
      row[x]+=span*a+(b-a)*(x%span)
    }
  }
  for(let k=0;k<222;k++){
    let delta=0
    for(let x=0;x<w;x++){
      if(!(x%8))delta=noise()
      const y=row[x],slope=row[x+1]-y
      row[x]+=.21*slope+1.62+delta+.94*noise()
      const light=Math.max(0,Math.min(1,.69-.5*slope+.47*noise()))
      const snow=light*Math.max(0,1-(y-163)/236),v=Math.min(1,y/h)
      const r=124-98*v+(128+96*v)*snow
      const g=184-124*v+(78+112*v)*snow
      const b=230-85*v+(35+62*v)*snow
      for(let j=Math.max(0,y|0);j<=Math.min(h-1,row[x]+1);j++){
        const i=(w*j+x)*4
        pixels.data[i]=r;pixels.data[i+1]=g;pixels.data[i+2]=b;pixels.data[i+3]=255
      }
    }
  }
  ctx.putImageData(pixels,0,0)
  c.drawImage(cloth,0,0)
  c.fillStyle='#ebf5ffed'
  c.beginPath();c.ellipse(194,11,236,111,-.23,0,2*Math.PI);c.fill()
  text(c,'27ᵗʰ European Championships',190,45,19,285,'#21396b',500)
  text(c,'in Trampoline Gymnastics',182,69,19,276,'#21396b',500)
  text(c,'SOCHI 2021',123,103,16,136,'#185195')
  for(const [x,y,w,h] of [[79,447,198,115],[1112,410,132,92],[1043,-21,184,60]]){
    c.beginPath();c.ellipse(x,y,w,h,-.13,0,2*Math.PI)
    c.fillStyle=gradient(c,x-w,y,x+w,y,['#ff8a62','#ec3287','#84266c']);c.fill()
    c.strokeStyle='#eff8fe6e';c.lineWidth=1.23
    for(const t of [1.07,1.14]){
      c.beginPath();c.ellipse(x+16,y+15,w*t,h*t,-.21,0,2*Math.PI);c.stroke()
    }
  }
  for(let x=0;x<w;x+=45){
    c.fillStyle='#1b15431d';c.fillRect(x,0,1,h)
    c.fillStyle='#ffffff17';c.fillRect(x+1,0,1,h)
  }
}

// Armeec had a cloth print in two languages. The age-group event
// used the same mounting and colour blocks but different dates.
function armeec(c){
  const ink='#28273a',green='#126848'
  c.fillStyle=gradient(c,0,0,0,480,['#f6eef0','#fffbfb','#e2d8df','#c8c4ca'])
  c.fillRect(0,0,1132,480)
  for(const x of [242,890]){
    text(c,'29th FIG TRAMPOLINE GYMNASTICS',x,62,38,417,ink,900)
    text(c,'WORLD CHAMPIONSHIPS',x,110,41,420,ink,900)
    text(c,'7 – 10 NOVEMBER 2013',x,157,40,368,green,900)
    text(c,'29-О СВЕТОВНО ПЪРВЕНСТВО',x,228,37,414,ink)
    text(c,'ПО СКОКОВЕ НА БАТУТ',x,270,35,386,ink)
  }
  for(const [i,tone] of ['#1c6387','#e8dfd9','#b93546','#186647'].entries()){
    const x=473+94*(i%2),y=26+96*Math.floor(i/2)
    c.fillStyle=tone;c.fillRect(x,y,90,92)
    if(i===1){
      text(c,'WORLD',x+45,y+23,19,85,ink)
      text(c,'CHAMPIONSHIPS',x+45,y+39,12,86,ink)
      text(c,'2013',x+45,y+78,37,85,'#b82643')
    }else{
      c.strokeStyle=ice;c.lineWidth=7
      c.beginPath();c.moveTo(x+6,y+78);c.quadraticCurveTo(x+61,y+(i?21:84),x+65,y+12)
      c.moveTo(x+19,y+10);c.quadraticCurveTo(x+39,y+62,x+82,y+53);c.stroke()
      c.fillStyle=ice;c.beginPath();c.arc(x+45,y+21,10,0,Math.PI*2);c.fill()
    }
  }
  text(c,'SOFIA',566,273,57,184,'#174265',900)
  for(let i=0;i<10;i++){
    const x=40+106*i
    c.strokeStyle='#ac9fa4';c.lineWidth=1.2;c.strokeRect(x,312,101,58)
    text(c,['FIG','Eurotramp','SOFIA','VTB','LONGINES'][i%5],x+50,349,17,91,i%3?ink:'#933448')
  }
  for(let x=10;x<1132;x+=69){
    c.fillStyle='#38283b16';c.fillRect(x,0,2,480)
    c.fillStyle='#ffffff39';c.fillRect(x+2,0,3,480)
  }
}

function stage(c,entry,art,skyline){
  const {city,year,series,stand,colors:[base,a,b]}=entry
  if(stand==='lightGrid'){
    // Stadium Arena Fyn. The projector and the two dark banners are
    // on opposite sides of the orange wall, sharing one sheet here.
    c.fillStyle='#1b181c';c.fillRect(0,0,1132,480)
    text(c,'EUROTRAMP',255,153,70,434,ice,900)
    c.strokeStyle='#87878b';c.lineWidth=2.3
    for(let i=0;i<3;i++){
      c.beginPath();c.ellipse(780,125,164+i*5,80+i*6,-.08*i,0,2*Math.PI);c.stroke()
    }
    text(c,'gymnastic',780,123,39,286,ice)
    text(c,'equipment',780,162,34,265,ice,400)
    text(c,'AV·CENTER',295,401,112,568,ice,900)
    c.fillStyle=gradient(c,616,268,1132,480,['#2685b4','#17213c','#234d7a'])
    c.fillRect(616,268,516,212)
    c.drawImage(art,620,284,133,114)
    text(c,'WORLD CHAMPIONSHIPS',922,332,32,328,ice)
    text(c,'TRAMPOLINE · DMT · TUMBLING',922,373,21,337,ice,500)
    text(c,'2015   ODENSE   DENMARK',875,443,32,466,ice)
    return
  }
  if(stand==='wood'){
    c.fillStyle='#85512d';c.fillRect(0,0,1132,480)
    text(c,'Guimarães, património mundial',566,68,59,1075,'#f3e2ce',500)
    c.fillStyle='#241a23';c.fillRect(0,108,1132,372)
    text(c,'TRAMPOLINE',563,181,48,620,'#d9eadb',500)
    text(c,'GUIMARÃES 2014',563,330,103,956,'#f3cc96')
    text(c,'EUROPEAN CHAMPIONSHIPS',563,419,44,761,'#e8e6cf',500)
    return
  }
  if(stand==='iceberg')return sochi(c)
  if(stand==='loop')return pamplona(c)
  if(stand==='panorama')return petersburg(c,skyline)
  if(stand==='squares')return pixels(c)
  if(stand==='conference'){
    c.fillStyle=gradient(c,0,0,1010,429,['#0939ae','#0568ef','#071aa1'])
    c.fillRect(0,0,1132,480)
    wave(c,['#55edff','#155cca','#a09beb','#ff997e','#32d3ff'],379,244,124)
    text(c,'NANJING 2026',348,126,58,552,ice)
    text(c,'TRAMPOLINE GYMNASTICS',349,170,24,515,ice,500)
    text(c,'WORLD CHAMPIONSHIPS',348,208,32,510,ice)
    c.fillStyle='#fff1'
    for(let y=2;y<480;y+=3)c.fillRect(0,y,1132,1)
    return
  }
  if(stand==='barrel'){
    // Coral end cloth, dark athletes' tunnel and suspended screen
    // between the two championship panels at Portimão Arena.
    c.fillStyle=gradient(c,0,0,1128,38,['#f3a995','#ffe4c7','#ff9f79','#ffd0ab','#f1a57f'])
    c.fillRect(0,0,1132,480)
    for(let x=1;x<1132;x+=42){
      c.fillStyle='#622e3324';c.fillRect(x,0,2,480)
      c.fillStyle='#fff4';c.fillRect(x+2,0,1,480)
    }
    for(const x of [175,957]){
      c.drawImage(art,x-91,21,182,145)
      text(c,'PORTIMÃO',x,211,42,272,'#291d39',800)
      text(c,'2026',x,256,40,211,'#251933')
      text(c,'EUROPEAN CHAMPIONSHIPS',x,298,19,281,'#271527')
    }
    c.fillStyle='#292439';c.fillRect(366,82,400,200)
    c.fillStyle='#13141e';c.fillRect(373,88,386,188)
    text(c,'TRAMPOLINE',566,185,43,356,ice)
    text(c,'GYMNASTICS',566,228,34,312,'#ffd6b4')
    c.beginPath()
    c.arc(566,461,121,Math.PI,2*Math.PI)
    c.lineTo(687,480);c.lineTo(445,480);c.closePath()
    c.lineWidth=12;c.strokeStyle='#664350';c.stroke()
    c.fillStyle='#14101f';c.fill()
    c.fillStyle='#49405a';c.fillRect(564,342,5,138)
    return
  }
  if(stand==='multiusos'){
    c.fillStyle=gradient(c,0,60,1132,408,['#13368d','#0e1e47','#041234','#102e81'])
    c.fillRect(0,0,1132,480)
    for(let i=0;i<9;i++){
      const x=i*137
      c.fillStyle=gradient(c,x,0,x+137,0,['#0017533a','#3a7cef47','#15225511'])
      c.fillRect(x,0,137,480)
    }
    c.fillStyle='#151626';c.fillRect(276,63,580,277)
    c.drawImage(art,297,111,202,161)
    text(c,'GUIMARÃES',661,182,46,301,ice,900)
    text(c,'2024',656,232,40,241,'#77e9ac',600)
    for(const x of [140,992]){
      text(c,entry.edition+'th',x,157,53,166,ice)
      text(c,'TRAMPOLINE',x,196,28,204,ice)
      text(c,'EUROPEAN',x,224,21,188,ice)
      text(c,'CHAMPIONSHIPS',x,253,24,221,ice)
    }
    return
  }
  if(stand==='tricolour'){
    c.fillStyle=gradient(c,0,0,0,480,['#c0daeb',ice,'#10b675','#006948','#d62c32','#8c0931'])
    c.fillRect(0,0,1132,480)
    for(let i=0;i<13;i++){
      c.fillStyle=i%2?'#fff1':'#10233617'
      c.beginPath();c.moveTo(i*116-440,0);c.lineTo(i*116-374,0)
      c.lineTo(i*116+74,480);c.lineTo(i*116,480);c.fill()
    }
    c.shadowColor='#0a181e';c.shadowBlur=11
    text(c,'WELCOME',566,283,131,850,ice,900)
    return
  }
  if(stand==='raceway'){
    c.fillStyle=gradient(c,0,0,0,480,['#dad27e','#ffdd2e','#bd9929'])
    c.fillRect(0,0,1132,480)
    text(c,'PORTAL    C',566,321,248,852,'#131424',900)
    return
  }
  if(stand==='sofia')return armeec(c)
  if(stand==='scoreCube'){
    c.fillStyle=gradient(c,0,0,0,480,['#edf5ff',ice,'#d9e3f4'])
    c.fillRect(0,0,1132,480)
    for(let i=0;i<3;i++){
      c.beginPath()
      c.moveTo(306,98+i*42)
      c.bezierCurveTo(521,234+i*51,667,215+i*54,813-i*57,28+i*6)
      c.strokeStyle=['#355b97','#00906b','#d62f47'][i];c.lineWidth=29;c.stroke()
    }
    c.beginPath();c.arc(555,111,40,0,Math.PI*2)
    c.fillStyle=entry.colors[1];c.fill()
    text(c,'SOFIA '+year,566,423,100,901,'#12275a')
    return
  }
  if(stand==='baku'){
    c.fillStyle=gradient(c,0,0,1100,408,['#163141','#0b5359','#072638'])
    c.fillRect(0,0,1132,480)
    for(let i=0;i<18;i++){
      const x=i*69
      c.fillStyle=['#00a8a3','#81d9b0','#d6e7d4','#005e78'][i%4]
      c.beginPath();c.moveTo(x-32,0);c.lineTo(x+36,0);c.lineTo(x+55,80+Math.sin(i)*55);c.fill()
    }
    // Rising sprays on the green banks of the National Gymnastics Arena.
    for(let i=0;i<5;i++){
      c.fillStyle=['#ecefff','#a8dadb','#159e9e','#35b7a2','#b9cf57'][i]
      c.beginPath();c.moveTo(143+24*i,375)
      c.bezierCurveTo(220+30*i,271,156+64*i,244,72+102*i,118+(i-2)**2*20)
      c.bezierCurveTo(163+50*i,244,278+30*i,274,143+24*i,375)
      c.fill()
    }
    text(c,'BAKU',755,281,133,562,ice)
    text(c,'2018',754,379,80,268,'#8ee9ce',400)
    return
  }
  if(stand==='acrobats'){
    c.fillStyle='#0f0e19'
    c.fillRect(0,0,1132,480)
    const ink='#ff632e'
    for(const s of [-1,1]){
      // A set of cut-paper flight silhouettes against the black tabs.
      for(let i=0;i<3;i++){
        c.save()
        c.translate(566+s*(475-i*96),104+126*i)
        c.rotate(-s*(.41+1.67*i))
        c.scale(s,1)
        c.fillStyle=ink
        c.beginPath();c.arc(0,-52,11,0,Math.PI*2);c.fill()
        c.beginPath();c.ellipse(0,-10,13,36,-.09,0,Math.PI*2);c.fill()
        c.strokeStyle=ink;c.lineWidth=9;c.lineCap='round'
        for(const j of [-1,1]){
          c.beginPath()
          c.moveTo(0,-35);c.lineTo(j*13,-52);c.lineTo(j*9,-86)
          c.moveTo(3,14);c.lineTo(j*5,49);c.lineTo(j*3,85)
          c.stroke()
        }
        c.restore()
      }
    }
    text(c,'BAKU',566,211,114,454,ice)
    text(c,year,566,302,96,338,ink,400)
    return
  }
  const light=['pisuerga','clerestory'].includes(stand)
  const ink=light?'#162b4d':ice
  const wall=stand==='clerestory'?'#a5dab9':light?'#e5eaf0':base
  c.fillStyle=gradient(c,0,460,1030,10,[wall,wall,light?ice:a])
  c.fillRect(0,0,1132,480)
  c.drawImage(art,32,84,370,296)
  text(c,city.toUpperCase()+' '+year,721,239,78,682,ink)
  text(c,series.toUpperCase(),721,301,39,642,ink,500)
}
