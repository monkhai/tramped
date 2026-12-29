// The 2012 Europeans occupied one end of the Sports and Concert
// Complex. The partition, both flag lines and the short bank of judges
// face the green floor. The fixed orange seating is at either end.
import {rgb,backdrop,valance,resultsPanel} from './scenery.js'

const white=rgb('#f6f8ff'),black=rgb('#111223'),steel=rgb('#a2a2ac')
const print=(x,w)=>[backdrop[0]+x,backdrop[1]+8,w,464]
const rolls=[print(8,380),print(400,140),print(552,178),print(742,178),print(932,188)]

export function oldPetersburgArt(tile){
  // Shallow dark folds run down the hanging white pennants, including
  // the two much longer federation banners either side of the crests.
  rolls.forEach(([x,y,w,h],i)=>tile([x,y,w,h],c=>{
    const fill=c.createLinearGradient(0,0,w,0)
    for(const [s,v] of [[0,'#cccdd4'],[.1,'#f9f9ff'],[.68,'#ebe9e8'],[.87,'#f8f9ff'],[1,'#cacbd3']]){
      fill.addColorStop(s,v)
    }
    c.fillStyle=fill;c.fillRect(0,0,w,h)
    c.textAlign='center'
    if(!i){
      c.scale(1,h/171)
      for(let j=0;j<10;j++){
        c.fillStyle=j%2?'#2885a3':'#dd6f4c'
        c.beginPath()
        c.ellipse(59+31*Math.sin(.61*j),86+60*Math.cos(.61*j),8,24,.68,0,2*Math.PI)
        c.fill()
      }
      c.fillStyle='#1a2944';c.font='bold 24px Arial'
      c.fillText('23rd EUROPEAN',222,48,211)
      c.fillText('CHAMPIONSHIPS',222,75,224)
      c.font='15px Arial'
      c.fillText('TRAMPOLINE  /  TUMBLING',222,102,228)
      c.fillText('ST. PETERSBURG   2012',222,133,221)
    }else if(i===2){
      // Crossed anchors and a vertical gold sceptre on the city shield.
      c.scale(1,h/w)
      c.fillStyle='#b83c41'
      c.beginPath();c.moveTo(14,12);c.lineTo(w-14,12);c.lineTo(w-14,112)
      c.quadraticCurveTo(w-14,146,w/2,167)
      c.quadraticCurveTo(14,146,14,112);c.fill()
      c.translate(w/2,84)
      for(const a of [-.72,.72,0]){
        c.save();c.rotate(a)
        c.lineWidth=8
        c.strokeStyle=a?'#e9ebed':'#ecc267'
        c.beginPath();c.moveTo(0,-62);c.lineTo(0,64);c.stroke()
        c.beginPath();c.arc(0,-55,8,0,2*Math.PI);c.stroke()
        if(a){
          c.beginPath();c.arc(0,35,27,.21,2.93);c.stroke()
          c.beginPath();c.moveTo(-16,-38);c.lineTo(16,-38);c.stroke()
        }
        c.restore()
      }
    }else{
      c.save();c.scale(1,i===1?1:h/w)
      c.translate(.5*w,.49*w)
      for(let j=0;j<12;j++){
        c.rotate(Math.PI/6)
        c.fillStyle=i===3?'#aa8951':i===4&&j%2?'#c86649':'#356589'
        c.beginPath();c.ellipse(.27*w,0,w*.146,w*.051,-.69,0,Math.PI*2);c.fill()
      }
      c.restore()
      if(i===1){
        c.font='bold 15px Arial';c.fillStyle='#375774'
        c.fillText('EUROPEAN',w/2,159);c.fillText('GYMNASTICS',w/2,180)
        c.fillStyle='#c95b50';c.fillRect(0,h-14,w,14)
        c.fillStyle='#326187';c.fillRect(0,h-27,w,13)
      }
    }
  }))

  // A short garland repeats along the black skirt of the jury platform.
  // Keep real transparency in the scalloped edges.
  tile(valance,(c,w,h)=>{
    c.clearRect(0,0,w,h)
    for(let row=0;row<3;row++)for(let j=0;j<36;j++){
      const x=(j+.5)*w/36+2.5*Math.cos(1.7*j+row),y=23+row*30+3*Math.sin(j*.8-row)
      const green=(j+row)%4<2
      const paint=c.createRadialGradient(x-6,y-7,1,x,y,21)
      paint.addColorStop(0,green?'#f3ffd1':'#fafcff')
      paint.addColorStop(.45,green?'#a4dc4a':'#e8eff6')
      paint.addColorStop(1,green?'#40862e':'#97acc2')
      c.fillStyle=paint;c.beginPath();c.arc(x,y,20,0,2*Math.PI);c.fill()
    }
  })
  tile(resultsPanel,(c,w,h)=>{
    c.fillStyle='#181b27';c.fillRect(0,0,w,h)
    c.fillStyle='#f9fafe';c.font='bold 23px Arial';c.textAlign='center'
    c.fillText('TRAMPOLINE',w*.5,44)
    c.font='17px Arial';c.fillText('ST. PETERSBURG  2012',w*.5,73)
    for(let i=0;i<4;i++){
      c.fillRect(40,92+i*22,107+i%3*41,6)
      c.fillRect(293,92+i*22,44,6)
    }
  })
}

