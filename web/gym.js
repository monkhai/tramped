import * as T from 'three'
// The court worker only needs this curve, without the rest of MathUtils.
import {smoothstep} from 'three/src/math/MathUtils.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {TRAMPOLINE} from '../studies/trampoline/dimensions.js'
import {varnish,joinery} from './room-light.js'

// World origin is the unloaded bed. All room dimensions are in metres.
const ground=-1.15, back=-15.8, roomWidth=30, length=28, height=12
const firstWindow=5.14, windowWidth=2.72, sill=1.64, windowHeight=5.08
const windowCentres=[firstWindow+windowWidth/2,10.48]
const door=6.51, matX=4.71, bench=-7.53
const room={ground,back,windowCentres,sill,windowHeight,door,matX,bench,roomWidth}
const bell=x=>Math.exp(-x*x)

// These finishes are generated once. Baking daylight, contact shadows and
// soft window reflections keeps the room down to five opaque draw calls.
function finish(w,h,paintRow){
  const bytes=new Uint8ClampedArray(w*h*4)
  let seed=4239
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  for(let y=0;y<h;y++){
    let i=4*y*w
    paintRow(y,w,h,(r,g,b)=>{
      bytes[i++]=r;bytes[i++]=g;bytes[i++]=b;bytes[i++]=255
    },random)
  }
  return {data:new Uint8Array(bytes.buffer),w,h}
}

function material({data,w,h}){
  const map=new T.DataTexture(data,w,h)
  map.colorSpace=T.SRGBColorSpace
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.anisotropy=4
  map.needsUpdate=true
  return new T.MeshBasicMaterial({map})
}

function maple(lane){
  const {footX,footZ}=TRAMPOLINE
  const n=2048
  const across=Array.from({length:n},(_,i)=>{
    const x=(i/n-.5)*roomWidth,a=Math.abs(x)
    return {
      x,a,foot:bell((a-footX)/.106),footSoft:bell((a-footX)/.27),
      shade:bell(Math.max(0,Math.abs(x-.084)-1.54)/.94),
      window:(bell((a-4.76)/1.04)+bell((a-8.2)/1.28))*(1+.14*Math.sin(11*a)),
      mats:bell(Math.max(0,Math.abs(x-matX)-.77)/.11),
      stands:bell(Math.max(0,Math.abs(x-bench)-2.4)/.24)
    }
  })
  let boards=[]
  return finish(n,1536,(j,w,h,pixel,random)=>{
    const d=(1-j/h)*length,z=back+d,b=Math.abs(z)
    const foot=bell((b-footZ)/.106),footSoft=bell((b-footZ)/.28)
    const shade=bell(Math.max(0,Math.abs(z-.04)-.72)/.89)
    const mats=bell(Math.max(0,d-1.19)/.117),stands=bell(Math.max(0,d-1.84)/.32)
    const edge=1-.21*bell((d-.173)/.42)-.23*bell((d-.173)/.064)
    const reflection=bell((d-.4)/.68),standReflection=bell((d-1.89)/.77)
    const row=j%9
    if(!row){
      boards=[]
      for(let x=-random()*144;x<w;x+=97+Math.floor(random()*114)){
        boards.push({start:Math.floor(x),tone:(random()-.5)*26})
      }
    }
    let index=0,grain=0
    const strip=(random()-.5)*6+(row===0?-14:row===1?4:0)
    for(let i=0;i<w;i++){
      if(i>=boards[index+1]?.start)index++
      const {start,tone}=boards[index]
      const {a,foot:fx,footSoft:sx,window,shade:sw,mats:mx,stands:bx}=across[i]
      const occlusion=edge*(lane?1:1-.23*sw*shade-.59*fx*foot-.17*sx*footSoft-.16*fx*(b<footZ))
                        *(1-.61*mats*mx-.36*stands*bx)
      grain=grain*.92+(random()-.5)*3
      const t=strip+grain+tone+(i===start?-17:0)+(random()-.5)*6
      let r=224+t,g=166+t,k=99+t
      if(d>1.62&&(Math.abs(a-3.37)<.026||Math.abs(z+3.75)<.026&&a<3.37)){
        r=243+t*.6;g=224+t*.6;k=200+t*.6
      }else if(d>1.62&&Math.abs(a-2.94)<.022){
        r=174+t*.65;g=100+t*.65;k=76+t*.65
      }
      const gloss=window*(.34+random()*.31)
      const blue=reflection+mx*mats,wood=bx*standReflection
      pixel((r+20*gloss-41*blue-14*wood)*occlusion,
        (g+42*gloss-18*blue-23*wood)*occlusion,(k+66*gloss+16*blue-22*wood)*occlusion)
    }
  })
}

