// The sewing charts use millimetres. Each half of the torso occupies
// 400 × 720, with a separate 200 × 640 wrap for each sleeve. The swatch
// and the moving mesh read the same drawings. No photography is shipped.
import {women} from './finals.js'

const white='#f2f3f5',silver='#c9d1e1',navy='#10182f',red='#c51b39',crystal='#f3f7ff'
const edge=p=>'#'+p.edge.toString(16).padStart(6,'0')

function paint(c,swatch){
  function path(shape){return typeof shape==='string'?new Path2D(shape):shape}
  function fill(colour,shape){
    c.fillStyle=colour
    if(shape)c.fill(path(shape))
    else c.fillRect(-5,-5,410,730)
  }
  function line(colour,w,shape){
    c.strokeStyle=colour
    c.lineWidth=w
    c.stroke(path(shape))
  }
  function fade(...stops){
    const g=c.createLinearGradient(0,0,0,720)
    stops.forEach((s,i)=>Array.isArray(s)?g.addColorStop(s[0],s[1]):g.addColorStop(i/(stops.length-1),s))
    return g
  }
  function clip(shape,fn){
    c.save();c.clip(path(shape));fn();c.restore()
  }
  function pair(fn){
    fn()
    c.save();c.translate(400,0);c.scale(-1,1);fn();c.restore()
  }
  // Alpha records the fraction of each texel covered by stones. Keep a
  // nonzero alpha so the backing colour survives canvas premultiplication.
  function sparkle(fn){
    if(swatch)return
    c.save()
    c.globalCompositeOperation='destination-out'
    c.globalAlpha=.68
    fn()
    c.restore()
  }
  function beads(shape,pitch=6,r=1.65,colour=crystal){
    c.save()
    c.lineCap='round'
    c.setLineDash([.05,pitch])
    line(colour,r*2,shape)
    sparkle(()=>line('#000',r*2,shape))
    c.restore()
  }
  // Fixed seed, independent of camera, pose and selection history.
  function scatter(x,y,w,h,count,size=1.4,colour=crystal){
    let seed=1933
    const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
    const dots=new Path2D()
    for(let j=0;j<count;j++){
      const a=x+w*random(),b=y+h*random(),r=size*(.58+.69*random())
      dots.moveTo(a+r,b);dots.arc(a,b,r,0,Math.PI*2)
    }
    fill(colour,dots)
    sparkle(()=>fill('#000',dots))
  }
  function flag(x,y,w,team){
    c.save()
    c.translate(x,y);c.scale(w/54,w/54)
    c.fillStyle=white;c.fillRect(-1,-1,56,38)
    if(team==='GBR'){
      clip('M0 0H54V36H0Z',()=>{
        fill('#16316c')
        const saltire='M-3 -2L57 38M-3 38L57 -2'
        line(white,8,saltire);line(red,3.1,saltire)
        const cross='M27 0V36M0 18H54'
        line(white,13,cross);line(red,8,cross)
      })
    }else if(team==='CHN'){
      c.fillStyle='#d9202e';c.fillRect(0,0,54,36)
      for(const [a,b,r] of [[10,10,5.7],[19,4,2],[23,8,2],[23,13,2],[19,17,2]]){
        c.fillStyle='#ffe36b';c.beginPath()
        for(let i=0;i<10;i++){
          const t=i*Math.PI/5,s=i%2?.42*r:r
          c.lineTo(a+Math.sin(t)*s,b-Math.cos(t)*s)
        }
        c.fill()
      }
    }else if(team==='RUS'){
      c.fillStyle='#335592';c.fillRect(0,12,54,12)
      c.fillStyle=red;c.fillRect(0,24,54,12)
    }else if(team==='JPN'){
      c.fillStyle='#b40e32';c.beginPath();c.arc(27,18,10,0,Math.PI*2);c.fill()
    }
    c.restore()
  }
  return {c,fill,line,fade,clip,pair,beads,scatter,flag}
}

