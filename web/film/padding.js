import * as T from 'three'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'

const {width,length,sideLip,endJoint,padBase,cornerRadius,railZ}=TRAMPOLINE
const {smoothstep,lerp}=T.MathUtils
const sideSpan=width/2-sideLip,endSpan=length/2-endJoint-.002
const signs=[-1,1]
const range=(from,to,n)=>Array.from({length:n+1},(_,i)=>lerp(from,to,i/n))

// Pattern dimensions in mm, measured from the bed edge and underside
// of the foam. Negative offsets come in from the outside of the rail.
// Keep the rolled welts in the section so they catch light in silhouette.
function cut(span,points){
  let v=0
  const seams=[],rows=[]
  for(const [offset,height,welt] of points){
    const q=(offset<0?span:0)+offset*.001,y=padBase+height*.001
    const previous=rows.at(-1)
    if(previous)v+=Math.hypot(q-previous.q,y-previous.y)
    if(welt)seams.push(v)
    rows.push({q,y,v})
  }
  for(const row of rows)row.hem=Math.min(...seams.map(s=>Math.abs(row.v-s)))
  return rows
}

// The long cover rises from 30 to 80 mm and extends down over the oval
// tube. The centre sleeve only wraps the exposed part of this profile.
const longFace=[
  [9,0],[2,1.5],[.3,5],[.9,18],[0,21,1],[1,24.3],[4,27.6],[11,29.7],
  [28,33.6],[78,43.7],[149,55.6],[214,64.1],[248,67.6],[281,70.8],[314,75.4],
  [343,78.7],[366,80],[405,79.2],[-31,76.5],[-19,72.7],[-12,68.4],
  [-8,64.6],[-5.4,61.8],[-5.3,59.7],[-2,58.4,1],[-2.1,56.6],[-4.4,54.8],
  [-4.6,48],[-2.8,34],[-2.4,15],[-2.1,1],[-1.9,-19],[-2,-30],
  [-3.2,-33],[-1.8,-36,1],[-2.6,-39.7],[-6,-41],[-8.8,-39.7]
]
const longCut=cut(sideSpan,[...longFace,[-5.2,-31],[-4.2,-18],[-5,1],[-35,0],[238,-.4]])
const sleeveCut=longCut.slice(0,longFace.length)
const endCut=cut(endSpan,[
  [12,0],[4,1.5],[1,4],[0,9],[.9,27],[.5,38],[0,40,1],[1.8,43],
  [5.5,45.7],[12,47.2],[31,48.3],[85,50],[156,50.7],[244,50.4],[349,50],
  [-72,49.6],[-27,47.5],[-14,45.7],[-7,43.4],[-3.2,40.8],[-2.1,37.7],
  [-3.2,35.1],[-.2,33.8,1],[-.5,31.6],[-2.7,30],[-2.3,20],
  [-2,9],[-1,6,1],[-3.7,2],[-12,0],[214,-.4]
])

// A single indexed batch, including the folded webbing and the two prints.
// setPadColor owns RGB for every vertex with sew.y > 0. Keep tailoring,
// contact shade and local wear in their own attributes across arena swaps.
function tailor(dye){
  const position=[],uv=[],sew=[],color=[],finish=[],faces=[]
  function point(p,u,v,end,hem,shade,pull,wear,kind=1,ink=dye){
    position.push(...p)
    uv.push(u,v)
    sew.push(end,kind,hem)
    color.push(ink.r,ink.g,ink.b)
    finish.push(Math.round(shade*255),Math.round(pull*127.5),Math.round(wear*255))
  }
  function strip(columns,rows,sample,closed=false){
    const stride=rows.length+Number(closed),start=position.length/3
    for(let i=0;i<columns.length;i++){
      for(let j=0;j<stride;j++){
        sample(columns[i],rows[j%rows.length])
        if(!i||!j)continue
        const a=start+(i-1)*stride+j-1,b=a+stride
        faces.push(a,a+1,b,a+1,b+1,b)
      }
    }
    if(!closed)return
    // Cut faces have independent normals. These are visible where the
    // thicker shoulder steps down onto the short pads at the four joins.
    for(const right of [false,true]){
      const base=position.length/3,offset=start+(right?columns.length-1:0)*stride
      const contour=[]
      for(let j=0;j<rows.length;j++){
        const n=3*(offset+j),p=position.slice(n,n+3)
        // Project the actual tuck onto its diagonal at the corner.
        const q=Math.abs(p[0])+Math.abs(p[2])
        contour.push(new T.Vector2(q,p[1]))
        point(p,q,p[1],.1,.1,.61,.38,0)
      }
      const triangles=T.ShapeUtils.triangulateShape(contour,[])
      for(const [a,b,c] of triangles)faces.push(base+a,base+(right?c:b),base+(right?b:c))
    }
  }
  function geometry(){
    const g=new T.BufferGeometry()
    for(const [name,data] of Object.entries({position,uv,sew,color})){
      g.setAttribute(name,new T.Float32BufferAttribute(data,name==='uv'?2:3))
    }
    g.setAttribute('finish',new T.Uint8BufferAttribute(finish,3,true))
    g.setIndex(faces)
    g.computeVertexNormals()
    return g
  }
  return {point,strip,geometry}
}

