// Original field-of-play graphics. The picker and the arena use the same
// artwork, drawn locally so the standalone pages never fetch an image.
import {worlds} from './catalog.js'

function path(c,color,points){
  c.fillStyle=color
  c.beginPath()
  for(const [x,y] of points)c.lineTo(x,y)
  c.closePath()
  c.fill()
}
function arc(c,x,y,rx,ry,angle,a,b,width,color){
  c.beginPath()
  c.ellipse(x,y,rx,ry,angle,a,b)
  c.lineWidth=width
  c.strokeStyle=color
  c.stroke()
}
function curve(c,color,width,...points){
  c.strokeStyle=color
  c.lineWidth=width
  c.beginPath()
  c.moveTo(...points[0])
  for(const point of points.slice(1))c.bezierCurveTo(...point)
  c.stroke()
}
function wash(c,stops,x=640,y=0){
  const g=c.createLinearGradient(0,0,x,y)
  stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color))
  return g
}

function graphic(c,{colors,art}){
  const [base,a,b]=colors
  c.fillStyle=base
  c.fillRect(0,0,640,200)
  switch(art){
    case 'river':
      c.fillStyle=wash(c,['#061047',base,'#067ee1'],590,140)
      c.fillRect(0,0,640,200)
      c.fillStyle=b
      c.beginPath();c.arc(480,85,57,0,2*Math.PI);c.fill()
      for(let i=0;i<9;i++){
        const y=116+i*9
        curve(c,i===1?'#edfcff':i%3?a:base,7,[0,y+58],[317,y-42,346,y+102,509,y-10],[558,y-46,591,y-24,645,y-80])
      }
      break
    case 'laurel':
      for(const s of [-1,1]){
        c.save()
        c.translate(480,95);c.scale(s,1)
        const ink=s>0?a:b
        arc(c,0,0,67,72,0,-.94,1.64,4,ink)
        c.rotate(1.26)
        for(let i=0;i<9;i++){
          c.fillStyle=ink
          c.beginPath();c.ellipse(72,0,6,16,.53,0,2*Math.PI);c.fill()
          c.rotate(-.28)
        }
        c.restore()
      }
      arc(c,480,88,42,42,0,0,Math.PI*2,3,'#fff')
      for(let i=-1;i<=1;i++)arc(c,480,88,13,42,i*Math.PI/3,0,Math.PI*2,2,'#baddfd')
      break
    case 'loops':
      for(let i=0;i<4;i++){
        const offset=i*8
        curve(c,[a,b,'#d57438',a][i],4,[0,152+offset],[365,116+offset,469,266,519,82+offset],
          [555,-32+offset,390,33+offset,439,112],[490,192,590,107+offset,665,35+offset])
      }
      break
    case 'speedway':
      c.fillStyle=wash(c,['#172133','#68788a',base],590,25)
      c.fillRect(0,0,640,200)
      for(let i=0;i<6;i++)arc(c,347,19,138+i*22,153+i*19,0,-.25,1.8,[7,2,12][i%3],i%2?a:b)
      c.fillStyle='#ffffffbf'
      for(let i=0;i<6;i++)for(let j=0;j<4;j++)
        if((i+j)%2===0)c.fillRect(371+i*13,44+j*13,13,13)
      break
    case 'mosaic':
      for(let i=0;i<8;i++)for(let j=0;j<8;j++){
        const x=404+20*i,y=17+20*j
        const color=[a,b,'#fefdf8','#09796c'][(i+j*3+Math.floor(i/3))%4]
        path(c,color,[[x,y],[x+19,y],[x+(j%2?19:0),y+19]])
      }
      for(let i=0;i<33;i++){
        c.fillStyle=i%2?a:b
        c.fillRect(i*20,188,19,12)
      }
      break
    case 'cross':
      for(const s of [-1,1]){
        c.save();c.translate(477,100);c.rotate(s*.61)
        for(const [color,w] of [[b,30],[a,12]]){
          c.fillStyle=color
          c.fillRect(-230,-w/2,460,w)
        }
        c.restore()
      }
      for(const [color,w] of [[b,57],[a,35]]){
        c.fillStyle=color
        c.fillRect(304,100-w/2,336,w)
        c.fillRect(477-w/2,0,w,200)
      }
      break
    case 'castle':
      for(let j=0;j<6;j++)arc(c,472,260,209+j*18,193+j*18,0,Math.PI,2*Math.PI,1.5,'#d1ee8552')
      c.fillStyle=b
      c.fillRect(400,93,164,58)
      for(const x of [397,461,525]){
        const y=x===461?30:58
        c.fillRect(x,y+10,42,112-y+10)
        for(let i=0;i<3;i++)c.fillRect(x+i*16,y,10,12)
        c.fillStyle=base;c.fillRect(x+17,y+22,8,22);c.fillStyle=b
      }
      for(let i=0;i<4;i++)curve(c,i%2?a:base,8,[0,193+i*9],[297,75+i*9,398,216+i*9,647,106+i*9])
      break
    case 'spire':
      c.fillStyle=wash(c,['#0c2d72',base,'#77c5ef'],590,170)
      c.fillRect(0,0,640,200)
      for(const [x,y,w] of [[362,112,265],[385,97,36],[448,87,71],[475,60,17],[540,97,36]]){
        c.fillStyle='#edfaff';c.fillRect(x,y,w,158-y)
        path(c,base,[[x-3,y],[x+w/2,y-12],[x+w+3,y]])
      }
      path(c,'#ffcc67',[[475,60],[483,9],[492,60]])
      for(let i=0;i<3;i++)curve(c,['#fff',base,a][i],12,[-5,153+i*12],[205,105+i*12,412,229+i*12,649,96+i*12])
      break
    case 'ribbons':{
      c.fillStyle=wash(c,['#200c40','#251370','#080b29'],520,160)
      c.fillRect(0,0,640,200)
      const loop=[[0,180],[190,119,278,236,436,103],[522,28,422,29,433,103],
        [446,196,579,120,541,63],[506,6,456,183,640,159]]
      for(let i=0;i<12;i++){
        c.save()
        c.translate(0,i*1.6-9)
        curve(c,wash(c,[b,'#931cc9',a,'#ff3f57','#ff8d75',a]),3,...loop)
        c.restore()
      }
      curve(c,'#b2e9ff',3,[241,201],[426,193,456,14,510,45],[566,77,502,194,648,143])
      break
    }
    case 'pixels':
      for(let j=0;j<13;j++)for(let i=0;i<40;i++){
        const blue=(i+j)%5===0
        c.fillStyle=blue?'#48abf3':i%11<5?a:b
        c.globalAlpha=(i<21&&j<10?.07:.87)*(.25+.75*Math.sin(i*.53+j*.61)**2)
        c.fillRect(i*16+2,j*16+2,10,10)
      }
      c.globalAlpha=1
      for(let i=0;i<3;i++)
        arc(c,485,100,68,35,i*Math.PI/3,0,Math.PI*2,8,[a,b,'#f9c054'][i])
      break
    case 'facets':
      for(let i=-4;i<17;i++)
        path(c,i%2?'#03072130':'#9a9ddd16',[[48*i,0],[48*i+124,200],[48*i+62,200]])
      for(let i=0;i<3;i++)
        arc(c,468,81-i*13,77,66,-.4,.05,3.03,10,[a,'#2c9d84','#e7ecff'][i])
      arc(c,465,72,24,24,0,0,Math.PI*2,6,b)
      break
    case 'orbit':
      c.fillStyle=wash(c,['#130d34',base,'#71195b'],565,175)
      c.fillRect(0,0,640,200)
      for(let i=0;i<18;i++)
        arc(c,495,98,88+i*9,40+i*8,-.55,0,Math.PI*2,1,i%3?'#ffffff33':b)
      for(let i=0;i<3;i++)arc(c,480+i*6,102,81,50,-.8,-1,2.75,5,a)
      break
    case 'sunrise':
      c.fillStyle=b
      c.fillRect(0,0,640,200)
      c.fillStyle=a
      c.beginPath();c.arc(487,98,59,0,2*Math.PI);c.fill()
      for(let i=0;i<7;i++)curve(c,base,3,[-5,165+i*6],[235,137+i*7,433,248+i*4,652,79+i*8])
      break
    case 'bridge':
      c.fillStyle=wash(c,['#123a52','#327970',a])
      c.fillRect(0,0,640,200)
      for(const x of [346,514,594]){
        c.fillStyle='#174252'
        c.fillRect(x,106,32,55)
        path(c,'#174252',[[x,106],[x+16,57],[x+32,106]])
      }
      for(const [x,s] of [[403,1],[494,-1]]){
        c.save();c.translate(x,162);c.rotate(-s*.91);c.scale(s,1)
        c.beginPath()
        for(let i=0;i<8;i++){
          c.moveTo(i*10,0);c.lineTo(i*10+5,10);c.lineTo(i*10+10,0)
        }
        c.lineTo(0,0);c.lineTo(0,10);c.lineTo(80,10)
        c.strokeStyle=b;c.lineWidth=2;c.stroke();c.restore()
      }
      for(let i=0;i<6;i++)
        curve(c,i%2?b:a,3,[0,159+9*i],[280,116+i*9,430,212+i*7,640,149+i*8])
      break
    case 'brush':
      for(let i=0;i<17;i++){
        const x=i*44
        path(c,'#fff2dc25',[[x,0],[x+26,0],[x-94,200],[x-104,200]])
      }
      for(const [color,angle] of [[a,-1.5],['#ffce44',.54],[b,2.65]]){
        for(let j=0;j<14;j++)arc(c,485,100,62+j*.96,59+j,-.64,angle+j*.045,angle+2.03,2,color)
      }
      break
    case 'tiles':
      for(let y=-1;y<6;y++)for(let x=-1;x<16;x++){
        const u=x*44,v=y*44
        c.globalAlpha=x<8?.12:.72
        path(c,(x+y)%2?a:b,[[u,v+22],[u+22,v],[u+44,v+22],[u+22,v+44]])
        path(c,base,[[u+22,v+6],[u+37,v+22],[u+22,v+36]])
      }
      c.globalAlpha=1
      break
    case 'wave':
      c.fillStyle=wash(c,['#593494','#636ace',a,b])
      c.fillRect(0,0,640,200)
      for(let i=0;i<4;i++)curve(c,i?'#ffffff34':'#fff',i?1.5:8,
        [-5,183+i*7],[289,102+8*i,295,258,407,116+i*7],[510,-28,423,274,552,97+i*7],[582,55,622,108,655,85+i*7])
      break
    case 'peaks':
      c.fillStyle=wash(c,[b,'#c9e4f0'],0,144)
      c.fillRect(0,0,640,200)
      for(const [x,y,r] of [[322,103,132],[636,76,167],[512,48,105],[390,82,105],[455,29,107],[578,68,112]]){
        path(c,base,[[x-r,195],[x,y],[x+r,195]])
        path(c,'#fff',[[x-r,195],[x,y],[x+r*.54,y+(195-y)*.54],[x+8,y+28],[x+29,y+80],[x-8,y+30],[x-r*.3,y+91],[x-23,y+46]])
        path(c,'#15448b',[[x,y],[x+r,195],[x+r*.28,195],[x+18,y+52],[x+42,y+81]])
      }
      curve(c,'#50358e',36,[-4,173],[179,88,393,258,644,117])
      curve(c,a,19,[-4,148],[141,92,303,257,650,144])
      break
    case 'flame':
      for(let i=0;i<9;i++)curve(c,i%2?a:b,7,[0,158+i*7],[312,124,497,261,509+i*7,16],
        [422+i*7,82,418+i*7,114,506+i*7,183])
      break
    case 'stripes':
      for(let i=0;i<3;i++)
        path(c,[a,b,'#25365f'][i],[[0,167+i*10],[443,167+i*10],[563+i*14,0],[587+i*14,0],[459+i*9,177+i*10],[0,177+i*10]])
      break
  }
}