function masonry(openings=true){
  const reveal=Array.from({length:1536},(_,i)=>{
    const a=Math.abs((i/1536-.5)*roomWidth)
    const edge=Math.min(...windowCentres.map(x=>Math.abs(x-a)))-windowWidth/2
    return {
      trim:bell(Math.max(0,edge-.123)/.062),
      glow:bell((a-windowCentres[0])/2.7)+.85*bell((a-windowCentres[1])/1.6),
      door:bell(Math.max(0,Math.abs((i/1536-.5)*roomWidth-door)-.89)/.067),
      corner:bell((a-roomWidth/2)/1.9)+.6*bell((a-roomWidth/2)/.38)
    }
  })
  return finish(1536,768,(j,w,h,pixel,random)=>{
    const y=ground+j/h*height
    const band=j%14
    const offset=(Math.floor(j/14)%2)*29
    const row=(random()-.5)*2.5+(band===0?-9:band===1?4:0)
      -14*bell((y-.073)/.165)-17*bell((y-8)/2.2)
    const ledge=32*bell((y-sill+.12)/.079)+13*bell((y-sill+.15)/.165)
      +11*smoothstep(y,sill-.12,sill)
    const daylight=19*bell((y-2.06)/3.2),lintel=19*(1-smoothstep(y,1.04,1.16))
    let block=0
    for(let i=0;i<w;i++){
      const joint=(i+offset)%58===0
      if(joint)block=(random()-.5)*4
      const {trim,glow,door:recess,corner}=reveal[i]
      const indirect=openings?daylight*glow-ledge*trim-lintel*recess:daylight*.62-9
      const t=block+row+(random()-.5)*7-(joint?5:0)+indirect-14*corner
      const wash=1-smoothstep(y,.1,3.5)
      pixel(211+t+6*wash,193+t+10*wash,175+t+15*wash)
    }
  })
}

// A diffused view through rippled glass, with the trees out of focus.
function glass(){
  return finish(384,640,(j,w,h,pixel,random)=>{
    for(let i=0;i<w;i++){
      const u=i/w,t=j/h,x=u+(random()-.5)*.035,v=t+(random()-.5)*.023
      const haze=Math.sin(x*15+3*v)+Math.sin(21*v+7*x)+.4*Math.sin(x*37-v*52)
      const foliage=Math.sin(v*65-8*x)+Math.sin(55*x+5*Math.sin(v*29))+.6*Math.cos(86*x+145*v)
      const trees=smoothstep(.16-v+.039*haze+.013*foliage,-.079,.07)
      const bloom=bell((x-.23+.04*haze)/.18)*bell((v-.488)/.11)
      const trunk=bell((x-.23+.022*Math.sin(v*13))/.048)*bell(v/.39)
        +.41*bell((x-.23-.83*(v-.18))/.039)*bell((v-.31)/.163)
      const frame=bell((u*4-Math.round(u*4))/.075)+bell((t*8-Math.round(t*8))/.083)
      const edge=bell(u/.08)+bell((1-u)/.08)+bell(t/.05)
      const grain=(random()-.5)*21+haze*3.8-32*trunk-19*frame-11*edge+9*trees*foliage
      pixel(228+grain-33*trees-29*bloom,244+grain-30*trees-21*bloom,
        253+grain-52*trees-11*trunk-29*bloom)
    }
  })
}

export const bayWidth=roomWidth
// Both the hosted worker and the synchronous offline build use these
// seeded painters. Transfer the full RGBA buffers without re-encoding.
export function paintGym(lane=false){
  return {floor:maple(lane),wall:masonry(),sides:lane?null:masonry(false),windows:glass()}
}

