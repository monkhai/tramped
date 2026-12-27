import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {paint} from '../dmt/materials.js'
import {skirt} from './upholstery.js'
import {backdrop,ribbon} from './art.js'
import {runway} from '../dmt/course.js'

// Boundaries in the original 1536 × 1024 sheet. The packed image is half
// size. Compose whole rows once, including the shadows on empty seats.
const clips=[
  [53,230,258,404,438,594,618,762,789,961,980,1113,1144,1293,1320,1472],
  [44,230,253,401,418,588,608,755,778,938,960,1111,1139,1311,1334,1478],
  [55,212,244,397,425,569,602,764,792,933,957,1116,1139,1288,1317,1504]
]
export function spectators(image,entry,rows,seats){
  return paint(seats*64,rows*144,(c,w,h,random)=>{
    const pick=a=>a[Math.floor(random()*a.length)]
    const shade=c.createLinearGradient(0,0,0,144)
    shade.addColorStop(.15,'#19254100')
    shade.addColorStop(.54,'#0711281f')
    shade.addColorStop(.75,'#070d2080')
    shade.addColorStop(1,'#030819e8')
    function seat(x,y,w,h,r,color){
      c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill()
    }
    for(let row=0;row<rows;row++){
      let occupied=false,last=-1
      for(let i=0;i<seats;i++){
        c.save()
        c.translate(i*64,row*144)
        c.beginPath();c.rect(0,0,64,144);c.clip()
        const color=pick(entry.seats)
        seat(24,107,16,37,2,'#070c16')
        seat(2,43,60,83,9,'#0a101e')
        seat(4,43,56,70,8,color)
        seat(7,43,50,2,1,'#ffffff24')
        seat(9,50,46,57,8,'#070f244d')
        seat(4,99,56,18,4,color)
        seat(5,99,54,3,1,'#ffffff23')
        seat(26,48,12,5,1,'#eeeeee38')
        if(i===0||random()<.6)occupied=random()<(entry.art==='peaks'?.22:.72)
        if(occupied){
          let k=Math.floor(random()*24)
          if(k===last)k=(k+7)%24
          last=k
          const r=Math.floor(k/8),j=(k%8)*2
          const x=clips[r][j],y=[0,351,707][r]
          const width=clips[r][j+1]-x,height=[346,348,317][r]
          const size=122+random()*20
          c.save()
          c.translate(32+random()*5-2.5,144)
          if(random()<.5)c.scale(-1,1)
          c.drawImage(image,x/2,y/2,width/2,height/2,-31,-size,62,size)
          c.restore()
        }
        c.globalCompositeOperation='source-atop'
        c.fillStyle=shade;c.fillRect(0,0,64,144)
        c.fillStyle='rgba(6,11,23,'+(.016+random()*.21)+')';c.fillRect(0,0,64,144)
        c.restore()
      }
    }
  })
}

// The approach starts beside a low team enclosure and a chalk stand.
// Keep everything behind the runway, with the approach clear in side view.
function enclosure({root,box,plane},entry,shadow){
  const x=-runway
  const board=paint(1024,128,(c,w,h)=>ribbon(c,w,h,entry))
  box(x-1.1,1.51,-.31,.17,3.02,5.41,entry.colors[0])
  // Printed vinyl on the return wall of the athletes' entrance.
  const returnWall=paint(1024,576,(c,w,h)=>{
    c.fillStyle=entry.colors[0]
    c.fillRect(0,0,w,h)
    c.save();c.translate(0,38);backdrop(c,w,320,entry);c.restore()
    const g=c.createLinearGradient(0,0,0,h)
    g.addColorStop(0,'#cedcff16');g.addColorStop(.58,'#09102424');g.addColorStop(1,'#040b21b8')
    c.fillStyle=g;c.fillRect(0,0,w,h)
    for(let i=0;i<4;i++){
      const u=i*w/4
      c.fillStyle='#00062233';c.fillRect(u,0,3,h)
      c.fillStyle='#e0f2ff20';c.fillRect(u+3,0,2,h)
    }
  })
  plane(returnWall,x-1.01,1.52,-.31,5.39,2.97,Math.PI/2,.66)
  for(const y of [.032,3])box(x-1.095,y,-.31,.21,.061,5.43,'#161f32')
  for(const z of [-2.81,-.31,2.19])box(x-1.054,.019,z,.84,.037,.15,'#171d28')
  plane(shadow,x-1.04,.003,-.31,1.79,8.2,0,1,-Math.PI/2)
  for(let i=0;i<2;i++){
    const u=x+1.52+5.21*i
    box(u,.41,-4.75,5.19,.82,.072,'#152134')
    plane(board,u,.42,-4.70,5.14,.69,0,.78)
    for(const dx of [-2.43,2.43])box(u+dx,.024,-4.75,.18,.046,.53,'#191e24')
    plane(shadow,u,.003,-4.69,7.7,1.16,0,.84,-Math.PI/2)
  }
  const profile=[[.001,.01],[.245,.01],[.246,.031],[.17,.041],[.091,.06],
    [.053,.096],[.037,.2],[.036,.67],[.062,.73],[.19,.75],[.24,.78],
    [.29,.865],[.286,.946],[.262,.972],[.22,.964],[.20,.938],[.001,.903]]
  const basin=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y*.95/.972)),32)
  const rgb=[]
  for(let i=0;i<basin.attributes.position.count;i++){
    const y=basin.attributes.position.getY(i)
    if(y<.71)rgb.push(.14,.17,.22)
    else rgb.push(.84,.87,.91)
  }
  basin.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  const chalk=new T.Mesh(basin,new T.MeshStandardMaterial({vertexColors:true,roughness:.48}))
  chalk.position.set(x+1.87,0,-1.75)
  root.add(chalk)
  plane(shadow,chalk.position.x,.005,chalk.position.z,1.45,1.03,0,1,-Math.PI/2)
  plane(shadow,chalk.position.x,.004,chalk.position.z,.82,.82,0,1,-Math.PI/2)
}

