import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// World origin is the unloaded bed. All room dimensions are in metres.
const ground=-1.15, back=-5.4, roomWidth=24, length=18, height=12
const firstWindow=3.08, windowWidth=2.72, sill=2.04, windowHeight=5.08
const windowCentres=[firstWindow+windowWidth/2,8.42]
const {smoothstep}=T.MathUtils
const bell=x=>Math.exp(-x*x)

// These finishes are generated once. Baking daylight, contact shadows and
// soft window reflections keeps the room down to four opaque draw calls.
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
  const map=new T.DataTexture(new Uint8Array(bytes.buffer),w,h)
  map.colorSpace=T.SRGBColorSpace
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.anisotropy=4
  map.needsUpdate=true
  return new T.MeshBasicMaterial({map})
}

function maple(lane){
  const n=2048
  const across=Array.from({length:n},(_,i)=>{
    const x=(i/n-.5)*roomWidth,a=Math.abs(x)
    return {
      x,a,foot:bell((a-2.14)/.106),footSoft:bell((a-2.14)/.27),
      shade:bell(Math.max(0,Math.abs(x-.084)-1.54)/.94),
      window:(bell((a-3.98)/1.04)+bell((a-7.8)/1.28))*(1+.14*Math.sin(11*a)),
      mats:bell(Math.max(0,Math.abs(x-2.43)-.77)/.11),
      stands:bell(Math.max(0,Math.abs(x+5.45)-2.4)/.24)
    }
  })
  let boards=[]
  return finish(n,1536,(j,w,h,pixel,random)=>{
    const d=(1-j/h)*length,z=back+d,b=Math.abs(z)
    const foot=bell((b-1.315)/.106),footSoft=bell((b-1.315)/.28)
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
      const occlusion=edge*(lane?1:1-.23*sw*shade-.59*fx*foot-.17*sx*footSoft-.16*fx*(b<1.32))
                        *(1-.61*mats*mx-.36*stands*bx)
      grain=grain*.92+(random()-.5)*3
      const t=strip+grain+tone+(i===start?-17:0)+(random()-.5)*6
      let r=220+t,g=167+t,k=107+t
      if(d>1.62&&(Math.abs(a-2.97)<.026||Math.abs(z+3.75)<.026&&a<2.97)){
        r=243+t*.6;g=224+t*.6;k=200+t*.6
      }else if(d>1.62&&Math.abs(a-2.61)<.022){
        r=174+t*.65;g=100+t*.65;k=76+t*.65
      }
      const gloss=window*(.76+random()*.36)
      const blue=reflection+mx*mats,wood=bx*standReflection
      pixel((r+20*gloss-41*blue-14*wood)*occlusion,
        (g+42*gloss-18*blue-23*wood)*occlusion,(k+66*gloss+16*blue-22*wood)*occlusion)
    }
  })
}