// Smooth, reproducible changes in the cut and foam compression, in metres.
// Offsetting the coordinate into the roll gives each piece a different lay.
function grain(i){
  let h=Math.imul(i^0x853c49e6,0x7feb352d)
  h=Math.imul(h^(h>>>16),0x846ca68b)
  return (h^(h>>>15))/2147483648
}
function ease(x){
  const i=Math.floor(x),t=x-i
  return lerp(grain(i),grain(i+1),t*t*(3-2*t))
}
const mounts=[.485,1.237,1.917]
const flapWidth=q=>.182+.119*q/sideSpan
function sidePoint(s,x,row,sleeve){
  const {q,y}=row
  const a=Math.abs(x),d=sleeve?flapWidth(q)-a:endJoint-.002-a
  const buckle=a-mounts[a<.86?0:a<1.58?1:2]
  const pull=1-smoothstep(Math.abs(buckle),.012,.146)
  const beneath=1-smoothstep(a-flapWidth(q),0,.03)
  const corner=1-smoothstep(d,0,.084)
  const curl=1-smoothstep(d,0,.01)
  const fold=1-smoothstep(a,0,.062)
  const outer=smoothstep(q,sideSpan-.040,sideSpan-.006)
  const inner=1-smoothstep(q,0,.015)
  const skirt=outer*(1-smoothstep(y,.013,.090))
  const top=smoothstep(y,padBase,padBase+.028)
  const phase=s*38+x+.45*q
  const slack=ease(3.3*phase+1.8*y)
  const ripple=ease(12.8*phase+9*y+slack*.48)
  // The loose hem hangs between attachment points. Cinching a strap
  // lifts it, indents the shoulder and draws up the cloth on either side.
  const shoulder=smoothstep(q,.20,.42)
  const draw=buckle+(.36+.21*slack)*(q-.444)*Math.sign(x)
  const pinch=(1-smoothstep(Math.abs(draw),.008,.108))*shoulder
  const swell=ease(phase*5.2-.4*q)*smoothstep(q,0,.13)*(1-smoothstep(q,.19,.34))
  let lift=.0036*slack+.0019*ripple+.0028*swell-.00145-.0034*fold
  lift-=.0068*pinch+.00145*beneath+.0046*(1-smoothstep(endJoint-a,0,.055))
  let h=y+lift*top+skirt*(.0062*pull-.0019+.0034*slack+.0023*ripple)
  let r=q+outer*(.00165*slack+.0011*ripple-.0027*pinch-.00065-.0036*beneath)-inner*.0022*ripple
  // Keep the forward face clear of the metal along the widest chord.
  if(q>sideSpan-.004&&y<.017)r=Math.max(r,sideSpan-.0024-.0006*Math.abs(y+.009)/.016)
  if(sleeve){
    // Turn under both cut edges of the cover. The underlying pair of
    // foam inserts meet in a shallow depression at the folding joint.
    const lip=.003+.00085*corner-.0049*(1-smoothstep(d,0,.0035))
    const wall=outer*(1-smoothstep(y,.073,.094))+inner*(1-smoothstep(y,.030,.046))
    r+=lip*((1-.49*skirt)*outer-inner)
    h+=lip*(1-wall)*(2*top-1)+.00055*top*ease(x*15+s*3)
  }else{
    h-=curl*(.0028*top-.0018*(1-top))
    r+=curl*(.003*inner-.0026*outer)*(1-skirt)
  }
  const overlap=sleeve?0:beneath
  // Below the rolled shoulder the case sees progressively less of the hall.
  const casing=skirt*(.29+.085*(1-smoothstep(y,-.023,.045)))
  const shade=(1-casing-.29*(1-top)*(1-skirt))*
    (1-.39*overlap-.21*curl-.11*fold-.15*pull*skirt-.085*pinch*top)
  return {p:[s*x,h,s*(sideLip+r)],d,shade,
    pull:.37+.56*corner+.42*skirt+.47*pull+.29*fold+.19*pinch,
    wear:.58*outer+.42*corner+.19*inner}
}

