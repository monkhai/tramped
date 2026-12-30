import {BufferGeometry,Color,Float32BufferAttribute,Int8BufferAttribute,Int16BufferAttribute,MathUtils,Mesh,MeshBasicMaterial} from 'three'
import {atlasW,atlasH,chip,scenery} from './scenery.js'
import {fieldOfPlay} from './field-of-play.js'
import {layout} from './competition.js'
import {championship} from './format.js'
import {grandstand} from './grandstand.js'
import {fieldArt} from './field-art.js'
import {ticket} from '../arenas/art.js'
import {paint} from '../dmt/materials.js'

// The operator looks left of centre on the bed and towards the landing
// zone on Double Mini. Move the quieter, continuous print under that path.
// Leave 5 cm at each end for the splay of the shoe shadows inside ±28 m.
const host=0,title=1,discipline=2,left=3,right=4,venue=5
function runs(sport){
  return [
    [-27.95,-26.1,[left]],
    [-24.2,-10.7,[host,left,right,venue]],
    [-8.8,8.8,sport==='dmt'?[title,host,left,right,discipline]:[host,left,right,title,discipline]],
    [10.7,21.95,[venue,title,host]],
    [23.85,27.95,[right]]
  ]
}

// A 16 px bleed around each of six faces keeps the ink from the adjacent
// panel out of the trilinear samples. The unprinted strip supplies white
// for the aluminium and rubber, so the whole assembly uses one material.
const width=608,height=160
const origin=i=>[16+640*(i%3),16+192*Math.floor(i/3)]

function artwork(entry){
  const tile=document.createElement('canvas')
  tile.width=320
  tile.height=256
  const c=tile.getContext('2d')
  c.save()
  ticket(tile,entry)
  c.restore()
  // Feather the ticket into the print on both the perimeter and flown fabric.
  c.globalCompositeOperation='destination-in'
  for(const [w,h] of [[tile.width,0],[0,tile.height]]){
    const mask=c.createLinearGradient(0,0,w,h)
    for(const [x,a] of [[0,0],[.15,1],[.85,1],[1,0]])mask.addColorStop(x,'rgba(0,0,0,'+a+')')
    c.fillStyle=mask
    c.fillRect(0,0,tile.width,tile.height)
  }
  return tile
}

function lettering(c,i,entry,sport,art,pale){
  const city=entry.city.toUpperCase(),year=String(entry.year)
  const family=' "Helvetica Neue", Arial, sans-serif'
  const ink=pale?'#183253':'#f8fbff',accent=entry.colors[1]
  c.fillStyle=ink
  if(!pale){
    c.shadowColor=i===discipline?'#a6e1ff98':'#bbdaff50'
    c.shadowBlur=i===discipline?12:7
  }
  if(i===host){
    // Set the two weights together before fitting a long name. The year
    // keeps its full size even on the St. Petersburg and Daytona prints.
    c.font='400 39px'+family
    const digits=c.measureText(year).width
    c.font='700 41px'+family
    const span=Math.min(375-digits,c.measureText(city).width)
    const mark=entry.art==='sunrise'?102:142
    const start=(width+mark-span-digits)/2
    c.save()
    c.shadowBlur=0
    c.shadowColor='transparent'
    c.drawImage(art,start-mark-12,80-mark*.4,mark,mark*.8)
    c.fillStyle=accent
    c.fillRect(start+1,102,30,3)
    c.restore()
    c.fillText(city,start,82,span)
    c.font='400 39px'+family
    c.fillText(year,start+span+12,82)
    c.font='600 17px'+family
    c.letterSpacing='2px'
    c.globalAlpha=.86
    c.fillText(entry.country.toUpperCase(),start+43,110,274)
  }else if(i===title){
    const suffix=['TH','ST','ND','RD'][entry.edition%10]??'TH'
    c.font='500 60px'+family
    c.fillText(String(entry.edition),40,102,67)
    c.font='700 15px'+family
    c.fillText(suffix,109,70)
    c.fillStyle=accent
    c.fillRect(146,48,3,63)
    c.fillStyle=ink
    c.font='500 20px'+family
    c.letterSpacing='1px'
    c.fillText('TRAMPOLINE GYMNASTICS',172,71,398)
    c.font='700 30px'+family
    c.letterSpacing='0px'
    c.fillText(entry.series.toUpperCase(),171,105,400)
  }else if(i===discipline){
    c.textAlign='center'
    c.font='700 26px'+family
    c.letterSpacing='1.4px'
    c.fillText(sport==='dmt'?'DOUBLE MINI-TRAMPOLINE':'INDIVIDUAL TRAMPOLINE',304,89,464)
    c.fillStyle=accent
    for(const x of [32,546])c.fillRect(x,78,30,3)
  }else if(i===venue){
    const name=entry.venue.toUpperCase()
    c.font='600 26px'+family
    c.letterSpacing='.8px'
    c.textAlign='center'
    if(c.measureText(name).width<=511)c.fillText(name,304,89,511)
    else{
      const middle=Math.floor(name.length/2)
      const before=name.lastIndexOf(' ',middle),after=name.indexOf(' ',middle)
      const cut=after<0||middle-before<after-middle?before:after
      c.fillText(name.slice(0,cut),304,73,511)
      c.fillText(name.slice(cut+1),304,105,511)
    }
  }
}