// Both sheets have the same width in the packed texture. Keep landmarks
// in the source pixels so a change of packing resolution needs no refit.
function crop(left,top,right,bottom,shoes=[],wide=false){
  const scale=wide?1774:1254
  return {
    u:left/scale,v:(wide?1:0)+bottom/scale,
    width:(right-left)/scale,height:(bottom-top)/scale,
    feet:shoes.map(x=>(x-(left+right)/2)/(bottom-top))
  }
}
const track=[
  crop(9,24,234,698,[59,178]),crop(243,24,422,698,[260,376]),
  crop(431,24,643,698,[473,604]),crop(652,24,830,698,[702,794]),
  crop(839,24,1035,698,[900,994])
]
const edge=[1,232,425,632,837,1052,1253]
const judges=[3,1,0,5,2,4,1,3,0].map(i=>crop(edge[i]+4,705,edge[i+1]-5,1247))
const coach=crop(3,15,679,878,[211,450],true)
const camera=crop(687,2,1288,881,[712,1110,1226],true)
const marshal=crop(1386,14,1694,879,[1462,1613],true)

// Courtside monitors travel on wheeled cases. All four castors and the
// corner protectors go in the same hardware batch as the judging desk.
function monitors({box,plane},entry,sport,shadow){
  const dmt=sport==='dmt'
  const screen=paint(512,288,(c,w,h)=>{
    const wash=c.createLinearGradient(0,0,w,h)
    wash.addColorStop(0,entry.colors[0])
    wash.addColorStop(1,entry.colors[1])
    c.fillStyle=wash;c.fillRect(0,0,w,h)
    c.fillStyle='#04091682';c.fillRect(0,0,w,h)
    c.fillStyle=entry.colors[2];c.fillRect(30,63,452,7)
    c.fillStyle='#f5f9ff'
    c.font='bold 34px Arial'
    c.fillText(entry.city.toUpperCase()+' '+entry.year,30,47,450)
    c.font='italic 900 136px Arial'
    c.fillText(dmt?'DMT':'TRA',24,199)
    c.font='bold 28px Arial'
    c.fillText(entry.series.toUpperCase(),30,257,449)
    for(let y=0;y<h;y+=4){c.fillStyle='#13254033';c.fillRect(0,y,w,1)}
  })
  for(const [x,z] of dmt?[[5.43,-4.97],[-7.61,-3.48]]:[[-8.82,-8.55],[9.67,-8.55]]){
    box(x,.238,z,1.132,.294,.533,'#191e2a')
    box(x,.696,z,1.212,.694,.105,'#0b111f')
    plane(screen,x,.696,z+.054,1.156,.644,0,.71)
    for(const a of [-1,1]){
      box(x,.235+.122*a,z,1.138,.017,.544,'#7e8696')
      box(x+a*.45,.235,z+.275,.13,.079,.021,'#3e4654')
      box(x+a*.45,.235,z+.289,.1,.055,.009,'#0f141e')
      for(const b of [-1,1]){
        box(x+a*.49,.052,z+b*.177,.064,.093,.067,'#101725')
        box(x+a*.552,.22,z+b*.253,.039,.253,.041,'#697285')
      }
    }
    plane(shadow,x,.003,z,2.25,1.01,0,.94,-Math.PI/2)
  }
}