export function oldPetersburg(g,flag){
  // Broad panels, unlike the narrow folds of the temporary drapes.
  const cloth=rgb('#292e5a')
  g.box(0,0,-17.34,57.7,1.69,.25,rgb('#87879a'))
  for(let i=-8;i<8;i++){
    const x=(i+.5)*3.6,r=.83+.17*Math.cos(1.58*i)
    g.front(x,1.68,-17.31,3.607,15.21,cloth,null,[r,.88*r,1.74*r,1.52*r])
    g.front(x-1.78,1.68,-17.27,.04,15.21,black)
  }
  const order=[[11,19,10,0,27,2,3,13,1,4,28,14,21,6,5,7],[9,12,20,22,15,32,18,8]]
  for(const [row,ids] of order.entries()){
    const y=12.54-1.89*row,z=-14.62+row*.11
    g.rod([-11.52,y,z],[11.52,y,z],.033,steel)
    for(const [i,id] of ids.entries()){
      flag(g,(i-(ids.length-1)/2)*1.17,y-.022,z,1.106,1.77,id,true)
    }
  }
  g.rod([-11.42,8.66,-14.57],[11.42,8.66,-14.57],.023,steel)
  for(const x of [-10.9,0,10.9])g.rod([x,8.66,-14.61],[x,17.11,-14.61],.018,black)
  const orderOfPrints=[0,1,2,3,4,1]
  for(const [i,x] of [-7.14,-3.69,-1.51,1.5,4.37,6.7].entries()){
    const index=orderOfPrints[i]
    const w=index===1?1.13:index?2.32:4.62,h=index===1?4.42:2.39
    g.front(x,8.61-h,-14.48,w,h,white,rolls[index],[.68,.78,.92,.99])
  }
  for(const side of [-1,1]){
    const x=side*11.7
    g.box(x,3.02,-14.51,4.18,2.42,.17,black)
    g.front(x,3.1,-14.42,4.02,2.26,white,resultsPanel)
    for(const dx of [-1.62,1.62])g.rod([x+dx,5.4,-14.51],[x+dx,14.22,-14.51],.017,steel)
    // Fabric and the garland follow the side galleries towards the track.
    for(let i=0;i<5;i++){
      const a=side*28.77,z=side*(i-2)*6.46
      g.face([a,3.95,z-side*3.23],[a,3.95,z+side*3.23],[a,4.47,z+side*3.23],[a,4.47,z-side*3.23],
        white,valance)
    }
  }
}

export function skkPodium(g,desk){
  const {x,z,width,height}=desk
  for(const i of [-1,0,1]){
    g.front(x+i*width/3,height-.051,z+.42,width/3,.55,white,valance)
  }
  for(const s of [-1,1]){
    for(let i=0;i<3;i++)g.box(x+s*(width/2+.69),i*.13,z+.43-i*.24,1.17,.14,.26,steel)
  }
}