// Both halves use one continuous 7 m composition. The principal colour
// stays down at the hem and the detail falls away towards the top rail.
const spread=2*width
function sweep(c,colors){
  const g=c.createLinearGradient(0,0,spread,0)
  colors.forEach((colour,i)=>g.addColorStop(i/(colors.length-1),colour))
  return g
}

function mosaic(c,art,a,b){
  const tile=art==='tiles',step=tile?27:16
  for(let x=step/2;x<spread+step;x+=step){
    const t=x/spread
    const peak=110-38*Math.sin(9*t-.5)+16*Math.sin(17*t)
    for(let y=step/2;y<height+step;y+=step){
      const phase=Math.sin(x*.03-y*.061)
      const d=(y-peak)/39
      const weight=Math.exp(-d*d)*Math.sin(Math.PI*t)**2
      const r=step*(.12+.27*Math.sqrt(weight))
      c.globalAlpha=(.05+.83*weight)*(.7+.3*phase)
      c.fillStyle=Math.cos(x*.024+y*.042)>.54?b:art==='pixels'&&phase<-.6?'#76ccff':a
      if(art==='pixels')c.fillRect(x-r,y-r,2*r,2*r)
      else{
        c.beginPath()
        c.moveTo(x-r,y);c.lineTo(x,y-r);c.lineTo(x+r,y)
        if(tile)c.lineTo(x,y+r)
        c.fill()
      }
    }
  }
  c.globalAlpha=1
}

function waterfront(c,art,ink){
  c.fillStyle=sweep(c,[ink+'00',ink+'75',ink+'24',ink+'58',ink+'00'])
  for(let x=0,i=0;x<spread;i++){
    const w=11+19*Math.sin(2.31*i)**2
    const roof=90+14*Math.sin(x*.034)+12*Math.cos(x*.217)
    c.fillRect(x,roof,w,140-roof)
    if(i%5===3)c.fillRect(x+w*.21,roof-11,w*.58,12)
    x+=w+2
  }
  if(art==='spire'||art==='castle'){
    c.fillStyle=ink+'81'
    for(const x of [318,395,472]){
      c.fillRect(x,60,50,57)
      if(art==='castle')for(let j=0;j<3;j++)c.fillRect(x+j*19,49,12,12)
      else{
        c.beginPath()
        c.moveTo(x,60);c.lineTo(x+25,x===395?9:39);c.lineTo(x+50,60)
        c.fill()
      }
    }
  }else if(art==='bridge'){
    c.strokeStyle=ink+'99'
    c.lineWidth=6
    for(const dir of [-1,1]){
      c.beginPath()
      c.moveTo(470-230*dir,99);c.lineTo(470-82*dir,99);c.lineTo(470-16*dir,34)
      c.stroke()
    }
  }else{
    c.strokeStyle=ink+'c4'
    for(const x of [352,504]){
      c.lineWidth=5
      c.beginPath();c.moveTo(x-5,113);c.lineTo(x,31);c.lineTo(x+5,113);c.stroke()
      c.lineWidth=1.6
      c.beginPath()
      for(const side of [-1,1])for(let n=0;n<6;n++){
        c.moveTo(x,36+7*n);c.lineTo(x+side*(76-10*n),100)
      }
      c.stroke()
    }
    c.fillStyle=ink+'ab'
    c.fillRect(230,99,396,4)
  }
}