// The British cross is displaced towards the gymnast's left. Its silver
// core and the red arms are individual stones on a pale stretch ground.
function union(tools,back,id){
  const {c,fill,line,fade,clip,beads,scatter,flag}=tools
  const sky=fade('#fffdfb','#f5f6fc','#e1e6f2')
  const cut='M0 335Q120 390 224 406Q320 383 400 325'
  const hue=id==='guimaraes-2024'?'#cc1048':'#ae132d'
  fill(fade('#17244a','#17244b','#0c1637'))
  clip(cut+'V0H0Z',()=>{
    fill(sky)
    c.save()
    if(back){c.translate(400,0);c.scale(-1,1)}
    // The diagonal arms are two unequal bands with a white gap. The
    // upper one gets wider as it turns over the right side of the ribs.
    const diagonals='M-15 89L249 220M-15 138L229 227M291 221L420 118M294 248L421 164'+
      'M-15 380L231 265M-15 424L238 277M291 265L426 378M306 284L428 421'
    line(hue+'75',10,diagonals)
    for(let i=-1;i<=1;i++){
      c.save();c.translate(0,i*4.1)
      beads(diagonals,4,1.78,hue)
      c.restore()
    }
    for(let i=0;i<5;i++)beads('M-4 '+(77+i*4.35)+'L226 '+(191+i*3.95)+
      'M-4 '+(365-i*4.3)+'L234 '+(262-i*4.1),4,1.82,hue)
    const cross='M-12 242H412M266 -10V463'
    line(white,103,cross)
    line(hue+'85',91,cross)
    line(white,58,cross)
    line('#9caed098',41,cross)
    for(let i=-11;i<=11;i++){
      const d=i*3.98,a=266+d,b=242+d,outer=Math.abs(i)>6
      if(Math.abs(i)===6)continue
      const colour=outer?hue:i%3===0?'#809dc2':'#b1bfd7'
      const side=outer?46:23
      beads('M'+a+' 0V466',3.97,1.77,colour)
      beads('M0 '+b+'H'+(266-side)+'M'+(266+side)+' '+b+'H400',3.97,1.77,colour)
    }
    scatter(0,219,400,41,128,1.68)
    scatter(246,27,40,385,116,1.53)
    c.restore()
    scatter(0,33,400,384,465,1.48,'#a6b4cc')
  })
  beads(cut,4,1.9,hue)
  if(!back)flag(283,447,51,'GBR')
}