export function createGym({lane=false,finishes}={}){
  const surfaces=finishes??paintGym(lane)
  const gym=new T.Group()
  gym.name='Training gym'
  const mesh=(name,geo,mat)=>{
    const m=new T.Mesh(geo,mat)
    m.name=name
    gym.add(m)
    return m
  }
  const court=new T.PlaneGeometry(roomWidth,length).rotateX(-Math.PI/2)
    .translate(0,ground,back+length/2)
  mesh('Maple court',court,varnish(material(surfaces.floor),room,lane))
  mesh('Wall',new T.PlaneGeometry(roomWidth,height)
    .translate(0,ground+height/2,back),material(surfaces.wall))
  // Keep the sides of each runway bay open. The same meshes and
  // materials repeat along the approach without a wall across the lane.
  if(!lane){
    const walls=[new T.PlaneGeometry(roomWidth,height).rotateY(Math.PI)
      .translate(0,ground+height/2,back+length)]
    for(const side of [-1,1])walls.push(new T.PlaneGeometry(length,height)
      .rotateY(-side*Math.PI/2).translate(side*roomWidth/2,ground+height/2,back+length/2))
    mesh('Return walls',mergeGeometries(walls),material(surfaces.sides))
  }

  // Bake subtle highlights into the trim, slatted seating and padded edges.
  // Separate 3D volumes retain their parallax when the camera moves.
  const parts=[],windows=[]
  function box(x,y,z,w,h,d,tint,radius=0){
    const geo=radius?new RoundedBoxGeometry(w,h,d,1,radius):new T.BoxGeometry(w,h,d).toNonIndexed()
    const {position,normal}=geo.attributes
    const color=new T.Color(tint),rgb=new Float32Array(position.count*3)
    for(let i=0;i<position.count;i++){
      const ny=normal.getY(i),nx=normal.getX(i)
      const light=1+.32*ny-.23*Math.abs(nx)+.09*nx-.11*(1-2*position.getY(i)/h)
      rgb[i*3]=color.r*light
      rgb[i*3+1]=color.g*light
      rgb[i*3+2]=color.b*light
    }
    geo.setAttribute('color',new T.BufferAttribute(rgb,3))
    parts.push(geo.translate(x,y,back+z))
  }
  for(const side of [-1,1]){
    for(const centre of windowCentres){
      const x=side*centre,y=sill+windowHeight/2
      windows.push(new T.PlaneGeometry(windowWidth,windowHeight).translate(x,y,back+.01))
      box(x,sill-.062,.135,windowWidth+.32,.124,.27,0xe9d8c4,.013)
      box(x,sill+windowHeight+.06,.05,windowWidth+.32,.12,.1,0xe3d2bd)
      for(const sign of [-1,1])box(x+sign*(windowWidth+.135)/2,y,.052,.135,windowHeight,.104,0xe7d9c7)
      for(let i=0;i<=4;i++)box(x+windowWidth*(i/4-.5),y,.047,i===2?.074:.042,windowHeight,.07,0x8c8277,.01)
      for(let i=0;i<=8;i++)box(x,sill+windowHeight*i/8,.041,windowWidth,.041,.057,0x958b7f,.01)
    }
  }
  mesh('Clerestory glazing',mergeGeometries(windows),material(surfaces.windows))
  box(0,ground+.092,.047,roomWidth,.184,.094,0x726457)
  box(0,ground+.64,.062,roomWidth,1.084,.124,0x42556b)
  for(let i=-20;i<20;i++){
    const x=lane?.75*(i+.5):.76*(i+.5)+.29
    const shade=[0x536e90,0x566f91,0x536c8e,0x546e90][i&3]
    if(Math.abs(x-door)>.88)box(x,ground+.65,.091,lane?.748:.758,1.127,.172,shade,.022)
    if(!lane)box(x,ground+.65,length-.091,.758,1.127,.172,shade,.022)
  }
  const panels=Math.round(length/.76),step=length/panels
  if(!lane)for(const side of [-1,1]){
    box(side*(roomWidth/2-.05),ground+.57,length/2,.094,1.14,length,0x394960)
    for(let i=0;i<panels;i++)
      box(side*(roomWidth/2-.091),ground+.65,step*(i+.5),.172,1.127,step-.002,0x516a86,.022)
  }
  box(door,ground+1.105,.098,1.8,2.21,.196,0x7e756c,.014)
  box(door,ground+1.06,.18,1.68,2.12,.05,0x443f37)
  box(door,ground+.012,.22,1.73,.024,.127,0xbfb098)
  for(const side of [-1,1]){
    const x=door+side*.418
    box(x,ground+1.05,.21,.82,2.10,.039,0x546c86,.006)
    box(door+side*.25,ground+1.57,.233,.228,.617,.014,0xb7afa1)
    box(door+side*.25,ground+1.57,.242,.175,.566,.007,0xcdd7d2)
    box(x,ground+.952,.238,.777,.097,.057,0x384857,.006)
    box(x,ground+.99,.264,.761,.048,.041,0xd5c9bb,.008)
    box(door+side*.092,ground+.987,.274,.053,.176,.041,0xd4c7b4,.008)
  }
  // Folded landing mats in front of the wall pads.
  for(let i=0;i<4;i++){
    const x=matX+(i%2)*.018
    box(x,ground+i*.206+.098,.691,1.56,.199,1.009,0x284587,.036)
    box(x,ground+i*.206+.077,1.196,1.492,.013,.008,0x263e77)
    box(x,ground+i*.206+.164,1.189,1.471,.006,.016,0x5274af)
  }
  for(let i=0;i<5;i++){
    const y=ground+i*.277,d=1.69-i*.33
    box(bench,y+.225,d,4.8,.061,.299,0xd9984e,.008)
    box(bench,y+.113,d+.116,4.78,.166,.046,0xbb7e40,.007)
    box(bench,y+.148,d+.141,4.75,.008,.003,0xb77b3d)
    box(bench,y+.181,d+.14,4.75,.021,.003,0x865832)
    box(bench,y+.012,d-.135,4.72,.097,.034,0x4d4e51)
    for(let j=0;j<=6;j++){
      const x=bench-2.26+.755*j
      box(x,ground+(y-ground+.193)/2,d,.047,y-ground+.193,.068,0x686361)
      box(x,y+.109,d+.142,.015,.162,.009,0x93603a)
      for(const h of [.055,.162])box(x+.021,y+h,d+.145,.014,.014,.008,0x694932)
    }
  }
  // Tall rafters leave the training volume free to eight metres.
  for(let z=0;z<length;z+=3.5){
    box(0,8.88,z,roomWidth,.37,.142,0xb2a593)
    box(0,8.67,z,roomWidth,.064,.379,0xe3d1be)
  }
  box(0,10,length/2,roomWidth,.2,length,0xe3d5c3)
  mesh('Seats, mats, doors and joinery',mergeGeometries(parts),
    joinery(new T.MeshBasicMaterial({vertexColors:true}),room,lane))
  return gym
}