function landscape(c,entry){
  const [base,accent,trim]=entry.colors
  const {art}=entry
  const tokyo=art==='sunrise',river=art==='river'
  const a=tokyo?base:accent,b=tokyo?accent:trim
  if(['pixels','tiles','mosaic'].includes(art)){
    mosaic(c,art,a,b)
    return
  }
  if(tokyo){
    // A pale seigaiha repeat recedes behind sweeping indigo lines. Keep
    // the vermilion confined to a hairline here and the small host seal.
    c.strokeStyle=sweep(c,[a+'00',a+'51',a+'12',a+'25',a+'00'])
    c.lineWidth=1.6
    c.beginPath()
    for(let row=0;row<5;row++)for(let x=32*(row%2);x<=spread;x+=64){
      const y=43+row*29
      for(const r of [9,16,23,30]){
        c.moveTo(x-r,y)
        c.arc(x,y,r,Math.PI,2*Math.PI)
      }
    }
    c.stroke()
  }else if(['river','bridge','spire','castle'].includes(art)){
    waterfront(c,art,art==='spire'||art==='castle'?b:a)
  }else if(art==='peaks'||art==='facets'){
    c.fillStyle=sweep(c,[b+'00',b+'78',b+'1a',b+'7c',b+'00'])
    for(let x=0;x<spread;x+=67){
      c.beginPath()
      c.moveTo(x-100,138);c.lineTo(x,65+35*Math.cos(x*.067));c.lineTo(x+59,138)
      c.fill()
    }
  }
  // The strands are registered over the joint, varying their pitch and
  // colour as they turn. Ends fade into the unprinted adjacent frames.
  const loop=['loops','ribbons','orbit'].includes(art)
  const stripe=['stripes','cross','speedway'].includes(art)
  const strands=tokyo?10:8
  for(let i=0;i<strands;i++){
    const u=i/(strands-1)
    const colour=tokyo?(i===1?b:a):river?(i===1?'#edfcff':i===6?b:a):(i%3?b:a)
    c.strokeStyle=sweep(c,[colour+'00',colour+'c2',colour+'7e',colour+'ce',colour+'00'])
    c.lineWidth=tokyo?(i===1?3:2.3):i%3?3.3:8.5
    c.beginPath()
    c.moveTo(0,138+24*u)
    if(loop){
      c.bezierCurveTo(301,90+91*u,370,201-55*u,482,78+9*u)
      c.bezierCurveTo(572,-24+15*u,370,28+23*u,501,96+24*u)
      c.bezierCurveTo(619,159+26*u,848,55+120*u,spread,112)
    }else if(stripe){
      c.lineTo(274+28*u,138+24*u);c.lineTo(431+28*u,42+24*u)
      c.lineTo(714+28*u,42+24*u);c.lineTo(905+28*u,127+24*u)
      c.lineTo(spread,127+24*u)
    }else{
      c.bezierCurveTo(221,125-102*u,298,62+115*u,545,110+37*u)
      c.bezierCurveTo(788,157-40*u,888,68+136*u,spread,119-89*u)
    }
    c.stroke()
  }
}

// Shallow diagonal puckers emerge from the keder at the four corners.
// Bake these into the print so they soften with the lettering at distance.
function tension(c,random){
  for(const sx of [-1,1])for(const sy of [-1,1]){
    c.save()
    c.translate(sx<0?width:0,sy<0?height:0)
    c.scale(sx,sy)
    for(let i=0;i<3;i++){
      c.save()
      c.translate(random()*7,random()*5)
      c.rotate(.09+i*.19+random()*.13)
      const length=41+random()*86
      const crease=c.createLinearGradient(0,-4,0,5)
      crease.addColorStop(0,'#07132900')
      crease.addColorStop(.38,'#07132916')
      crease.addColorStop(.56,'#ecf6ff0d')
      crease.addColorStop(1,'#ecf6ff00')
      c.fillStyle=crease
      c.beginPath()
      c.moveTo(0,-5);c.lineTo(length,0);c.lineTo(0,6)
      c.fill()
      c.restore()
    }
    c.restore()
  }
  c.fillStyle='#09112635'
  c.fillRect(0,2,width,1)
  c.fillRect(0,height-4,width,1)
  c.fillStyle='#e6efff24'
  c.fillRect(0,3,width,1)
}