// The floor crew stand on the far side, so even a low camera has a clear
// sightline to the real webbing and landing zones. Depth-test each cutout
// against the 3D equipment and desk in the corresponding focal layer.
export function officials({root,box,plane},near,entry,sport,centre,image){
  const people=[],spotters=[]
  function person(x,y,z,tile,height,flip){
    const width=height*tile.width/tile.height
    const g=new T.PlaneGeometry(width,height)
    const {uv}=g.attributes
    const tint=[]
    for(let k=0;k<4;k++){
      const u=flip?1-uv.getX(k):uv.getX(k),v=uv.getY(k)
      uv.setXY(k,tile.u+u*tile.width,1-(tile.v-tile.height*v)/1.5)
      const light=tile.feet.length?.53+v*.43:.44+v*.32
      tint.push(.97*light,light,1.06*light)
    }
    g.setAttribute('color',new T.Float32BufferAttribute(tint,3))
    const close=z>-3
    const layer=close?spotters:people
    const yaw=-.027*x
    layer.push(g.rotateY(yaw).translate(x,y+height/2,z))
    if(!tile.feet.length)return
    const decal=close?near.plane:plane
    decal(feet,x,y+.003,z,Math.max(1.18,width*1.2),.61,0,.58,-Math.PI/2)
    for(const shoe of tile.feet){
      const dx=shoe*height*(flip?-1:1)
      decal(feet,x+dx*Math.cos(yaw),y+.004,z+.018-dx*Math.sin(yaw),.36,.29,yaw,.58,-Math.PI/2)
    }
  }
  const feet=paint(128,64,(c,w,h)=>{
    c.translate(w/2,h/2);c.scale(2,1)
    const grad=c.createRadialGradient(0,0,0,0,0,h/2)
    grad.addColorStop(0,'#14182bb0');grad.addColorStop(.4,'#11244963');grad.addColorStop(1,'#10275b00')
    c.fillStyle=grad;c.fillRect(-w/2,-h/2,w,h)
  })
  feet.userData.blend=T.NormalBlending
  monitors({box,plane},entry,sport,feet)
  if(sport==='trampoline'){
    person(-2.41,.206,-1.91,track[0],1.84)
    person(2.44,.206,-1.86,track[4],1.77,true)
    person(-5.02,.206,-5.48,track[3],1.73)
    person(5.02,.206,-4.77,track[2],1.86,true)
    person(6.87,0,-5.63,camera,1.76)
    person(-7.47,0,-8.41,marshal,1.73)
  }else{
    enclosure({root,box,plane},entry,feet)
    person(-runway+.07,0,-2.53,track[2],1.86)
    person(-runway+1.07,0,-2.89,marshal,1.73)
    person(1.55,.2,-1.31,coach,1.81)
    person(centre-4.92,.206,-6.64,track[0],1.84)
    person(centre+4.96,.206,-6.45,track[3],1.73,true)
    person(7.02,0,-4.32,camera,1.76)
  }
  // A nine-position judging panel on a skirted rostrum.
  const dx=centre
  skirt({plane},dx)
  box(dx,.59,-11.84,11.5,1.18,2.21,'#101728')
  box(dx,1.18,-11.84,11.6,.06,2.26,'#485165')
  box(dx,1.59,-11.48,10.6,.78,.88,new T.Color(entry.colors[0]).lerp(new T.Color('#111e38'),.52))
  box(dx,2,-11.48,10.63,.043,.95,'#353f50')
  box(dx,1.26,-11.032,10.6,.018,.018,entry.colors[1])
  for(let i=0;i<judges.length;i++){
    const x=dx+(i-4)*1.15
    person(x,1.21,-12.05,judges[i],1.34+(i%3)*.028,i>4)
    box(x,1.65,-12.23,.48,.87,.11,'#161c29')
    box(x+.18,2.037,-11.41,.27,.027,.17,'#171b27')
    box(x+.18,2.13,-11.41,.04,.19,.036,'#171b27')
    box(x+.18,2.226,-11.41,.38,.227,.038,'#262e3b')
    box(x+.18,2.22,-11.386,.062,.018,.005,'#a2adba')
    box(x-.29,2.13,-11.42,.062,.22,.06,'#88aabc')
    box(x-.29,2.25,-11.42,.039,.028,.042,'#253f72')
  }
  const map=new T.Texture(image)
  map.colorSpace=T.SRGBColorSpace
  map.needsUpdate=true
  const cutout=new T.MeshBasicMaterial({map,alphaTest:.08,transparent:true,depthWrite:false,vertexColors:true})
  for(const [parent,parts,name] of [[root,people,'Judges and rear crew'],[near.root,spotters,'Spotters']]){
    const group=new T.Mesh(mergeGeometries(parts),cutout)
    group.name=name
    // The far crew sit in front of the audience. The two near spotters
    // must be drawn before the transparent webbing covers their feet.
    group.renderOrder=parent===root?2:-1
    parent.add(group)
  }
}