function water(tools,back,id){
  const {c,fill,line,fade,beads,scatter,flag,clip}=tools
  const hu=id==='pamplona-2025'
  const deep=hu?'#14377f':'#153695',mid=hu?'#5e83cb':'#6983d1'
  const ink=hu?'#325292':'#2545a2'
  fill(fade('#f1f4ff',[.19,'#e5eafd'],[.38,'#9eb2e7'],[.59,mid],[.84,deep],'#13266d'))

  // A blue feather splits into long, sharp barbs. Keep a dark edge
  // beside the silver stones so the curve survives a smaller mip.
  function plume(shape,colour,edge,pitch=6.2){
    fill(colour,shape)
    line('#f0f4ff61',1.5,shape)
    if(!edge)return
    line('#213e8048',4.7,edge)
    beads(edge,pitch,1.86,'#d6e2fc')
  }
  if(back){
    // Winding stems rise from the opposite hip on the back panel.
    const stem='M-23 511C100 278 219 365 364 176C290 339 149 307 -23 511Z'
    plume(stem,'#254597','M-20 506C101 276 216 362 365 173')
    for(let i=0;i<4;i++){
      const x=407-38*i,y=211+69*i
      const ridge='M-20 '+(553+18*i)+'C137 '+(330+i*45)+' '+(x-7)+' '+(y+44)+' '+x+' '+y
      plume(ridge+'Q'+(x-68)+' '+(y+127)+' 124 '+(466+46*i)+'Z',
        i%2?'#274eaa':'#e1f1ff79',ridge)
    }
    for(let j=0;j<3;j++){
      c.save();c.translate(41*j,56*j)
      const vine='M43 273C41 201 123 188 111 133C106 105 81 113 91 134'
      line('#4464b5',2.2,vine);beads(vine,5.4,1.58,ink);c.restore()
    }
    scatter(0,30,400,518,475,1.25)
    return
  }

  // The individual-final photographs show a pair of swept wings
  // converging over a pale spiral above the hip. The long quills fan out
  // from one point on the left.
  const origin=hu?394:383
  const feathers=[
    ['#203c896b',-15,-53,327,336,410,287,257,398],
    ['#c4d5ffb8',  3,-26,201,347,425,416,190,372],
    ['#183c9d',    6, -6,241,369,387,478,268,408],
    ['#9cb9ffac',  3,  0,226,389,403,562,232,441],
    ['#142e8fb3', -3,  8,143,408,352,570,221,457],
    ['#e0ecffad', -6, 10,123,438,298,618,175,468],
    ['#648be7bd',-11, 26, 80,452,217,666,128,555],
    ['#122c7fa1',-18, 38, 51,469,161,695, 70,583]
  ]
  for(const [dye,x,y,a,b,tip,z,u,v] of feathers){
    const arc='M'+(47+x)+' '+(origin+y)+'Q'+a+' '+b+' '+tip+' '+z
    plume(arc+'Q'+u+' '+v+' '+(39+x)+' '+(origin+y+15)+'Z',dye,arc,7.6)
  }
  const wing='M-12 144Q56 196 106 181Q145 176 187 210C234 158 302 209 368 139Q353 178 299 210Q362 199 410 167Q348 235 280 226Q351 241 389 222Q313 270 226 241Q267 285 332 274Q286 309 217 282C255 344 240 385 183 391Q224 358 179 304C208 377 101 396 48 397Q161 360 122 291Q46 291 -10 242Q55 264 84 238Q30 225 -12 144Z'
  plume(wing,deep,wing,5.6)
  clip(wing,()=>scatter(19,150,365,218,381,1.5,'#c0cff5'))
  const veins=[
    'M5 171Q67 221 113 195Q163 187 187 217Q226 175 304 192Q348 178 373 148',
    'M35 200Q72 239 127 214Q173 199 195 225Q240 201 310 205',
    'M36 266Q101 276 130 229Q154 209 190 233C233 201 326 226 378 204',
    'M11 243Q81 269 122 234C170 172 217 326 301 284',
    'M38 277Q105 312 140 250C137 333 155 372 50 397',
    'M166 227Q254 345 192 379Q143 400 61 398',
    'M150 225Q197 339 113 373'
  ]
  for(const path of veins){
    line('#c3d2ff60',4.6,path)
    beads(path,6.6,2.12)
  }
  // A broken ring just below the wing, visible against the dark blue.
  const curl='M62 388Q132 377 183 340C237 299 267 359 212 369Q189 371 207 349'
  line('#f0f6fec9',7.3,curl);beads(curl,5.45,2.18)
  fill('#dce5ff','M8 24H378L403 157C304 99 308 215 186 202Q149 167 67 172L5 140Z')
  for(const shape of [
    'M34 32C76 114 108 77 128 133Q86 109 34 32Z',
    'M91 84Q120 156 183 165Q122 172 91 84Z',
    'M226 98Q246 146 343 159Q262 119 226 98Z',
    'M290 64Q252 108 395 144Q262 141 290 64Z'
  ])plume(shape,'#89a8e3')
  // Two staggered rows follow the neckline. The centre is kept clear
  // for a blue frog closure and the sewn flag below it.
  for(let i=0;i<3;i++){
    const path='M'+(92+10*i)+' -7Q115 '+(33+i*7)+' 172 '+(29+i*5)+
      'M'+(308-10*i)+' -7Q285 '+(33+i*7)+' 228 '+(29+i*5)
    beads(path,5.12,2.02,i===1?deep:'#a3b2d1')
  }
  for(const ridge of [
    'M28 -3Q48 140 155 187','M58 0Q85 127 193 180',
    'M105 0Q127 136 188 167','M298 59Q221 86 355 136',
    'M257 69Q222 133 332 152','M163 98Q236 161 287 179'
  ]){
    line('#6c83bd6e',4.3,ridge)
    beads(ridge,6.8,2.09,ink)
    c.save();c.translate(5,-3);beads(ridge,6.8,2.01);c.restore()
  }
  scatter(0,23,400,476,hu?530:428,1.27,'#e9f1ff')
  fill('#c71731',hu?'M267 31Q311 18 330 64Q299 37 267 31Z':'M270 28Q313 17 335 66Q300 38 270 28Z')
  // Keep the patch above the scattered crystals on the sewing chart.
  flag(hu?161:164,hu?42:39,hu?78:72,'CHN')
}