export function ticket(canvas,entry){
  const c=canvas.getContext('2d')
  c.scale(canvas.width/250,canvas.height/200)
  c.translate(-355,0)
  graphic(c,entry)
}

export function backdrop(c,w,h,entry){
  c.scale(w/640,h/200)
  if(entry.stage)graphic(c,entry)
  else{
    // A courtside sign is much wider than the end screen. Continue the
    // pattern behind the lettering without flattening a circular emblem.
    c.save()
    c.translate(320,0);c.scale(.5,1)
    graphic(c,entry)
    c.scale(-1,1);graphic(c,entry)
    c.restore()
    const base=entry.art==='sunrise'?'#fafafb':entry.colors[0]
    const shade=c.createLinearGradient(0,0,390,0)
    shade.addColorStop(0,base);shade.addColorStop(.68,base);shade.addColorStop(1,base+'00')
    c.fillStyle=shade;c.fillRect(0,0,390,200)
    c.translate(0,-102);c.scale(1,2.05)
  }
  const pale=['sunrise','brush','peaks','stripes','mosaic'].includes(entry.art)
  c.fillStyle=pale?'#102749':'#fff'
  const city=entry.city.toUpperCase()
  c.font='italic 900 28px Arial'
  c.fillText(city,61,97,186)
  const width=Math.min(186,c.measureText(city).width)
  c.font='italic 500 28px Arial'
  c.fillText(entry.year,70+width,97)
  c.font='bold 11.5px Arial'
  const suffix=['TH','ST','ND','RD'][entry.edition%10]??'TH'
  const title=entry.edition+suffix+'  '+entry.series.toUpperCase().replace(' CHAMPIONSHIPS',' TRAMPOLINE CHAMPIONSHIPS')
  c.fillText(entry.subtitle??title,62,117,238)
}

