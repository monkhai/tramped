// Original front panels, in a 200 × 250 sewing pattern. Draw the same print
// on the game's fitted fabric and on the cut-out in the wardrobe. No photos,
// sponsor logos or per-pose maps. See README.md for the finals and references.
const red='#db1831',gold='#ffcb22',white='#fcfaf6',green='#037755'
const cut='M31 7 L62 1 C63 65 137 65 138 1 L169 7 Q162 79 198 94 C176 154 172 165 185 200 Q145 203 121 248 L79 248 Q55 203 15 200 C28 165 24 154 2 94 Q38 79 31 7Z'

function print(c,{id,team}){
  function fill(color,shape){
    c.fillStyle=color
    if(shape)c.fill(new Path2D(shape))
    else c.fillRect(0,0,200,250)
  }
  function line(color,width,shape){
    c.strokeStyle=color
    c.lineWidth=width
    c.stroke(new Path2D(shape))
  }
  function gradient(...colors){
    const g=c.createLinearGradient(0,21,0,204)
    colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color))
    fill(g)
  }
  function pair(draw){
    draw()
    c.save();c.translate(200,0);c.scale(-1,1)
    draw()
    c.restore()
  }
  function star(x,y,r){
    c.beginPath()
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5,s=i%2?r*.43:r
      c.lineTo(x+s*Math.sin(a),y-s*Math.cos(a))
    }
    c.fillStyle=gold;c.fill()
  }
  // Tiny national chest patches are intentionally simplified at game scale.
  function china(){
    fill('#ffcc5e','M85 64H115V85H85Z')
    fill('#d61924','M86 65H114V84H86Z')
    star(92,71,4)
    for(const [x,y] of [[98,67],[100,70],[100,73],[98,76]])star(x,y,1.3)
  }
  switch(id){
    case 'gym':
      // The singlet's pinstripes fade into the straps and waistband.
      gradient('#1d2e4a','#51769b','#365275','#192c48')
      for(let i=-14;i<=14;i++){
        const x=100+i*7
        const start=32+(i*i)%16
        fill('#102541b0',`M${x} ${start}l2 42 -1.4 62 .5 51 -1.1 25 -1 -79 -1.3 -59Z`)
        c.fillStyle='#b4cfdfaa'
        for(let y=52+(i*i)%13;y<104;y+=11)
          if((y+i)%3&&Math.hypot(x-135,y-75)>13)c.fillRect(x-.8,y,1.6,1.7)
      }
      fill('#606a87','M0 108L200 192V108L0 192Z')
      line('#172b46',1.4,'M0 108L200 192M0 192L200 108')
      pair(()=>{
        line('#172b46',17,'M31 7Q38 79 2 94')
        line('#83a6c8',1.2,'M38 6Q45 83 5 100')
      })
      // A small monochrome version of the Tramped crest.
      fill(white,'M130 82C134 85 143 83 144 75Q142 77 139 77L137 80Q139 77 136 75L131 71Q130 70 128 72L135 78Q133 81 130 82Z'+
        'M134 78L129 77Q126 76 128 73ZM139 76L131 70Q137 66 143 66L135 70Q145 70 143 75Q142 76 139 76Z')
      c.beginPath();c.arc(128,79.5,1.9,0,Math.PI*2);c.fill()
      break
    case 'nanjing-2026':
    case 'portimao-2026':
      // Litvinovich wore the same mint brushwork in the two finals.
      // Portimão had the neutral mark in place of the Belarus colours.
      fill('#101720')
      fill(white,'M69 0H131Q105 70 166 226H34Q95 70 69 0Z')
      pair(()=>{
        fill('#82e5d2','M26 7Q45 37 61 55L51 19Q97 71 24 172Q56 103 51 91L27 120Q42 84 37 67L10 36L48 65Z')
        fill('#267a79','M48 16L70 72L60 63L56 109L54 70L22 27L53 61Z')
        line('#9cead8',4,'M29 211Q31 155 69 98M4 59L35 89')
        line(white,1.6,'M53 4Q69 27 69 53M27 132Q48 93 44 75')
      })
      c.beginPath();c.arc(100,86,11,0,2*Math.PI)
      if(id==='nanjing-2026'){
        c.fillStyle='#e5b04f';c.fill()
        fill('#9b2635','M92 81H108L100 92Z')
      }else{
        c.strokeStyle='#526260';c.lineWidth=2;c.stroke()
        line('#526260',2.4,'M95 89L99 81L106 89')
      }
      break
    case 'pamplona-2025':
      gradient(gold,'#ff9223',red,white)
      for(let i=0;i<14;i++){
        const y=96+i*10
        fill(i%3===0?white:red,'M0 '+y+'Q120 '+(y-36)+' 208 '+(y-132)+'L200 '+(y-101)+'Z')
        for(let j=0;j<55;j++){
          const x=(j*31+i*17)%200
          c.fillRect(x,y-x*.31-x*x*.0013+Math.sin(j*4)*7,2,2)
        }
      }
      break
    case 'birmingham-2023':
      gradient('#ed2630',red,'#be0c23')
      pair(()=>{
        fill('#ffb221','M23 0L77 0L32 66L60 54L38 83L4 101Z')
        for(let i=0;i<14;i++)line('#ff8126',1.7,'M0 '+(69+5*i)+'Q31 '+(80+i*3)+' 60 '+(60+5*i))
        fill(gold,'M0 144L72 114L36 150L67 139L0 203Z')
        line('#f89d26',2.8,'M0 179L47 147M0 205L44 167')
      })
      break
    case 'sofia-2022':
      fill('#111116')
      fill('#252432','M0 124L200 58V186L0 250Z')
      c.save();c.translate(0,209);c.rotate(-.39)
      for(let i=0;i<14;i++){
        const h=33-Math.abs(6-i)*2
        for(const s of [-1,1]){
          c.save();c.scale(1,s)
          line('#ddddea',1.55,'M0 5Q-6 16 2 '+h+'Q12 17 8 5Z')
          c.restore()
        }
        c.translate(15,0)
      }
      c.restore()
      break
    case 'baku-2021':
      gradient('#ed2d34','#be0c23','#940d1a')
      pair(()=>{
        fill('#e6ad16','M31 4L62 0L80 35Q56 48 53 119Q42 65 46 48Z')
        fill('#fcd42d','M29 4L54 0L73 35L21 27Z')
        fill('#faf4ee','M0 77Q49 90 72 143L49 125L67 168L26 143L33 199H0Z')
        line('#851726',4,'M28 34L72 43M23 76L25 50L48 115')
        for(let i=0;i<7;i++)line('#b51c32',1.5,'M0 '+(74+i*7)+'Q33 '+(78+i*5)+' 49 '+(107+i*7))
      })
      break
    case 'tokyo-2019':
      gradient('#ffdb36','#ff8e18','#fa392b','#d91e2d')
      pair(()=>{
        for(let i=0;i<7;i++)fill(i%2?red:'#ba1128','M0 '+(80+i*15)+'l58 25 -58 -7Z')
      })
      break
    case 'st-petersburg-2018':
      gradient('#ff3032','#db1b26','#bc111b')
      for(let i=0;i<12;i++){
        const y=126+i*6
        fill('#521427','M0 '+y+'Q124 '+(y+48)+' 200 '+(y-12)+'L200 '+(y-6)+'Q120 '+(y+46)+' 0 '+(y+5)+'Z')
      }
      line('#561829',3,'M10 6L60 45L95 52M190 6L140 45L105 52')
      break
    case 'sofia-2017':
      gradient('#ff4730',red,'#c70a23')
      fill(gold,'M87 69L144 0H200V62L110 111L99 102L99 76Z')
      fill('#a01324','M0 54L104 96L106 127L0 87ZM0 105L98 152L194 112L95 187L0 134Z')
      for(let i=0;i<28;i++)line('#ffac4a52',1,'M0 '+(36+i*4)+'L99 '+(76+i*4)+'L200 '+(29+i*4))
      star(147,37,34);star(42,60,24);star(35,113,17);star(82,167,21);star(154,183,18)
      break
    case 'odense-2015':
      gradient('#e5252c','#ba0018',red)
      pair(()=>{
        fill(gold,'M100 160C66 91 0 53 52 45Q85 39 91 92Q65 50 49 65Q34 76 70 105L62 82L88 106L78 73L100 125Z')
        line(gold,4,'M0 93Q7 -29 94 52M0 76Q38 140 100 170M0 109Q64 155 22 208')
      })
      break
    case 'daytona-beach-2014':
      gradient('#e82531','#d51021','#ffb818')
      fill(gold,'M0 150L35 158L16 117L59 143L40 90L72 108L54 48L87 61L81 40L110 77L92 92L83 81Q124 113 92 134Q82 155 141 174L134 138L177 213H0Z')
      line(gold,5,'M77 71Q127 88 103 126T166 176')
      break
    case 'sofia-2013':
      gradient('#ffdf22','#ffbf05')
      pair(()=>{
        fill('#ef5524','M0 49Q48 89 66 219H0Z')
        for(let i=0;i<7;i++)line('#af162b',1.6,'M0 '+(68+9*i)+'Q57 109 '+(45-i*4)+' 214')
      })
      break
    case 'birmingham-2011':
      gradient('#ffca1c','#efb818')
      fill('#aa0c18','M0 69L100 120L200 69V250H0Z')
      line(gold,6,'M0 86L100 137L200 86')
      break
    case 'guimaraes-2024':
      gradient('#eef9f4','#7fddd5','#008188','#042a48')
      pair(()=>{
        fill('#b71a18','M0 40L32 118L14 217H0Z')
        for(let i=0;i<5;i++){
          fill(i%2?'#053849':white,'M'+(18+8*i)+' 47L'+(41+i*7)+' 214l-8 0Z')
          fill('#006271','M'+(31+i*9)+' 0L'+(53+i*7)+' 88L'+(49+i*6)+' 78Z')
        }
        line(white,2,'M0 120L77 109M0 160L85 126')
      })
      break
    case 'rimini-2022':
      gradient(white,'#e9eefb','#2850ad','#071f60')
      pair(()=>{
        fill('#132f80','M0 0H45L82 137L0 75Z')
        fill('#d42337','M0 100L100 156L0 123Z')
        line(white,4,'M0 135L100 167')
      })
      break
    case 'sochi-2021':
      gradient('#ac1435','#e72137','#b41026')
      fill(white,'M37 0L60 0L100 48L140 0L163 0L133 106L145 181L100 210L55 181L67 106Z')
      pair(()=>{
        for(let i=0;i<6;i++)line('#7f1732',2,'M'+(22+5*i)+' 0L56 '+(148+i*6)+'L5 '+(70+i*9))
        line('#ffdcb2',3,'M32 0L61 104L48 188')
        fill(red,'M0 168Q56 187 100 186V250H0Z')
      })
      break
    case 'baku-2018':
      fill(white)
      pair(()=>{
        fill('#3a4053','M0 33L58 182L43 124L52 213H0Z')
        line(red,3,'M45 0L79 113M0 105L58 182')
        line('#97ab50',4,'M37 0L73 99')
        line('#212b40',2,'M52 0L82 94')
      })
      fill(green,'M87 88H98V105H87Z');fill(red,'M98 88H115V105H98Z')
      break
    case 'valladolid-2016':
      gradient('#7487a0','#536e8b','#394865')
      pair(()=>{
        fill('#16213b','M0 12L45 66Q102 155 0 152Z')
        line('#de2634',17,'M29 32Q127 116 14 130')
        fill(white,'M0 0H66L49 30L3 78Z')
      })
      fill('#da2631','M87 68H113V79H87Z')
      fill(green,'M87 79H113V84H87Z')
      break
    case 'guimaraes-2014':
      fill(red)
      pair(()=>{
        fill(white,'M0 0H60L25 77L95 177L0 116Z')
        fill('#157958','M0 0H33L17 70L73 136L0 98Z')
      })
      break
    case 'st-petersburg-2012':
      gradient('#a5192b','#8c0c1b','#c2192a')
      pair(()=>{
        for(let i=0;i<3;i++)line('#ffe28b',4,'M'+(12+i*9)+' 54Q'+(33+i*8)+' 133 '+(10+i*7)+' 210')
        for(let i=0;i<9;i++)line('#e4323533',3,'M0 '+(111+i*9)+'L87 '+(142+i*9))
      })
      break
    default: throw Error('Missing leotard for '+id)
  }
  if(team==='CHN')china()
}