function print(entry,sport,ground,pale,staff,skyline){
  const art=artwork(entry)
  const [,accent,trim]=entry.colors
  const screen='#'+new Color('#09142c').lerp(new Color(pale?'#174779':ground),.30).getHexString()
  return paint(atlasW,atlasH,(c,w,h,random)=>{
    c.fillStyle=ground
    c.fillRect(0,0,w,384)
    c.fillStyle='#fff'
    c.fillRect(1920,0,128,384)
    fieldArt(c,entry,art,staff,skyline)
    if(entry.stand==='ariake'||entry.stand==='iceberg')return
    for(let i=0;i<6;i++){
      c.save()
      c.translate(...origin(i))
      c.beginPath()
      c.rect(-16,-16,width+32,height+32)
      c.clip()
      // Let a trace of both secondary inks run under the type. Match
      // the ends to the ground so adjacent frames meet without a step.
      const x=i===right?-width:0,display=i===discipline
      if(display){
        c.fillStyle=screen
        c.fillRect(-16,-16,width+32,height+32)
      }
      const wash=c.createLinearGradient(x,0,i===left?2*width:width,0)
      wash.addColorStop(0,trim+'00')
      wash.addColorStop(.32,trim+(pale?'0c':'1b'))
      wash.addColorStop(.73,accent+(pale?'0a':'21'))
      wash.addColorStop(1,accent+'00')
      c.fillStyle=wash
      c.fillRect(-16,-16,width+32,height+32)
      c.save()
      if(i===left||i===right){
        c.translate(x,0)
        landscape(c,entry)
      }else lettering(c,i,entry,sport,art,pale&&!display)
      c.restore()
      if(display){
        // Fine louvres soften to a small light loss in the mip chain.
        c.fillStyle='#06132a18'
        for(let y=0;y<height;y+=4)c.fillRect(0,y,width,1)
      }
      const finish=c.createLinearGradient(0,0,0,height)
      finish.addColorStop(0,'#c3d5ea22')
      finish.addColorStop(.16,'#b9cde016')
      finish.addColorStop(.74,'#8d9cb609')
      finish.addColorStop(1,'#0710202d')
      c.fillStyle=finish
      c.fillRect(-16,-16,width+32,height+32)
      if(!display)tension(c,random)
      c.restore()
    }
  })
}

// Opaque fabric and hardware in one indexed mesh. A second mesh has
// per-vertex alpha for the carpet shadows.
function batch(map,transparent=false){
  const position=[],color=[],uv=[],index=[],offset=[],gloss=[]
  function point(p,tint,st=chip,lateral=0,normal=null,shine=0){
    position.push(...p)
    color.push(...tint)
    if(!transparent){
      uv.push(...st)
      offset.push(Math.round(32767*lateral))
      if(normal)gloss.push(Math.round(normal.x*127),Math.round(normal.y*127),Math.round(normal.z*127),Math.round(shine*127))
      else gloss.push(0,0,0,0)
    }
    return position.length/3-1
  }
  function quad(a,b,c,d){
    index.push(a,b,d,b,c,d)
  }
  function mesh(name){
    const g=new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(position,3))
    g.setAttribute('color',new Float32BufferAttribute(color,transparent?4:3))
    if(!transparent){
      g.setAttribute('uv',new Float32BufferAttribute(uv,2))
      g.setAttribute('courtOffset',new Int16BufferAttribute(offset,1,true))
      g.setAttribute('courtGloss',new Int8BufferAttribute(gloss,4,true))
    }
    g.setIndex(index)
    const material=new MeshBasicMaterial({
      vertexColors:true,toneMapped:false,fog:false,
      map,transparent,depthWrite:!transparent,alphaTest:transparent?0:.44
    })
    // Keep each portrait upright from the end camera too. The offset
    // is zero everywhere except the officials. The assembly never turns
    // relative to the room, so the camera's right vector is in court axes.
    if(!transparent)material.onBeforeCompile=shader=>{
      // At a grazing angle a rail can cover an MSAA sample but miss the
      // pixel centre. Extrapolating its lighting there flashes whole rows
      // white. Interpolate the colour inside the covered part of the pixel.
      const colour='centroid varying vec3 vColor;'
      shader.vertexShader=shader.vertexShader.replace('#include <color_pars_vertex>',colour)
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_pars_fragment>',colour)
      // A strip of overhead light moves across the vinyl and the steel
      // when the camera changes. Evaluate once per vertex, borrowing the
      // existing colour interpolation and leaving the atlas sample alone.
      shader.vertexShader='attribute float courtOffset; attribute vec4 courtGloss;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>',`
          #include <begin_vertex>
          transformed.xz+=courtOffset*(vec2(viewMatrix[0].x,viewMatrix[2].x)-vec2(1.,0.));
          if(courtGloss.w>0.){
            vec3 eye=normalize(cameraPosition-(modelMatrix*vec4(position,1.)).xyz);
            vec3 ray=reflect(-eye,courtGloss.xyz);
            float lamps=1.-smoothstep(.025,.18,abs(ray.y-.24));
            float roof=smoothstep(.5,.88,ray.y);
            vColor.rgb+=vec3(.72,.84,1.)*courtGloss.w*(lamps+.7*roof);
          }
        `)
    }
    const m=new Mesh(g,material)
    m.name=name
    return m
  }
  return {point,quad,mesh}
}