// The geometry is continuous around the sides. Keep changes of dye on
// the same course at both edges and reserve country patches for one face.
function panel(t,id,back){
  const {c,fill,line,fade,clip,pair,beads,scatter,flag}=t
  c.lineJoin='round'
  switch(id){
    case 'gym':
      fill(fade('#43648a','#1b3862','#102345'))
      pair(()=>{
        fill('#7797ba','M1 9Q40 299 262 418Q76 348 1 214Z')
        line('#d9e9fa',8,'M30 0Q51 281 353 478')
        for(let j=0;j<4;j++)beads('M'+(46+11*j)+' 0Q72 270 355 '+(466-9*j),8,2)
      })
      scatter(34,50,332,252,360,1.9)
      break
    case 'nanjing-2026':
    case 'pamplona-2025':
      water(t,back,id)
      break
    case 'birmingham-2023':
    case 'guimaraes-2024':
      union(t,back,id)
      break
    case 'sofia-2022':{
      // The silver column drops between four alternating planes.
      const fire=fade('#fa7434','#c4421d','#a52a1d')
      fill(fade('#231f2c','#231729','#0d1021'))
      fill(white,'M-1 0H401V260L202 333L0 196Z')
      fill('#231a28','M0 85L199 243L199 335L0 215Z')
      fill(fire,'M404 0H335L208 119V334L402 202ZM-1 214L184 325L0 467Z')
      fill('#e8dfdd','M167 205L201 113L215 318L203 504L187 321Z')
      line('#ecd6c0',4.8,'M0 212L201 330L400 202M204 124L342 0')
      for(let i=-3;i<=3;i++){
        const x=201+i*5
        beads('M'+x+' '+(181+Math.abs(i)*14)+'V'+(496-31*Math.abs(i)),4.7,1.89)
      }
      for(let i=0;i<9;i++){
        const x=233+14*i
        beads('M'+x+' '+(116-11*i)+'V'+(296-6*i),6,1.58,i%3?silver:white)
      }
      beads('M10 99L196 246M14 205L190 313M16 232L151 312',4.5,1.77)
      scatter(34,31,344,312,555)
      if(!back)flag(109,117,38,'JPN')
      break
    }
    case 'baku-2021':
      fill(fade('#f9f6f3',[.19,'#e1dfe9'],[.41,'#14284a'],[.58,'#151e3e'],[.78,'#981d3b'],'#cb1731'))
      pair(()=>{
        fill('#b1263e','M8 0H72Q90 140 203 268Q91 182 8 38ZM97 0Q103 101 202 239Q91 124 77 0Z')
        for(let i=0;i<4;i++)beads('M'+(72+10*i)+' 0Q120 179 200 '+(252+10*i),5.4,1.8)
      })
      for(let j=0;j<6;j++)beads('M20 '+(304+14*j)+'Q165 '+(528+11*j)+' 377 '+(345+13*j),6.7,1.65)
      scatter(10,120,380,400,1050)
      if(!back)flag(277,497,46,'GBR')
      break
    case 'tokyo-2019':
      fill(fade('#c82132',[.34,'#bd172d'],[.57,'#621d36'],'#15152b'))
      pair(()=>{
        fill('#21182e','M0 76Q79 115 157 231L200 301V385L0 391Z')
        fill(white,'M22 72Q75 266 190 312L198 357Q99 318 2 290V266L120 301Q40 187 22 72Z')
        fill('#dd253a','M49 86Q130 162 187 283Q61 271 49 86Z')
        fill('#281628','M27 516Q99 333 200 348V720H0Z')
        fill(white,'M0 386Q82 311 200 338V352Q82 338 0 424Z')
        fill(white,'M94 20L195 182L200 316L161 233Z')
        line('#211934',9,'M103 35L200 217L200 347')
        beads('M35 70Q76 211 178 277M91 32L176 179M5 387Q100 316 198 340',4.6,1.65)
        scatter(94,430,104,104,312,1.28,'#ab8b93')
      })
      scatter(46,46,308,237,843,1.55)
      break
    case 'st-petersburg-2018':{
      fill('#0c0d17')
      const band='M-3 106Q110 136 200 211Q270 142 403 106'
      fill(fade('#60566a','#2a2633','#12121c'),band+'V-2H-3Z')
      line('#090a12',17,band)
      scatter(43,17,314,151,310,1.55,'#dce0ee')
      // Dense stone rays radiate from the little centre badge. The
      // dark waist carries only the red loop beneath each arm.
      pair(()=>{
        for(let j=0;j<6;j++)beads('M15 '+(126+j*8)+'Q112 '+(155+10*j)+
          ' 186 '+(235+j*17),7+j*.53,2.05-j*.08)
        beads('M20 62Q121 97 186 184',12,2.1)
        line('#991633',6,'M-5 252C92 326 93 462 18 446C-5 425 30 375 59 384Q77 438 2 494')
        beads('M0 283Q43 329 72 420M.1 459Q44 390 48 414',6.9,1.73)
      })
      scatter(30,201,341,148,456,1.58)
      if(!back){
        const leaf='M200 161L208 176L215 171L212 195L226 183L228 191L244 187L239 201L245 203L225 218L231 224L202 221L202 239H198V221L169 224L175 218L155 203L161 201L156 187L172 191L174 183L188 195L185 171L192 176Z'
        line('#e5d9e5',6.1,leaf)
        fill('#a60d2c',leaf)
        beads('M164 221Q197 228 236 220M159 201L184 179M226 179L243 202',4.7,2.05)
        fill('#f3efeb','M273 77a24 26 0 1 0 48 0a24 26 0 1 0 -48 0')
        fill('#bc1a2b','M297 56L302 69L314 66L310 80L298 84L296 92L294 83L284 81L280 67L291 70Z')
      }
      break
    }
    case 'sofia-2017':
      fill(fade('#df303d','#a71928','#991426'))
      fill('#ebe9ed','M0 100L239 376L0 421Z')
      fill('#158758','M0 0Q185 249 400 290V451Q135 368 0 177Z')
      fill('#071831','M-1 317L401 497V720H0Z')
      fill('#071724','M128 217L423 379L423 451Z')
      line(white,7,'M0 315L400 497M0 4Q185 249 400 290')
      beads('M106 198L372 350L374 386ZM139 244L335 368',5,1.7)
      break
    case 'odense-2015':
      fill(fade('#291339','#4c1b73','#29134d'))
      fill('#171124','M31 0H399V145Q95 427 31 0')
      line(silver,5,'M48 41Q302 445 383 94M354 74Q19 166 112 532')
      for(let i=0;i<5;i++)beads('M'+(75+8*i)+' 0Q128 '+(472-i*21)+' 364 100M342 48Q'+(8+20*i)+' 211 119 '+(506-16*i),7,1.72)
      if(!back)flag(177,105,54,'CHN')
      break
    case 'daytona-beach-2014':
      fill(fade('#ffe223',[.23,'#ffce15'],[.38,'#f73915'],[.72,'#dc161e'],'#b40f1f'))
      fill('#e72417','M0 143Q164 305 400 145V304Q172 397 0 307Z')
      line('#ffae17',9,'M-8 131Q211 328 401 131')
      for(let i=0;i<5;i++){
        const arc='M-8 '+(240+i*28)+'C64 '+(570+i*7)+' 277 '+(427+i*31)+' 405 '+(156+14*i)
        line(i===1?'#ffee68':'#ea8421',i===1?12:3,arc)
        beads(arc,5.35,1.7,'#fff1a1')
      }
      scatter(15,167,360,238,1450,1.4,'#ffb459')
      scatter(43,298,320,207,454,1.61,'#ffd59c')
      if(!back)flag(172,135,56,'CHN')
      break
    case 'birmingham-2011':{
      fill(fade('#8d0c1c',[.28,'#d41524'],[.43,'#fe4820'],[.64,'#de1925'],'#c11321'))
      scatter(14,0,387,198,1100,1.6,'#fe6241')
      const blaze='M-4 208Q212 100 405 200V281Q204 202 0 306Z'
      fill(fade('#ffdd38',[.23,'#ffce18'],[.37,'#f48912'],'#fb6317'),blaze)
      line('#fee796',3,'M0 275Q211 159 400 231')
      // The flare turns back in three sharp, irregular tongues.
      const borders=[
        'M0 334Q133 204 297 299Q363 324 361 181Q422 341 251 366Q205 379 226 391Q263 417 390 387',
        'M17 300Q112 247 164 303Q206 355 284 322Q206 396 162 352Q140 342 132 367Q172 414 306 424',
        'M82 320Q81 459 348 463Q126 457 168 410Q75 381 82 320Z'
      ]
      for(const path of borders){
        line('#fbbc19',8.4,path)
        line('#ffeaaf',3.8,path)
      }
      if(!back)flag(172,150,56,'CHN')
      break
    }
    case 'sofia-2013':
      fill(fade('#90172a','#d01223','#ac0c1f'))
      fill('#4b4753','M0 0H401V177Q134 162 0 13Z')
      line(white,11,'M0 13Q134 162 401 177')
      if(!back){
        line('#eedede',17,'M39 366L89 308L46 265L110 273L107 171L165 217L191 148L215 265L269 223L260 302L358 286L252 357Q282 440 361 477Q241 447 211 357L106 403L125 350Z')
        scatter(237,477,61,33,97)
      }
      break
    default:europe(t,id,back)
  }
}