// The raglan sleeves frame a single print down to the leg binding.
const fittedCut='M76 4Q100 22 124 4L154 16Q165 21 169 58L198 196L174 202L143 83Q134 120 157 204C135 202 120 233 105 247H95C80 233 65 202 43 204Q66 120 57 83L26 202L2 196L31 58Q35 21 46 16Z'
function fittedSwatch(c,entry){
  const suit=c.createLinearGradient(0,0,0,230)
  suit.addColorStop(0,'#3d5074');suit.addColorStop(1,'#14243e')
  c.fillStyle=suit
  c.fillRect(0,0,200,250)
  c.save()
  c.clip(new Path2D('M75 5Q100 21 125 5L143 66L143 83L166 250H34L57 83L57 66Z'))
  const steel=c.createLinearGradient(0,0,0,245)
  steel.addColorStop(0,'#5b83ad');steel.addColorStop(1,'#214064')
  c.fillStyle=steel
  c.fillRect(0,0,200,250)
  for(let i=-10;i<=10;i++){
    c.fillStyle='#102541aa'
    c.fillRect(99+i*5,3,1.2,245)
    for(let y=30+(i*i)%9;y<180;y+=8){
      c.fillStyle=(y+i)%3?'#c5daed':'white'
      c.fillRect(99+i*5,y,1.6,1.8)
    }
  }
  if(entry.id==='gym'){
    c.fillStyle='#606a87'
    c.fill(new Path2D('M52 102L148 146V102L52 146Z'))
    c.fillStyle='white'
    c.fill(new Path2D('M111 47L121 41L129 48L118 55Z'))
  }else{
    // Keep the badges at chest height. As on the rig, the lower part
    // of the pattern gets more stretch from the waist to the binding.
    for(const [top,scale] of [[0,.8],[120,1.8]]){
      c.save()
      c.beginPath();c.rect(0,top,200,250-top);c.clip()
      c.translate(41,top);c.scale(.59,scale);c.translate(0,-top/.8)
      print(c,entry)
      c.restore()
    }
  }
  c.restore()
  c.fillStyle='#dce9f7'
  for(let y=112;y<192;y+=6)for(let dx=-6;dx<=6;dx+=6){
    const x=34-(y-112)*.23+dx
    c.fillRect(x,y,1.7,1.7);c.fillRect(198-x,y,1.7,1.7)
  }
}

// Cut and light the catalogue swatches only. Gameplay uses the uncut print
// and gets the armholes, binding, seam highlights and folds from the rig.
export function leotardArt(canvas,entry,swatch=false,female=false){
  const c=canvas.getContext('2d')
  c.save()
  c.scale(canvas.width/200,canvas.height/250)
  c.clearRect(0,0,200,250)
  const outline=swatch?new Path2D(female?fittedCut:cut):null
  if(swatch)c.clip(outline)
  if(swatch&&female)fittedSwatch(c,entry)
  else print(c,entry)
  if(swatch){
    const shade=c.createLinearGradient(0,0,200,0)
    for(const [offset,color] of [[0,'#020417af'],[.28,'#fff6'],[.46,'#fff0'],[.74,'#0000'],[1,'#030617b0']])
      shade.addColorStop(offset,color)
    c.fillStyle=shade;c.fillRect(0,0,200,250)
    c.lineWidth=9;c.strokeStyle='#0a122b66';c.stroke(outline)
    c.lineWidth=4;c.strokeStyle=female||entry.id==='gym'?'#192d48':'#ffffff88';c.stroke(outline)
  }
  c.restore()
  return canvas
}