// Facet the ends gently towards the court, keeping each individual frame
// straight. All dimensions below are in each frame's own tangent plane.
const front=(x,depth)=>depth+.002*Math.max(0,Math.abs(x)-18)**2
function frame(solid,contact,start,end,design,light){
  const x=start+.008,z=front(x,light.line)
  const dx=end-.008-x,dz=front(end-.008,light.line)-z
  const w=Math.hypot(dx,dz),tx=dx/w,tz=dz/w
  const display=design===discipline
  const pitch=.035+.004*Math.sin(x*1.3)
  const place=(u,y,d)=>[x+tx*u-tz*d,y,z+tz*u+tx*d]
  const face=(u,y,d)=>place(u,y,d-pitch*y)
  const overhead=u=>{
    const p=x+tx*u
    const pools=1+.138*Math.cos(p*.82-.6)+.054*Math.cos(1.6*p+1.4)
    return light.level*pools*(1-.30*MathUtils.smoothstep(Math.abs(p),17,29))
  }

  // Dark powder-coated return, narrow exposed extrusion and flat steel
  // shoes. Top faces see the lamps and the returns face the darker bowl.
  function box(point,a,b,lo,hi,back,near,tone){
    const colour=new Color(tone),l=overhead(a),r=overhead(b)
    function p(u,y,d,s){
      const k=s*(u===a?l:r)
      return solid.point(point(u,y,d),[colour.r*k,colour.g*k,colour.b*k])
    }
    const f0=p(a,lo,near,.59),f1=p(b,lo,near,.59),f2=p(b,hi,near,.94),f3=p(a,hi,near,.94)
    const b0=p(a,lo,back,.32),b1=p(b,lo,back,.32),b2=p(b,hi,back,.59),b3=p(a,hi,back,.59)
    solid.quad(f0,f1,f2,f3)
    solid.quad(f1,b1,b2,f2)
    solid.quad(b1,b0,b3,b2)
    solid.quad(b0,f0,f3,b3)
    solid.quad(b0,b1,f1,f0)
    solid.quad(p(a,hi,near,1.64),p(b,hi,near,1.64),p(b,hi,back,1.17),p(a,hi,back,1.17))
  }
  box(face,0,w,.049,1,display?-.102:-.055,-.005,display?'#1c2631':'#485461')
  box(face,0,w,1,1.008,-.055,-.001,'#89909b')
  for(const u of [.17,w-.17]){
    box(place,u-.047,u+.047,0,.017,-.352,.161,'#303542')
    box(place,u-.042,u+.042,.017,.025,-.328,.139,'#818895')
    box(place,u-.022,u+.022,.025,.076,-.054,-.013,'#566474')
    box(place,u-.012,u+.012,.025,.034,.062,.086,'#a7afb9')
  }

  // The tensioned face billows only millimetres between its rigid edges.
  // Sample broad overhead banks in world space so that the same printed
  // panel can appear in a pool of light or in the falloff between banks.
  const [ox,oy]=origin(design)
  const edge=display?.019:.005,crop=Math.min(1,w/3.36)
  const across=[0,.012,.087,.23,.41,.60,.77,.91,.988,1]
  const rows=[0,.014,.07,.23,.53,.82,.969,.994,1]
  for(const [i,s] of across.entries())for(const [j,t] of rows.entries()){
    const u=edge+s*(w-2*edge),y=.051+edge+(.954-2*edge)*t
    const bow=Math.sin(Math.PI*s)*Math.sin(Math.PI*t)
    const side=i===0||i===across.length-1
    const hem=side||j===0||j===rows.length-1
    const d=display?0:hem?-.004:bow*(.007+.0025*Math.cos(9*s+4*t+x))
    const shade=display?.56+.13*overhead(u):overhead(u)*(.76+.30*t+.05*bow)*(side?.66:1)*
      (j===0?.42:j===1?.68:j===rows.length-1?1.42:1)
    const bounce=.25*(1-t)**3
    const {r,g,b}=light.floor
    const tint=[shade*(.975+r*bounce),shade*(1+g*bounce),shade*(1.045+b*bounce)]
    const st=[(ox+(.5+(s-.5)*crop)*width)/atlasW,1-(oy+(1-t)*height)/atlasH]
    const n=solid.point(face(u,y,d),tint,st)
    if(i&&j)solid.quad(n-rows.length-1,n-1,n,n-rows.length)
  }

  // A very faint return of printed colour on the carpet. The shadow
  // hugs the feet and falls away before the ends of the cross aisles.
  const offsets=[0,.065,.12,.22,.31]
  const columns=[...offsets,w*.5,...offsets.map(v=>w-v).reverse()]
  const profile=[[-.49,0,0],[-.34,.49,.06],[-.05,.60,.21],[.05,.57,.15],
    [.16,.43,.075],[.24,0,.026],[.33,0,display?.096:.043],[.87,0,0]]
  for(const [i,u] of columns.entries()){
    const edge=Math.min(u,w-u)
    const shoe=1-MathUtils.smoothstep(Math.abs(edge-.17),.05,.14)
    for(const [j,[d,shadow,alpha]] of profile.entries()){
      const dye=d>.24?(display?light.screen:light.spill):light.shade
      const a=alpha*Math.min(1,edge/.18)+shadow*shoe
      const n=contact.point(place(u,.002,d),[dye.r,dye.g,dye.b,a])
      if(i&&j)contact.quad(n-profile.length-1,n-profile.length,n,n-1)
    }
  }
}