function europe(t,id,back){
  const {c,fill,line,fade,clip,pair,beads,scatter,flag}=t
  switch(id){
    case 'portimao-2026':{
      fill(fade('#4b192e','#5c1934','#45152e'))
      pair(()=>{
        fill('#351425','M45 222L200 395L200 443L12 304Z')
        for(let j=0;j<5;j++)beads('M'+(45+11*j)+' 55L200 '+(257+16*j)+'L200 '+(390+11*j)+'L21 '+(229+17*j),5,1.53,j%2?'#e0cad3':'#9c798e')
      })
      if(back){
        fill('#b48b87','M84 0H316L255 251L200 311L145 251Z')
        line('#3f132c',10,'M60 0L257 238L200 309L132 18M340 0L143 238L200 309L268 18')
      }else{
        fill('#f5eee4','M170 151a30 30 0 1 0 60 0a30 30 0 1 0 -60 0')
        c.fillStyle='#292529';c.font='bold 19px sans-serif';c.textAlign='center';c.fillText('AIN',200,158)
      }
      break
    }
    case 'rimini-2022':
      // Only the individual final establishes the blocking. The dark
      // torso and red lower half differ from Britain's synchro uniform.
      fill(fade('#e9e3e8',[.24,'#e1c9d4'],[.36,'#21294e'],[.60,'#122145'],
        [.76,'#a21745'],[.86,'#cd1845'],'#c71838'))
      scatter(43,52,314,390,810)
      break
    case 'sochi-2021':
      fill(fade('#141523',[.26,'#252435'],[.42,'#131629'],'#0c0c19'))
      if(!back){
        fill('#40313d','M0 0H400V161Q256 135 200 268Q145 137 0 161Z')
        for(let i=0;i<32;i++){
          const x=24+11*i
          line('#17152685',2,'M'+x+' 8L'+(120+x*.4)+' 240')
        }
        scatter(51,132,298,156,1160,1.64)
        scatter(48,281,304,120,178,1.37)
        flag(76,482,49,'RUS')
      }
      break
    case 'baku-2018':
      fill(fade('#ecebed',[.15,'#e9eaf0'],[.44,'#6695c6'],[.68,'#305786'],'#172f59'))
      for(let j=0;j<30;j++){
        const x=15+j*12.8
        beads('M'+x+' 27Q'+x+' 185 '+(x+6)+' '+(250+88*Math.sin(j*.25)),6,1.6)
      }
      scatter(20,46,367,180,520)
      break
    case 'valladolid-2016':{
      // Silver-white yoke, a scalloped cobalt panel coming up the
      // gymnast’s right shoulder and a red scroll on the opposite side.
      fill('#f6f5fa')
      const blue=fade('#19368a',[.29,'#102675'],[.54,'#102c86'],[.67,'#2252ae'],'#182d78')
      const curve='M-4 -5H88Q92 56 68 105C101 70 111 109 96 148'+
        'C84 203 100 219 141 213C115 199 137 175 169 185'+
        'C194 191 184 230 190 249Q202 193 262 203'+
        'C307 211 338 314 269 366C310 371 334 398 305 432'+
        'Q365 436 407 363V730H-4Z'
      if(back){
        // Match both side seams without copying the front decoration.
        fill(blue,'M-8 354Q69 429 157 356C294 240 248 121 331 110L348 -6H409V730H-8Z')
        scatter(195,217,171,129,43,1.9)
      }else{
        fill(blue,curve)
        const scroll='#c3243c'
        fill(scroll,'M285 49C355 77 347 127 315 139Q332 141 352 166'+
          'C317 144 287 161 290 198Q264 191 284 146C248 143 256 109 275 111'+
          'C242 142 334 145 319 94Q315 74 282 56Z')
        fill(scroll,'M188 255C203 171 312 221 305 185C312 163 346 168 342 222'+
          'C334 302 239 244 224 292C214 327 298 307 252 277'+
          'C308 288 267 365 219 319C168 269 262 252 298 241'+
          'C356 228 315 149 311 198C317 230 216 191 194 258Z')
        fill(scroll,'M292 313Q338 310 304 271Q352 301 313 346Q289 372 243 370Q310 348 292 313Z')
        clip(curve,()=>{
          scatter(63,158,223,199,51,2.13,'#edf1fa')
          scatter(161,235,83,98,24,1.88,'#dce0f3')
        })
      }
      break
    }
    case 'guimaraes-2014':
      fill(fade('#0c173e','#142a54','#101733'))
      fill(fade('#daeaf3','#76a4c8','#265680'),'M108 2H400V229Q304 250 209 396Q314 218 138 203L260 190L123 132L271 131Z')
      fill('#f0f4ff','M11 61L290 166L115 141L315 192Q232 171 142 359Q151 251 255 205L10 177L200 187Z')
      for(let j=0;j<9;j++){
        const arc='M76 '+(110+j*11)+'Q367 140 '+(93+j*12)+' '+(320+j*24)
        beads(arc,5.5,1.87)
      }
      scatter(68,80,273,321,550)
      break
    case 'st-petersburg-2012':
      fill('#101722')
      fill('#6d978e','M0 0H401V219L291 150L250 248L177 188L93 259L61 172L0 235Z')
      fill(white,'M0 0H401V195L292 141L253 212L168 177L91 235L58 151L0 196Z')
      break
    default:throw Error('Missing women’s event '+id)
  }
}