function longPanels(batch,s){
  const span=endJoint-.002
  const columns=[.002,...range(.055,span-.047,34),span-.021,span-.009,span-.003,span]
  for(const side of signs){
    const run=side<0?columns.map(x=>-x).reverse():columns
    batch.strip(run,longCut,(x,row)=>{
      const {p,d,shade,pull,wear}=sidePoint(s,x,row,false)
      batch.point(p,x+.341*s,row.v+.237*side,d,row.hem,shade,pull,wear)
    },true)
    // A recessed tongue bridges the narrow joint below the stepped tops.
    // This keeps the floor from showing through when seen from overhead.
    const joint=side*endJoint
    batch.strip([joint-.012,joint,joint+.012],[sideLip+.005,1.22,1.48],(x,z)=>{
      const y=.027+.012*smoothstep(z,sideLip,1.32)+.12*Math.abs(x-joint)
      batch.point([s*x,y,s*z],x,z,.05,.05,.36,.32,0)
    })
  }
  // Use the same stations under the hot-pressed label as on its surface.
  // There is no resampling of the cloth across the middle of the hinge.
  const wing=[0,.0035,.008].map(d=>q=>flapWidth(q)-d)
  for(const t of [.67,.33])wing.push(q=>lerp(badgeColumns.at(-1),flapWidth(q)-.008,t))
  const stations=[...wing.map(f=>q=>-f(q)),...badgeColumns.map(x=>()=>x),...wing.reverse()]
  batch.strip(stations,sleeveCut,(station,row)=>{
    const x=station(row.q),{p,d,shade,pull,wear}=sidePoint(s,x,row,true)
    batch.point(p,x+.517*s,row.v,d,row.hem,shade*.982,pull,wear)
  })
}

// Fan the outside edge around the frame bend. Leave the inner edge
// straight and keep the last 14 mm radial, including the return seam.
function shortPanel(batch,s){
  const tangent=railZ-cornerRadius,radius=cornerRadius+.017
  const limit=tangent+radius-.026
  const bend=[...range(tangent+.031,limit-.024,11),limit-.01,limit-.003,limit]
  const run=[...bend.map(u=>-u).reverse(),...range(-tangent,tangent,29),...bend]
  batch.strip(run,endCut,(u,{q,y,v,hem})=>{
    const a=Math.abs(u),d=limit-a
    const angle=Math.PI*.5*Math.max(0,a-tangent)/(limit-tangent)
    const radial=radius-Math.min(.014,endSpan-q)
    const t=Math.min(q/(endSpan-.014),1)
    const x=lerp(endJoint+.002,length/2-radius+radial*Math.cos(angle),t)
    const z=lerp(a,Math.min(a,tangent)+radial*Math.sin(angle),t)
    const arc=angle/(Math.PI*.5)
    const tip=1-smoothstep(d,0,.014)
    const top=smoothstep(y,padBase,padBase+.03)
    const slack=ease(s*95+3.3*u+q*2.5)
    const wrinkle=ease(13*u+s*5+q*3.2+6*y)
    const draw=1-smoothstep(Math.abs(a-.67+.32*(endSpan-q)),0,.12)
    const fall=.0026*slack+.00145*wrinkle-.0041*tip-.0024*arc-.004*draw*smoothstep(t,.53,.97)
    const h=y+fall*top+.001*tip*(1-top)
    const offset=(.00096*wrinkle+.0006*slack-.0013)*smoothstep(t,.6,1)
    const p=[s*(x+offset*Math.cos(angle)),h,-s*Math.sign(u)*(z+offset*Math.sin(angle))]
    batch.point(p,u+.41*s,v+.059,d,hem,(.67+.33*top)*(1-.25*tip),
      .44+.48*arc+.42*tip+.32*draw,.16+.52*arc+.23*t,3)
  },true)
}