// The room details use the same local coordinates as the baked wall.
// Transform the perimeter once, before submitting the combined batches.
function perimeter(batch,plan){
  const scale=plan.half/championship.half,dz=championship.rear-plan.rear
  return {quad:batch.quad,point:([x,y,z],...rest)=>
    batch.point([plan.mid+scale*x,y,z+dz],...rest)}
}

export function ribbon(group,entry,sport,staff,skyline,plan=layout(entry,sport)){
  // Tokyo's sign stock is white with the red disc over cobalt carpet.
  const ground=entry.art==='sunrise'?entry.colors[2]:entry.colors[0]
  const dye=new Color(ground)
  const pale=dye.r*.213+dye.g*.715+dye.b*.072>.38
  const light={
    line:-16.78,
    floor:new Color(entry.floor),shade:new Color('#070c16'),
    spill:dye.clone().lerp(new Color(entry.colors[1]),.23).multiplyScalar(.53),
    screen:new Color('#8db5e0'),level:pale?.35:.51
  }
  const map=print(entry,sport,ground,pale,staff,skyline)
  const solid=batch(map),contact=batch(null,true)
  const court=scenery(solid,contact)
  fieldOfPlay(court,entry,plan)
  const frameBatch=perimeter(solid,plan),feet=perimeter(contact,plan)
  grandstand(scenery(frameBatch,feet),entry,plan)
  // Keep the long-side boards off the mural, curtains and stage.
  if(!['ariake','panorama','skk','iceberg','tricolour','lightGrid','barrel','multiusos','wood','indoor'].includes(entry.stand))for(const [a,b,panels] of runs(sport)){
    const step=(b-a)/panels.length
    panels.forEach((design,i)=>frame(frameBatch,feet,a+step*i,a+step*(i+1),design,light))
  }
  group.add(solid.mesh('Championship perimeter · tension frames'),contact.mesh('Perimeter shoes · carpet contact'))
}