function sleeve(t,id,right){
  const {fill,line,fade,beads,scatter,flag}=t
  switch(id){
    case 'birmingham-2023':
    case 'guimaraes-2024':{
      const hue=id==='guimaraes-2024'?'#d01249':'#b41230'
      fill(fade('#f6f4f7','#ecebf3','#f6f5fa'))
      scatter(0,0,200,525,228,1.56,'#afb8cc')
      const center=right?87:113
      const cuff='M-4 542L'+center+' 509L204 542'
      t.clip(cuff+'V310H-4Z',()=>{
        const rays='M-3 384L'+center+' 459L204 384M-3 537L'+center+' 459L204 537'
        const cross='M-5 459H205M'+center+' 392V527'
        line(hue+'85',14,rays)
        for(let j=-1;j<=1;j++){
          t.c.save();t.c.translate(0,j*4.4)
          beads(rays,4.4,1.89,hue)
          t.c.restore()
        }
        line(white,65,cross)
        line(hue+'89',53,cross)
        line(white,33,cross)
        line('#a4adc6',23,cross)
        for(let i=-6;i<=6;i++){
          const a=center+i*4.2,b=459+i*4.2,outer=Math.abs(i)>3
          const tone=outer?hue:'#9fb2cf'
          beads('M'+a+' 414V530',4.2,1.85,tone)
          beads('M0 '+b+'H'+(center-28)+'M'+(center+28)+' '+b+'H201',4.2,1.85,tone)
        }
        scatter(0,445,200,28,31,1.73)
      })
      fill('#152145',cuff+'V644H-4Z')
      beads(cuff,4,1.8,hue)
      break
    }
    case 'baku-2021':
      fill(fade('#f0e8e4',[.21,'#ebe5e7'],[.42,'#37445e'],[.58,'#1c2642'],[.82,'#b41637'],'#a4132c'))
      for(let j=0;j<4;j++)beads('M0 '+(130+j*12)+'Q120 '+(145+j*13)+' 210 '+(345+j*11),5.6)
      scatter(0,38,200,524,805)
      break
    case 'tokyo-2019':
      fill(fade('#c73541','#9e333e','#601a30'))
      scatter(0,30,200,600,680)
      flag(69,190,53,'JPN')
      break
    case 'portimao-2026':
      fill(fade('#531b34','#6c2a43','#451629'))
      scatter(0,28,200,529,257,1.55,'#ceb6c3')
      break
    case 'rimini-2022':
      fill(fade('#e9e2e7',[.24,'#efdee8'],[.53,'#292747'],[.82,'#af1f45'],'#ca2546'))
      scatter(0,205,200,407,420)
      break
    case 'baku-2018':
      fill(fade('#e6ecf6','#89b6dd','#2f5d90'))
      for(let i=0;i<14;i++)beads('M'+(i*14)+' 0V247')
      break
    case 'valladolid-2016':{
      fill('#f3f2f7')
      if(!right)fill('#18357d','M-3 0H24Q31 95 -3 181ZM203 0H178Q176 91 203 181Z')
      const scarlet='#c51f3a'
      fill(scarlet,'M-3 413C51 316 164 268 201 395V414C169 345 123 304 67 381'+
        'Q109 363 128 385C96 383 83 393 85 417C71 395 49 382 34 391Q17 394 -3 433Z')
      t.c.save()
      t.c.translate(-33,19)
      fill(scarlet,'M22 401C85 364 117 424 98 457C133 438 126 466 159 462'+
        'C143 476 127 469 122 467C148 516 99 539 95 488'+
        'C142 524 94 445 74 493Q73 464 42 476Q53 456 82 460'+
        'C117 437 69 372 22 413Z')
      t.c.restore()
      break
    }
    case 'guimaraes-2014':
      fill(right?fade('#a0c6e2','#92bfd9','#386496'):'#102146')
      scatter(0,76,200,470,426)
      break
    case 'st-petersburg-2012':
      fill(fade(white,[.32,white],[.39,'#416d72'],[.44,navy],navy))
      break
    case 'gym':
      fill(fade('#39577d','#2d4b6f','#142848'))
      scatter(0,193,200,371,519)
      for(let i=0;i<3;i++)beads('M0 '+(442+i*28)+'Q110 411 210 '+(315+i*23),7,1.9)
      break
    default:throw Error('Missing sleeve '+id)
  }
}