// Short folded tapes return behind the rail. Both the front lip and the
// lower tuck are visible from a low camera. Each attachment gets a small
// difference in pull and skew, with the same stitch gauge throughout.
function tabs(batch,s,end){
  const anchors=end?[.67]:mounts
  const path=end?
    [[-.005,.035],[-.0005,.031],[0,.02],[-.001,-.009],[-.005,-.022],[-.022,-.03]]:
    [[-.007,.012],[-.0006,.008],[0,-.005],[-.0005,-.019],[-.005,-.027],[-.022,-.032]]
  path.push([-.037,-.033],[-.056,-.027],[-.066,-.014],[-.068,.011],[-.076,.019])
  for(const sign of signs)for(const x of anchors){
    const stretch=grain(Math.round((x+sign*4+s*17)*100))
    const half=.019+stretch*.002
    batch.strip([-half,-half+.002,0,half-.002,half],path,(u,[r,h])=>{
      const d=half-Math.abs(u)
      const across=sign*x+u+h*stretch*.094
      const q=(end?length:width)*.5+r-.0013*(1-smoothstep(d,0,.003))
      const y=h+.002*stretch
      const p=end?[s*q,y,-s*across]:[s*across,y,s*q]
      batch.point(p,u+x,h,d,Math.abs(path[1][1]-h),.78+.09*stretch,.18,.32,2)
    })
  }
}

const badgeColumns=range(-.169,.169,10)
const badgeRows=sleeveCut.filter(({q})=>q>=.214&&q<=.314)
function badge(batch,s){
  const gold=new T.Color(0xf4b339)
  batch.strip(badgeColumns,badgeRows,(x,row)=>{
    const {p}=sidePoint(s,x,row,true)
    p[1]+=.00072
    // Both sleeves read from the gallery on the +Z side of the frame.
    batch.point(p,.5+s*x/.338,.5-s*(row.q-.264)/.1,0,0,1,.15,0,0,gold)
  })
}

// An oblique TRAMPED stencil in the fourth channel of the material tile.
// Fill the counters with the even/odd rule. The same mip chain that filters
// the grain also filters the print when the pads are only a few pixels high.
function wordmark(data,size){
  const glyphs=[
    [0,[0,0,9,0,9,2.7,6.1,2.7,6.1,11,2.9,11,2.9,2.7,0,2.7]],
    [10,[0,0,7,0,9,1.9,9,5.4,7.1,7,9.3,11,5.8,11,4,7.4,3,7.4,3,11,0,11],
      [3,2.5,5.9,2.5,5.9,4.9,3,4.9]],
    [20,[0,11,3.4,0,7.1,0,10.5,11,7.4,11,6.9,9,3.5,9,3,11],
      [4.1,6.5,5.2,2.9,6.3,6.5]],
    [31.5,[0,11,0,0,3.4,0,5.4,4.5,7.5,0,10.8,0,10.8,11,8,11,8,5.7,5.4,10,2.8,5.7,2.8,11]],
    [43.7,[0,0,7,0,9,1.9,9,6,7,7.8,3,7.8,3,11,0,11],
      [3,2.5,5.9,2.5,5.9,5.2,3,5.2]],
    [54,[0,0,8,0,8,2.5,3,2.5,3,4.2,7.1,4.2,7.1,6.7,3,6.7,3,8.5,8,8.5,8,11,0,11]],
    [63.4,[0,0,6.7,0,9.5,2.5,9.5,8.4,6.7,11,0,11],
      [3,2.6,5.4,2.6,6.5,3.7,6.5,7.3,5.4,8.4,3,8.4]]
  ]
  const unit=size/85
  for(let row=0;row<size;row++){
    const y=5.5+(size/2-row-.5)/unit
    if(y<0||y>=11)continue
    for(const [origin,...paths] of glyphs){
      const intersections=[]
      for(const path of paths){
        for(let i=0,j=path.length-2;i<path.length;j=i,i+=2){
          const a=path[i+1],b=path[j+1]
          if((a>y)===(b>y))continue
          const x=lerp(path[i],path[j],(y-a)/(b-a))
          intersections.push(Math.round(unit*(5+origin+x+.2*(11-y))))
        }
      }
      intersections.sort((a,b)=>a-b)
      for(let i=0;i<intersections.length;i+=2){
        for(let x=intersections[i];x<intersections[i+1];x++)data[4*(row*size+x)+3]=255
      }
    }
  }
}