export function ribbon(c,w,h,entry){
  c.fillStyle=entry.colors[0]
  c.fillRect(0,0,w,h)
  c.fillStyle=entry.colors[1]
  for(let i=0;i<4;i++){
    const x=25+i*29
    path(c,entry.colors[1+i%2],[[x,0],[x+22,0],[x-22,h],[x-44,h]])
  }
  c.fillStyle=['brush','stripes','mosaic'].includes(entry.art)?'#162241':'#fff'
  c.font='italic 900 54px Arial'
  c.fillText(entry.city.toUpperCase()+' '+entry.year,154,83,478)
  c.font='bold 25px Arial'
  c.fillText(entry.series.toUpperCase(),674,75,330)
}

// The enamel uses the artwork on the field. Round medals for Worlds,
// shields for Europeans, with the year struck into the bottom band.
export function badge(entry,type='image/png'){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=200
  const c=canvas.getContext('2d')
  const rim=new Path2D(entry.series===worlds?
    'M100 9a91 91 0 1 0 0 182a91 91 0 1 0 0-182':
    'M100 8Q140 8 185 26L185 90Q185 151 100 193Q15 151 15 90L15 26Q60 8 100 8Z')
  const gold=wash(c,['#d49741','#fff5bd','#f2bb4b','#fff3b9','#ce8630'],61,181)
  c.save()
  c.clip(rim)
  c.fillStyle='#121f39'
  c.fillRect(0,0,200,200)
  c.save()
  c.translate(100,79);c.scale(.81,.81);c.translate(-480,-100)
  graphic(c,entry)
  c.restore()
  c.fillStyle=wash(c,['#ffffff50','#ffffff00','#00082c22'],35,118)
  c.fillRect(0,0,200,130)
  c.fillStyle='#0c1835'
  c.fillRect(0,124,200,44)
  c.fillStyle=gold
  c.fillRect(0,124,200,3)
  c.fillRect(0,165,200,3)
  c.font='italic 900 33px Arial'
  c.textAlign='center'
  c.fillText(entry.year,99,158)
  for(const x of [45,155])path(c,gold,[[x,139],[x+5,146],[x,153],[x-5,146]])
  c.lineWidth=16;c.strokeStyle='#111c38';c.stroke(rim)
  c.lineWidth=11;c.strokeStyle=gold;c.stroke(rim)
  c.restore()
  c.lineWidth=6;c.strokeStyle=gold;c.stroke(rim)
  return canvas.toDataURL(type,.9)
}