function masonry(){
  const reveal=Array.from({length:1536},(_,i)=>{
    const a=Math.abs((i/1536-.5)*roomWidth)
    const edge=Math.min(...windowCentres.map(x=>Math.abs(x-a)))-windowWidth/2
    return {
      trim:bell(Math.max(0,edge-.123)/.062),
      glow:bell((a-4.35)/2.7)+.85*bell((a-8.42)/1.6),
      door:bell(Math.max(0,Math.abs((i/1536-.5)*roomWidth-4.23)-.89)/.067)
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
    const daylight=13*bell((y-3.9)/3.2),lintel=19*(1-smoothstep(y,1.04,1.16))
    let block=0
    for(let i=0;i<w;i++){
      const joint=(i+offset)%58===0
      if(joint)block=(random()-.5)*4
      const {trim,glow,door}=reveal[i]
      const t=block+row+(random()-.5)*6-(joint?5:0)+daylight*glow-ledge*trim-lintel*door
      pixel(222+t,205+t,187+t)
    }
  })
}

// A diffused view through rippled glass, with the trees out of focus.
function glass(){
  return finish(384,640,(j,w,h,pixel,random)=>{
    for(let i=0;i<w;i++){
      const u=i/w,t=j/h,x=u+(random()-.5)*.035,v=t+(random()-.5)*.023
      const haze=Math.sin(x*15+3*v)+Math.sin(21*v+7*x)+.4*Math.sin(x*37-v*52)
      const trees=smoothstep(.34-v+.048*haze,-.12,.10)
      const bloom=bell((x-.23+.04*haze)/.18)*bell((v-.488)/.11)
      const trunk=bell((x-.23+.022*Math.sin(v*13))/.048)*bell(v/.39)
        +.41*bell((x-.23-.83*(v-.18))/.039)*bell((v-.31)/.163)
      const frame=bell((u*4-Math.round(u*4))/.075)+bell((t*8-Math.round(t*8))/.083)
      const edge=bell(u/.08)+bell((1-u)/.08)+bell(t/.05)
      const grain=(random()-.5)*12+haze*3-22*trunk-19*frame-11*edge
      pixel(236+grain-23*trees-29*bloom,246+grain-22*trees-21*bloom,
        253+grain-53*trees-11*trunk-29*bloom)
    }
  })
}

export function createGym({lane=false}={}){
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
  mesh('Maple court',court,maple(lane))
  mesh('Wall',new T.PlaneGeometry(roomWidth,height)
    .translate(0,ground+height/2,back),masonry())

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
  mesh('Clerestory glazing',mergeGeometries(windows),glass())
  const door=4.23
  box(0,ground+.092,.047,roomWidth,.184,.094,0x726457)
  box(0,ground+.64,.062,roomWidth,1.084,.124,0x42556b)
  for(let i=lane?-16:-15;i<(lane?16:15);i++){
    const x=lane?.75*(i+.5):.76*(i+.5)+.29
    if(x<3.36||x>5.1)box(x,ground+.65,.091,.758,1.127,.172,0x607da0,.02)
  }
  if(lane)box(3.166,ground+.65,.091,.324,1.127,.172,0x607da0,.018)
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
    const x=2.43+(i%2)*.018
    box(x,ground+i*.206+.098,.691,1.56,.199,1.009,0x304f92,.036)
    box(x,ground+i*.206+.077,1.196,1.492,.013,.008,0x263e77)
    box(x,ground+i*.206+.164,1.189,1.471,.006,.016,0x5274af)
  }
  for(let i=0;i<5;i++){
    const y=ground+i*.277,d=1.69-i*.33
    box(-5.45,y+.225,d,4.8,.061,.299,0xe1a158,.008)
    box(-5.45,y+.113,d+.116,4.78,.166,.046,0xbb7e40,.007)
    box(-5.45,y+.148,d+.141,4.75,.008,.003,0xb77b3d)
    box(-5.45,y+.181,d+.14,4.75,.021,.003,0x865832)
    box(-5.45,y+.012,d-.135,4.72,.097,.034,0x4d4e51)
    for(let j=0;j<=6;j++){
      const x=-7.71+.755*j
      box(x,ground+(y-ground+.193)/2,d,.047,y-ground+.193,.068,0x686361)
      box(x,y+.109,d+.142,.015,.162,.009,0x93603a)
    }
  }
  // Tall rafters leave the training volume free to eight metres.
  for(let z=0;z<length;z+=3.5){
    box(0,8.88,z,roomWidth,.37,.142,0xb2a593)
    box(0,8.67,z,roomWidth,.064,.379,0xe3d1be)
  }
  box(0,10,9,roomWidth,.2,length,0xe3d5c3)
  if(!lane)for(const s of [-1,1])box(s*12,4.47,9,.17,11.27,length,0xdfcdb7)
  mesh('Seats, mats, doors and joinery',mergeGeometries(parts),new T.MeshBasicMaterial({vertexColors:true}))
  return gym
}