// Two scales of softened coating, short directional puckers and a fine
// pebble grain. Seamless lattices allow oblique samples across tile edges.
function coating(){
  const size=256,pixels=new Uint8Array(size*size*4)
  function lattice(w,h,seed){
    const values=Float32Array.from({length:w*h},(_,i)=>grain(i+seed))
    return (x,y)=>{
      const u=x*w/size,v=y*h/size,i=Math.floor(u),j=Math.floor(v)
      const right=(i+1)%w,bottom=((j+1)%h)*w
      const t=smoothstep(u-i,0,1)
      return lerp(lerp(values[j*w+i],values[j*w+right],t),
        lerp(values[bottom+i],values[bottom+right],t),smoothstep(v-j,0,1))
    }
  }
  const loose=lattice(9,9,127),fine=lattice(28,31,373),ridge=lattice(37,8,7127)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=y*size+x,n=fine(x,y)
    pixels[4*i]=128+85*loose(x,y)+42*n
    pixels[4*i+1]=128+119*ridge(x,y)+8*n
    pixels[4*i+2]=128+127*grain(i+5311)
  }
  wordmark(pixels,size)
  const texture=new T.DataTexture(pixels,size,size)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.magFilter=T.LinearFilter
  texture.generateMipmaps=true
  texture.anisotropy=4
  texture.needsUpdate=true
  return texture
}

const varyings=`
  varying vec2 padUV;
  varying vec3 padSeam;
  varying vec3 padFinish;
  varying vec3 padFold;
`