// The texture is reused when changing kits. Clip each piece before
// painting so that an adjacent design cannot contaminate its mip chain.
export function competitionPrint(canvas,entry){
  const c=canvas.getContext('2d')
  const {id}=entry
  const tools=paint(c,false)
  function piece(u,width,height,draw){
    c.save()
    const w=canvas.width/1200
    c.translate(w*u,0)
    c.scale(w,canvas.height/height)
    c.beginPath();c.rect(0,0,width,height);c.clip()
    draw()
    c.restore()
  }
  c.clearRect(0,0,canvas.width,canvas.height)
  piece(0,400,720,()=>panel(tools,id,false))
  piece(400,400,720,()=>panel(tools,id,true))
  if(women[id].sleeve){
    piece(800,200,640,()=>sleeve(tools,id,false))
    piece(1000,200,640,()=>sleeve(tools,id,true))
  }
}

// Training/study meshes use only the front. Championship swatches include
// the actual sleeve length, binding colour and both independently dyed arms.
export function womensArt(c,{id},swatch){
  const p=women[id],tools=paint(c,true)
  if(!swatch){
    c.save();c.scale(.5,250/720);panel(tools,id,false);c.restore()
    return
  }
  const {line}=tools
  const drop=p.stand?11:p.front*.33,side=p.width*.323
  const collar='M'+(100-side)+' 5Q'+(100-side*.78)+' '+drop+' 100 '+(drop+1)+
    'Q'+(100+side*.78)+' '+drop+' '+(100+side)+' 5'
  const straps=p.sleeve?'L152 15L157 68':'L148 14Q139 55 153 78'
  const returnSide=p.sleeve?'L43 68L48 15Z':'L47 78Q61 55 52 14Z'
  const outline=new Path2D(collar+straps+
    'Q139 134 155 193C125 206 119 234 108 244H92C81 234 75 206 45 193Q61 134 43 78'+returnSide)
  if(p.sleeve)for(const right of [false,true]){
    c.save()
    if(right){c.translate(200,0);c.scale(-1,1)}
    const y=17+p.sleeve*.334,x=44-.168*(y-17)
    const arm=new Path2D('M68 39L48 15Q34 17 29 59L'+(x-10)+' '+y+'L'+(x+12)+' '+(y+4)+'L45 88L56 63Z')
    c.save();c.clip(arm)
    c.transform(.245,.045,-.061,.336,28,-2)
    sleeve(tools,id,right)
    c.restore()
    line('#0207235e',1,arm)
    c.restore()
  }
  c.save();c.clip(outline)
  c.save();c.translate(30,0);c.scale(.35,.346)
  panel(tools,id,false)
  c.restore()
  const shade=c.createLinearGradient(42,0,158,0)
  for(const [offset,colour] of [[0,'#01051e80'],[.21,'#ffffff22'],[.5,'#ffffff00'],[.71,'#f8faff12'],[1,'#070d256b']])
    shade.addColorStop(offset,colour)
  tools.fill(shade)
  line('#1013265c',2.9,outline)
  line(edge(p),4.6,collar)
  c.restore()
}