function vinyl(){
  const material=new T.MeshStandardMaterial({
    name:'Tapered frame covers · coated polyester',vertexColors:true,
    roughness:.398,bumpMap:coating(),bumpScale:.0005
  })
  material.customProgramCacheKey=()=> 'film-frame-covers'
  material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec3 sew; attribute vec3 finish;\n'+varyings+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        padUV=uv;
        padSeam=sew;
        padFinish=finish*vec3(1.,2.,1.);
        // Distance along the perimeter and about the shoulder. The
        // return below the welt takes a negative distance down the skirt.
        float endPiece=step(2.5,sew.y);
        vec2 axis=mix(position.xz,position.zx,endPiece);
        float inward=mix(${width/2},${length/2},endPiece)-abs(axis.y);
        inward+=min(0.,position.y-mix(.075,.051,endPiece));
        padFold=vec3(axis.x*sign(axis.y),inward,position.y);
      `)
    shader.fragmentShader=varyings+`
      float padLine(float d,float radius){
        float aa=max(.00008,.55*fwidth(d));
        float w=max(aa,radius);
        return radius/w*(1.-smoothstep(w-aa,w+aa,abs(d)));
      }
      float padThread(float along){
        float fade=smoothstep(.002,.0048,fwidth(along));
        return mix(smoothstep(-.7,-.22,cos(along*805.)),.65,fade);
      }
      // Narrow hollow with a little raised material on either side.
      float padPleat(float x){
        return exp2(-1.7*x*x)-.43*exp2(-.25*x*x);
      }
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float padLabel=1.-step(.5,padSeam.y);
        float padEnd=step(2.5,padSeam.y);
        float padTab=step(1.5,padSeam.y)-padEnd;
        float panel=1.-padTab-padLabel;
        vec2 cut=padUV*mix(vec2(1.),vec2(.338,-.1),padLabel);
        vec2 warp=vec2(.88*cut.x+.13*cut.y,1.14*cut.y-.071*cut.x);
        vec2 loft=texture2D(bumpMap,cut*.46+vec2(.19,-.23)).rg-.5;
        vec3 slack=texture2D(bumpMap,warp+.084*loft).rgb-.5;
        vec2 bias=vec2(cut.x*2.81-cut.y*.57,cut.y*2.32-cut.x*.15);
        bias.x+=padFinish.y*(.042+.18*slack.r);
        vec3 ripple=texture2D(bumpMap,bias+.12*slack.rg).rgb-.5;

        // A pair of short tension creases leads away from the anchor
        // in the same direction as the indentation in the foam.
        float along=abs(padFold.x),across=padFold.y;
        float middle=step(.86,along)-step(1.58,along);
        float anchor=mix(mix(${mounts[0]},${mounts[2]},step(1.58,along)),${mounts[1]},middle);
        float offset=along-mix(anchor,.67,padEnd)+.016*slack.r;
        float tilt=mix(.36*sign(padFold.x),-.32,padEnd);
        float span=.016+.084*abs(across);
        float fan=padPleat((offset-tilt*(across-.026*(1.-padEnd))+.018*loft.x)/span);
        fan+=(.59+.53*loft.y)*padPleat((offset+(.49+.35*loft.x)*across-.034)/(.84*span));
        fan*=panel*(1.-smoothstep(.035,.247,abs(across)))*(.91+.5*loft.y);
        float crease=(.24+padFinish.y)*(slack.g+.31*ripple.g);

        // The tape crosses the top of the roll. Its seam is visible
        // from the gallery even when the face of the skirt is hidden.
        float endHem=padSeam.x,welt=padSeam.z;
        float upper=smoothstep(.006,.020,across)*smoothstep(.026,.044,padFold.z)*panel;
        float inset=welt-.027-.0026*slack.r;
        float tape=padLine(inset+.010,.010)*upper;
        float lip=padLine(inset+.0038,.0039)*upper;
        float channel=max(padLine(welt-.004,.002),padLine(endHem-.007,.0019));
        channel=max(channel,padLine(inset-.0015,.00185)*upper);
        float thread=(padLine(welt-.009,.00078)+padLine(inset-.006,.00083)*upper)*padThread(cut.x);
        thread+=padLine(endHem-.012,.00082)*padThread(cut.y);
        thread+=padLine(endHem-.018,.00078)*padThread(cut.y+.002);
        float binding=padLine(welt,.0031)+padLine(endHem-.003,.0023);
        // Keep the reflected bank coherent over the width of the roll.
        // Small wrinkles break its edge without turning into point glints.
        float roll=upper*(1.-smoothstep(.032,.114,welt));
        float rub=padFinish.z*smoothstep(.12,.52,slack.r+.35*ripple.g+.15*slack.b);
        float polish=.23*rub+.21*abs(crease)+.59*abs(fan)+.24*lip+.18*binding;
        polish=min(1.,polish+roll*(.39+.25*loft.x+.18*slack.r));
        float tone=.947+.193*loft.x+.153*slack.r+.041*ripple.r+.116*crease+.034*slack.b;
        tone*=padFinish.x*(1.-.21*fan-.115*tape+.094*lip);
        tone*=1.-.41*channel+.11*binding+.19*thread;
        if(padLabel>.5){
          float ink=texture2D(bumpMap,vec2(padUV.x,.5+(padUV.y-.5)*.232)).a;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.005,.013,.036),ink);
        }else{
          diffuseColor.rgb*=tone;
          diffuseColor.rgb+=vec3(.012,.019,.024)*(rub+.56*thread+.24*lip);
        }
      `)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor+=.046*loft.x+.038*slack.r+.026*ripple.r+.012*ripple.b;
        roughnessFactor+=.08*channel-.078*polish+.156*padTab+.102*padLabel;
        roughnessFactor=clamp(roughnessFactor,.33,.61);
      `)
      .replace('#include <normal_fragment_maps>',`
        #ifdef TRAMPED_HALL
          // Millimetre-scale height in cloth coordinates. Let the actual
          // banks of lights move over it as the camera follows a jump.
          float relief=.0034*loft.x+.00345*slack.r+.00064*ripple.r+.00235*crease;
          relief+=.000085*ripple.b-.0035*fan;
          float press=max(0.,1.-abs(welt-.004)*290.);
          press+=max(0.,1.-abs(endHem-.007)*290.);
          relief-=.00083*press*(1.-padLabel)+.00128*padPleat((inset-.0015)/.0048)*upper;
          relief*=1.-.7*padLabel-.45*padTab;
          normal=perturbNormalArb(-vViewPosition,normal,coverSlope(vViewPosition,relief),faceDirection);
        #else
          #include <normal_fragment_maps>
        #endif
      `)
      .replace('#include <lights_physical_fragment>',`
        #include <lights_physical_fragment>
        // The film burnishes on the shoulders and ridges. Both direct
        // light and the hall reflection see the same coating.
        float openSky=.80+.20*smoothstep(.60,.96,padFinish.x);
        material.specularColor*=mix(.88,openSky*(1.10+.44*polish-.32*channel),panel);
      `)
  }
  return material
}

// Retain the live mesh, its shadow settings and the arena's colour API.
// The model disposer will own the replacement geometry, material and tile.
export function dressPads({pads}){
  const dye=new T.Color().fromBufferAttribute(pads.geometry.attributes.color,0)
  const batch=tailor(dye)
  for(const s of signs){
    longPanels(batch,s)
    shortPanel(batch,s)
    tabs(batch,s,false)
    tabs(batch,s,true)
  }
  for(const s of signs)badge(batch,s)
  const geometry=batch.geometry(),material=vinyl()
  pads.geometry.dispose()
  pads.material.bumpMap?.dispose()
  pads.material.dispose()
  pads.geometry=geometry
  pads.material=material
}
