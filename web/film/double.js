import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {indexed} from '../dmt/materials.js'
import {refreshNormals} from '../../pose/normals.js'
import {groundDouble,coverContact} from './double-shadow.js'
import {landingNormals,landingRelief,lightLanding} from './landing-finish.js'
import {barHeight,bedLength,bedWidth,corner,endBand,flatHeight,mat,matLength,matWidth,penaltyStart,penaltyEnd} from '../dmt/course.js'
import {fabricLength,feet,frameWidth,front,hem,padThickness,railLevel,railZ,rear} from '../dmt/dimensions.js'

const {sin,cos,exp,hypot,min,max,abs,PI}=Math
const sides=[-1,1]
const bell=x=>exp(-x*x)
const color=rgb=>new T.Color(rgb)

// A small seamless emboss, shared by the cloth and bed. The red channel
// is the grain of the coating. Green holds asymmetric, bowed compression
// marks. Blue and alpha are two independent low-frequency dye variations.
function emboss(){
  const size=256,data=new Uint8ClampedArray(size*size*4)
  let seed=9137
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  function field(n){
    const values=Float32Array.from({length:n*n},random)
    return (x,y)=>{
      const u=x*n/size,v=y*n/size,i=Math.floor(u),j=Math.floor(v)
      const a=u-i,b=v-j
      const row=k=>values[k*n+i]*(1-a)+values[k*n+(i+1)%n]*a
      return 224*((1-b)*row(j)+b*row((j+1)%n))+16
    }
  }
  const warp=field(11),weft=field(18)
  for(let z=0,i=0;z<size;z++)for(let x=0;x<size;x++){
    data[i++]=112+random()*31
    data[i++]=128
    data[i++]=warp(x,z)
    data[i++]=weft(x,z)
  }
  for(let i=0;i<72;i++){
    const x=Math.floor(random()*size),z=random()*size,slope=random()*1.5-.75
    const span=9+Math.floor(random()*52),bend=7*random()-3.5,gain=37+70*random()
    for(let j=0;j<span;j++){
      const weight=sin(PI*j/span),mid=z+j*slope+bend*weight
      for(let k=Math.floor(mid)-4;k<=mid+4;k++){
        const a=(x+j)&255,b=k&255,d=k-mid
        data[4*(i%3?a+b*size:b+a*size)+1]+=gain*weight*(bell(d+.82)-.77*bell((d-1)*.76))
      }
    }
  }
  const map=new T.DataTexture(new Uint8Array(data.buffer),size,size)
  map.name='Double Mini · emboss and pressure marks'
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.anisotropy=4
  map.needsUpdate=true
  return map
}

// A seam under a distant, raking camera can be a small fraction of a pixel.
// Integrate across both edges of the thread, including on the moving fabric.
const stitching=/* glsl */`
  float dmtLine(float d,float r,float pixel){
    float scale=1./max(.00001,pixel);
    return clamp(.5+(r-d)*scale,0.,1.)-clamp(.5+(-r-d)*scale,0.,1.);
  }
  float dmtStitch(float d,float along){
    float dash=mix(.65,smoothstep(-.63,-.19,sin(829.*along)),1.-smoothstep(.002,.0045,fwidth(along)));
    return dash*dmtLine(d,.00083,1.18*fwidth(d));
  }
`

// Coated cloth is taut in the field. Small groups of creases fan out from
// the compressed seam allowance, catching the high windows at different angles.
const vinyl=/* glsl */`
  float dmtFold(vec2 p,float edge){
    float t=p.x+p.y;
    float seed=sin(19.4*t+1.36*sin(11.*p.y));
    float pull=69.*t+4.7*seed+26.*edge*sin(14.*t)+sin(42.*p.x-8.*p.y);
    float fade=(1.-smoothstep(.006,.024,fwidth(t)))*exp(-13.*edge);
    float crease=sin(pull)+.43*sin(1.72*pull+.7*sin(24.*edge));
    float broad=sin(10.*p.x+2.3*sin(6.*p.y))+.59*sin(17.*p.y+3.*p.x+seed);
    return .00135*crease*fade*(.63+.37*seed)+.0017*broad;
  }
`
const relief=/* glsl */`
  // The same fine emboss is present on a flat strap and on a dented panel.
  vec4 fine=texture2D(bumpMap,1.13*cut)-.5;
  vec4 broad=texture2D(bumpMap,mat2(.419,-.28,.28,.419)*cut)-.5;
  diffuseColor.rgb*=1.+fine.r*.46+fine.b*.066+broad.b*.061+fine.g*.095;
  roughnessFactor+=fine.r*.46+fine.b*.072+broad.a*.068;
  #ifdef TRAMPED_HALL
    height+=.0017*fine.r+.0025*fine.g+.0032*broad.g;
    vec2 slope=coverSlope(vViewPosition,height);
    normal=perturbNormalArb(-vViewPosition,normal,slope,faceDirection);
  #endif
`

function finishCloth(material,key,body,trim=false){
  material.map?.dispose()
  material.map=null
  material.customProgramCacheKey=()=>key
  material.onBeforeCompile=shader=>{
    const shared='varying vec3 dmtPanel;\n'+(trim?'varying vec2 dmtSeam;\n':'')
    shader.vertexShader=shared+(trim?'attribute vec2 tailoring;\n':'')+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        dmtPanel=(modelMatrix*vec4(transformed,1.)).xyz;
        ${trim?'dmtSeam=tailoring;':''}
      `)
    shader.fragmentShader=shared+shader.fragmentShader
      .replace('#include <map_fragment>','')
      .replace('#include <opaque_fragment>','#include <opaque_fragment>\n'+coverContact)
      .replace('#include <bumpmap_pars_fragment>','#include <bumpmap_pars_fragment>\n'+stitching+(trim?vinyl:''))
      .replace('#include <normal_fragment_maps>','{\n'+body+(trim?relief:'')+'\n}')
    if(!trim){
      shader.uniforms.dmtZoneB={value:material.userData.zoneB}
      shader.fragmentShader='uniform vec3 dmtZoneB;\n'+shader.fragmentShader
      lightLanding(shader)
    }
  }
  material.needsUpdate=true
}

// Distances and pattern coordinates are in metres, even on the inclined
// panel. A continuous welt goes around the cut corners. The carry handles
// have a coarser rib, folded edges and a box stitch through both anchor tabs.
const upholstery=/* glsl */`
  vec2 cut=vBumpMapUv;
  float edge=dmtSeam.x;
  float kind=dmtSeam.y;
  float along=cut.x+cut.y;
  float height=dmtFold(cut,edge);
  float seam=edge-.015;
  float groove=dmtLine(seam,.0022,fwidth(seam));
  float thread=dmtStitch(seam,along);
  float ribs=sin(cut.x*2450.)*(1.-smoothstep(.0006,.002,fwidth(cut.x)));
  float webThread=dmtStitch(edge-.0038,along);
  float crossStitch=dmtStitch(abs(cut.x)-abs(cut.y)*.77,along);
  float vent=dmtLine(cut.y-.0755,.013,fwidth(cut.y));
  float selvedge=dmtStitch(abs(cut.y-.0755)-.017,cut.x);
  if(kind<1.5){
    float roll=exp(-edge*84.);
    float pinch=exp(-abs(seam)*430.);
    height+=.0011*roll-.00083*pinch;
    diffuseColor.rgb*=1.-.17*groove-.084*roll+.042*sin(4.6*cut.x+8.*cut.y);
    diffuseColor.rgb+=vec3(.105,.117,.13)*thread;
    roughnessFactor+=.044*roll+.045*kind+.039*sin(cut.x*8.2+sin(4.*cut.y));
    if(kind>1.2){
      // Woven vents in the outer casing of the three foam blocks.
      diffuseColor.rgb*=1.-vent*(.36+.19*ribs);
      diffuseColor.rgb+=vec3(.084,.09,.108)*selvedge;
      roughnessFactor+=.18*vent;
    }
  }else{
    float stitch=webThread;
    if(kind>2.5)stitch=max(stitch,crossStitch);
    diffuseColor.rgb=diffuseColor.rgb*(1.+.13*ribs)+vec3(.105,.115,.14)*stitch;
    roughnessFactor=.72;
    height=.00018*ribs;
  }
  #ifdef USE_MAP
    // Screen-printed badges share the slope, colour response and creases
    // of the original cut, without a second rectangle over the fabric.
    bool wing=dmtPanel.y>.74;
    float centre=${mat}+(dmtPanel.x<${mat+matLength/2}?1.09:4.96);
    vec2 size=wing?vec2(.355,.088):vec2(.315,.070);
    vec2 p=wing?vec2(dmtPanel.x-2.16,.705-dmtPanel.z):dmtPanel.xy-vec2(centre,.148);
    vec2 inset=size*.5-abs(p);
    float d=min(inset.x,inset.y);
    float aa=clamp(.65*fwidth(d),.0001,.009);
    float rim=dmtStitch(d-.004,p.x+p.y);
    vec2 uvPrint=.5+p/size;
    vec2 gx=dFdx(uvPrint),gy=dFdy(uvPrint);
    if((wing||dmtPanel.z>1.47)&&d>-aa){
      float badge=smoothstep(-aa,aa,d);
      vec3 printDye=textureGrad(map,uvPrint,gx,gy).rgb;
      diffuseColor.rgb=mix(diffuseColor.rgb,.77*printDye+.075*rim,.963*badge);
      roughnessFactor=mix(roughnessFactor,.56,badge);
    }
  #endif
`

// The target consists of sewn panels on one cover. The three foam inserts
// underneath leave two softer channels through all colours. Reconstruct
// coordinates from the live mesh, including its 6 mm setback at each end.
function landingSurface(top,pad,zoneB){
  const m=top.material,{width,height}=top.geometry.parameters
  m.color.copy(pad)
  m.userData.zoneB=zoneB?color(zoneB):new T.Color(.811,.449,.038)
  m.bumpMap=null
  m.normalMap=landingNormals(top.geometry.parameters)
  m.roughness=.328
  finishCloth(m,'film-dmt-pressed-vinyl',/* glsl */`
    vec2 cut=(vNormalMapUv-.5)*vec2(${width},${height})+vec2(${matLength/2}.,0.);
    float lengthwise=min(cut.x,${matLength}.-cut.x);
    float edge=min(lengthwise,${matWidth/2}-abs(cut.y));
    float joint=min(abs(cut.x-2.),abs(cut.x-4.));
    // Zone B starts flush with the front of the mat. Its far
    // edge is also the joint between the second and third foam blocks.
    float gold=max(cut.x-4.,abs(cut.y)-1.);
    float red=max(abs(cut.x-1.95)-1.25,abs(cut.y)-.50);
    float goldAA=max(.0001,.7*fwidth(gold)),redAA=max(.0001,.7*fwidth(red));
    float zoneB=1.-smoothstep(-goldAA,goldAA,gold);
    float zoneA=1.-smoothstep(-redAA,redAA,red);
    vec3 dye=mix(diffuseColor.rgb,dmtZoneB,zoneB);
    dye=mix(dye,vec3(.518,.032,.028),zoneA);
    float seam=min(min(abs(gold),abs(red)),abs(edge-.022));
    float hemPixel=fwidth(edge);
    float pixel=seam==abs(red)?redAA/.7:(seam==abs(gold)?goldAA/.7:hemPixel);
    float piping=dmtLine(seam,.0025,pixel);
    float thread=dmtStitch(seam-.009,cut.x+cut.y);
    float pressure=exp(-joint*38.);
    float crease=dmtLine(seam,.0069,pixel+.011);
    // Work the high-contact middle of the target a little smoother.
    float polish=exp(-2.8*cut.y*cut.y-.87*(cut.x-2.)*(cut.x-2.));
    ${landingRelief}
    diffuseColor.rgb=dye*(1.-.16*pressure-.16*piping-.088*crease+.029*dull-.036*polish);
    diffuseColor.rgb+=vec3(.181,.165,.142)*thread;
  `)
}

// The 6 mm tapes are spaced every 20 mm. Integrating their coverage in
// material space keeps the openings clear with no dark transparent texels
// in the mip chain. Each axis can resolve independently in the side camera.
const loom=/* glsl */`
  vec2 dmtIntegral(vec2 t,vec2 width){
    return floor(t)*width+min(fract(t),width);
  }
  vec2 dmtCoverage(vec2 t,vec2 width,vec2 pixel){
    vec2 q=t-.5+width*.5;
    vec2 area=(dmtIntegral(q+.5*pixel,width)-dmtIntegral(q-.5*pixel,width))/pixel;
    return mix(clamp(area,0.,1.),width,smoothstep(vec2(.38),vec2(.68),pixel));
  }
`
function webbing(mesh,bumpMap){
  const m=mesh.material
  m.map?.dispose()
  m.map=null
  m.bumpMap=bumpMap
  m.roughness=.85
  m.customProgramCacheKey=()=>'film-dmt-open-nylon'
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <bumpmap_pars_fragment>','#include <bumpmap_pars_fragment>\n'+stitching+loom)
      .replace('#include <normal_fragment_maps>',/* glsl */`{
        vec2 p=vBumpMapUv*vec2(${fabricLength},${bedWidth});
        vec2 margin=min(p,vec2(${fabricLength},${bedWidth})-p);
        vec2 pixel=max(fwidth(p),vec2(.00001));
        vec2 reg=texture2D(bumpMap,p*.81).ba-.5;
        vec3 view=normalize(vViewPosition);
        float eye=dot(view,normal);
        // Project the narrow side of each tape into the sightline. At
        // low angles it occludes part of the floor between the strands.
        vec2 lateral=abs(((view-eye*normal)*mat3(viewMatrix)).xz);
        vec2 width=vec2(.30)+reg*.029+min(vec2(.23),.053*lateral/max(.12,abs(eye)));
        float s=p.x-${hem};
        float spacing=${bedLength/49};
        float anchor=spacing*(fract(s/spacing)-.5);
        float gather=exp(-29.*margin.y)*(1.-smoothstep(.009,.026,abs(anchor)));
        vec2 grid=p*50.+reg*.086;
        grid.x+=4.5*gather*anchor;
        vec2 ribbon=dmtCoverage(grid,width,pixel*50.);
        float cover=ribbon.x+ribbon.y-ribbon.x*ribbon.y;
        // Each crossing lifts one tape slightly and shades the other.
        vec2 detail=1.-smoothstep(vec2(.002),vec2(.010),pixel);
        vec2 q=fract(grid)-.5;
        vec2 crown=1.-min(vec2(1.),abs(q)*2./width);
        float order=cos(3.141593*(grid.x-.5))*cos(3.141593*(grid.y-.5))*faceDirection;
        float crossing=detail.x*detail.y*order;
        vec2 top=ribbon*(1.-ribbon.yx*(.5+vec2(-.5,.5)*crossing));
        vec2 weight=top/max(.0001,cover);
        float ridge=dot(weight*detail,crown);
        float sheen=dot(weight,reg)*.13+.11*ridge-.14*ribbon.x*ribbon.y;
        float endMark=1.-smoothstep(${hem+endBand}-pixel.x*.6,${hem+endBand}+pixel.x*.6,margin.x);
        float penalty=dmtLine(s-${(penaltyStart+penaltyEnd)/2},${(penaltyEnd-penaltyStart)/2},pixel.x);
        float lane=dmtLine(margin.y-.10,.03,pixel.y);
        float mark=max(lane,max(endMark,penalty));
        float binding=min(margin.x-${hem},margin.y-.015);
        float aa=max(.0001,.58*fwidth(binding));
        float trim=1.-smoothstep(-aa,aa,binding);
        float hemThread=dmtStitch(binding+.005,p.x+p.y);
        vec3 nylon=mix(vec3(.89,.865,.82),vec3(.63,.032,.024),mark);
        nylon*=1.+sheen-.065*exp(-abs(s-1.83)*1.91-abs(p.y-.46)*6.);
        float tack=dmtLine(anchor,.009,pixel.x)*dmtLine(margin.y-.007,.003,pixel.y);
        tack*=1.-smoothstep(.01,.026,pixel.x);
        vec3 cuff=vec3(.79,.768,.711)*(1.-.09*gather-.23*tack)-.27*hemThread;
        nylon=mix(nylon,cuff,trim);
        diffuseColor.rgb*=nylon*(1.-.25*exp(-13.*margin.y));
        diffuseColor.a*=mix(cover,1.,trim);
        float arch=.00063*crossing*(weight.x-weight.y)+.0005*ridge;
        #ifdef TRAMPED_HALL
          normal=perturbNormalArb(-vViewPosition,normal,coverSlope(vViewPosition,arch),faceDirection);
        #endif
      }`)
  }
  m.needsUpdate=true
}

// All of the sewn pieces on one object share a draw, including the darker
// tape, reinforced ends and handles. Keep a separate chart for each piece.
function clothBatch(){
  const positions=[],uv=[],colors=[],tailoring=[],indices=[]
  function grid(us,vs,sample,reverse=false){
    const start=positions.length/3,n=us.length
    for(const v of vs)for(const u of us){
      const [p,c,k,s,t,d,kind=0]=sample(u,v)
      positions.push(...p)
      colors.push(c.r*k,c.g*k,c.b*k)
      uv.push(s,t)
      tailoring.push(d,kind)
    }
    for(let j=1;j<vs.length;j++)for(let i=1;i<n;i++){
      const a=start+(j-1)*n+i-1,b=a+1,c=a+n,d=c+1
      if(reverse)indices.push(a,b,c,b,d,c)
      else indices.push(a,c,b,b,c,d)
    }
  }
  function geometry(){
    const g=new T.BufferGeometry()
    g.setIndex(indices)
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.setAttribute('tailoring',new T.Float32BufferAttribute(tailoring,2))
    g.computeVertexNormals()
    return g
  }
  return {grid,geometry}
}

function steps(length,count,offset=0){
  return Array.from({length:count+1},(_,i)=>offset+length*i/count)
}
// Spend most of the samples where the cover turns over the foam.
function stations(length,gap){
  const edge=[0,.002,.007,.015,.026].filter(x=>x<.44*length)
  const last=edge.at(-1),span=length-2*last
  return [...edge.slice(0,-1),...steps(span,Math.ceil(span/gap),last),...edge.slice(0,-1).reverse().map(x=>length-x)]
}
function perimeter(xs,zs){
  const w=xs.at(-1),d=zs.at(-1)
  return [...xs.slice(0,-1).map(x=>[x,0,x]),
          ...zs.slice(0,-1).map(z=>[w,z,w+z]),
          ...xs.slice(1).reverse().map(x=>[x,d,2*w+d-x]),
          ...zs.slice().reverse().map(z=>[0,z,2*w+2*d-z])]
}
function rounded(x,z,w,d,r){
  const a=max(0,r-min(x,w-x)),b=max(0,r-min(z,d-z))
  if(!a||!b)return [x,z]
  const t=1-max(a,b)/hypot(a,b)
  return [x+(x<w/2?1:-1)*a*t,z+(z<d/2?1:-1)*b*t]
}

// Profile rows are [height, inset, ambient light]. A corded edge, a narrow
// recess and a rolled return replace the hard intersection with the floor.
function skirt(batch,xs,zs,profile,locate,tint,radius,reverse,seed,kind=1){
  const w=xs.at(-1),d=zs.at(-1),bottom=profile[0][0],top=profile.at(-1)[0]
  batch.grid(perimeter(xs,zs),profile,([x,z,s],[y,inset,k])=>{
    const u=(y-bottom)/(top-bottom)
    // The vinyl bows between the welds. Leave the perimeter of the top
    // patch untouched so the two cuts meet right around the corner.
    const fold=sin(18*s+seed+u*4+sin(s*9))+sin(36*s-u+seed)*.57
    const give=inset*(1+u*(1-u)*fold)
    const [a,b]=rounded(x,z,w,d,radius)
    const p=locate(give+a*(1-2*give/w),y,give+b*(1-2*give/d))
    return [p,tint,k*(1+.022*fold),s+seed,y,min(y-bottom,top-y),kind]
  },reverse)
}

function cushion(batch,w,d,h,locate,tint,seed,{reverse=false,rail=false,guard=false}={}){
  const gap=rail?.045:guard?.065:.115
  const xs=stations(w,gap),zs=stations(d,gap)
  const r=min(.022,.24*h,guard?.012:.022),cornerR=min(.031,r*1.72)
  const lift=min(.0018,h*.035)
  batch.grid(xs,zs,(x,z)=>{
    const edge=min(x,z,w-x,d-z)
    const [a,b]=rounded(x,z,w,d,cornerR)
    const roll=r-Math.sqrt(max(0,r*r-max(0,r-edge)**2))
    const lobe=sin(seed+7.3*x+4.9*z)*sin(9*z+2.8*x)+.54*sin(18*x+3*z+seed)
    const press=bell((edge-.015)*256)
    const profile=min(1,edge/r)*(lobe*.58-.52*press)
    const y=h-roll+lift*(guard?min(0,profile):profile)
    return [locate(a,y,b),tint,1+.027*lobe-.10*press,x+seed,z+.41*seed,edge]
  },reverse)
  const lip=h-r
  const profile=rail?[
    [-.015,.005,.54],[-.012,0,.84],[-.009,.0006,.92],[-.007,.0023,.59],
    [.001,.002,.75],[.005,0,.98],[.009,.0017,.78],[lip,0,.99]
  ]:h<.05?[[0,.002,.6],[.002,0,.86],[lip,0,.98]]:guard?[
    [0,.011,.45],[.004,.003,.54],[.012,0,.72],[lip,0,1]
  ]:[
    [0,.019,.36],[.006,.008,.54],[.019,.003,.74],[.024,.006,.62],
    [.028,0,.84],[.033,.002,.9],[.037,.005,.64],[.068,.003,.83],
    [.115,.002,.94],[.145,.004,.86],[.15,0,.95],[.155,.002,.81],[lip,0,1]
  ]
  skirt(batch,xs,zs,profile,locate,tint,cornerR,reverse,seed)
  // The undersides of the inclined and horizontal wings can be seen
  // through the webbing. A darker backing covers the springs above.
  if(rail||guard){
    batch.grid(xs,rail?[.005,.018,d-.018,d-.005]:[.005,d-.005],(x,z)=>{
      const [a,b]=rounded(x,z,w,d,cornerR)
      const y=rail?(min(z,d-z)<.01?-.008:0):.005
      return [locate(a,y,b),tint,.42,x,z,min(z,d-z),1]
    },!reverse)
  }
}

// Short woven ties pinch the cover against the frame over each leg. The
// outer return disappears under the oval tube, above the hinge pin.
function tie(batch,x,side,tape){
  const section=[[.868,.0528],[.877,.0535],[.929,.0534],[.941,.0519],
    [.948,.048],[.9496,.041],[.9496,.008],[.947,-.006],[.94,-.016],[.924,-.021]]
  let length=0
  for(let i=0;i<section.length;i++){
    const [z,y]=section[i]
    if(i)length+=hypot(z-section[i-1][0],y-section[i-1][1])
    section[i].push(length)
  }
  batch.grid([-.026,-.022,0,.022,.026],section,(u,[z,y,s])=>{
    const edge=min(.026-abs(u),s,length-s)
    return [[x+u,railLevel(x+u)+y,side*z],tape,.95-.32*s,u,s,edge,2]
  },side<0)
}

function rails(batch,pad,tape){
  const depth=(frameWidth-bedWidth)/2,inside=bedWidth/2
  const [low,mid,high]=feet.map(f=>f.pivotX)
  for(const side of sides){
    function wing(a,b,cut){
      const length=b-a
      function locate(x,y,z){
        const trim=max(0,1-z/(depth-.145))
        const u=a+x+trim*cut*(cut>0?1-x/length:x/length)
        const distance=min(abs(u-low),abs(u-mid),abs(u-high))
        const pull=bell(distance/.055)*min(1,max(0,(z-depth+.145)/.062))
        const ripple=.00093*sin(10.3*u+side)*sin(16.*u+7*z)*bell((z-depth)/.067)
        return [u,railLevel(u)+.021+y-.0027*pull+ripple,side*(inside+z-.0048*pull)]
      }
      cushion(batch,length,depth,padThickness,locate,pad,a+side*3,{reverse:side<0,rail:true})
    }
    wing(front,corner-.002,.155)
    wing(corner+.002,rear,-.176)
    for(const {pivotX} of feet)tie(batch,pivotX,side,tape)
    // Sewn bridge over the articulating joint, clear of the penalty area.
    cushion(batch,.201,depth,.010,(x,y,z)=>[corner-.006+x,flatHeight+.051+y,side*(inside+z)],
      pad,side,{reverse:side<0})
    cushion(batch,.05,.112,.071,(x,y,z)=>[rear-.05+x,flatHeight-.024+y,side*(frameWidth/2-.112+z)],
      pad,1.5*side,{guard:true,reverse:side<0})
  }
  for(const {x,tilt,center,cover} of feet){
    const w=.092,d=center?.086:.103
    const c=cos(tilt),s=sin(tilt),mid=center?d/2:barHeight-abs(s)*w/2-c*d/2
    cushion(batch,w,cover,d,(u,y,z)=>[
      x+(u-w/2)*c-(y-d/2)*s,mid+(u-w/2)*s+(y-d/2)*c,z-cover/2
    ],pad,x,{guard:true})
  }
}

// Textile carry loops project from two sewn tabs. The open space behind
// the handle, the dark return and its small sag are visible from either end.
function handle(batch,x,y,z,side,tape,tab){
  const xs=steps(.208,12,-.104)
  for(const sign of sides){
    batch.grid([-.027,-.023,0,.023,.027],[-.035,-.031,0,.031,.035],(a,b)=>{
      const edge=min(.027-abs(a),.035-abs(b))
      return [[x+.096*sign+a,y+b,z+side*(.001+min(.003,edge))],tab,.8+30*min(.004,edge),a,b,edge,3]
    },side>0)
  }
  // Closed section of the folded 33 mm strap, including the small rolls
  // along its two bound sides.
  const section=[[-.016,0,.62],[-.017,.003,.76],[-.015,.005,.95],[-.010,.005,1],
    [.010,.005,1],[.015,.005,.95],[.017,.003,.83],[.016,0,.72],[-.016,0,.62]]
  batch.grid(xs,section,(a,[b,d,k])=>{
    const bow=bell((a/.079)**3)
    return [[x+a,y+b-.008*bow,z+side*(.0038+d+.022*bow)],tape,k,a,b,.017-abs(b),2]
  },side>0)
}

function landingBase(batch,pad,foam,tape,tab){
  // Three separate foam blocks, no top faces under the moving target.
  // A low, tucked finish leaves clearance even at maximum compression.
  const count=3,length=matLength/count
  for(let i=0;i<count;i++){
    const xs=stations(length-.004,.106),zs=stations(matWidth-.006,.15)
    const place=(x,y,z)=>[mat+i*length+.002+x,y,z-zs.at(-1)/2]
    skirt(batch,xs,zs,[
      [0,.020,.33],[.007,.007,.48],[.021,.003,.68],[.026,.005,.58],
      [.032,.001,.90],[.037,0,.95],[.042,.005,.64],[.058,.002,.88],[.063,.004,.83],
      [.088,.004,.83],[.093,.002,.94],[.161,.003,.96],[.193,.002,.81],[.211,.005,.52],[.229,.005,.6]
    ],place,pad,.021,false,1.4*i,1.35)
    for(const side of sides)for(const u of [.275,1.725]){
      handle(batch,mat+i*length+u,.128,side*(matWidth/2-.003),side,tape,tab)
    }
  }
  for(const side of sides){
    const z=frameWidth/2
    cushion(batch,2,1,.2,(u,y,v)=>[mat-2+u,y,side*(z+v)],foam,side,{reverse:side<0})
    for(const x of [mat-1.64,mat-.36])handle(batch,x,.095,side*(z+1),side,tape,tab)
  }
  cushion(batch,2,matWidth,.2,(u,y,v)=>[mat+matLength+u,y,v-matWidth/2],foam,7)
}

// Follow the existing perimeter vertices, including the two short hem
// intervals on the bed. The landing valance starts at a fixed zip below
// the deepest dent. Its upper welt follows the sheet even at an end impact.
function binding(surface,material,tint,bed){
  const {position:source,uv}=surface.geometry.attributes
  const {width,height,widthSegments:n,heightSegments:m}=surface.geometry.parameters
  const ring=perimeter(steps(n,n),steps(m,m)).map(([i,j])=>{
    const index=j*(n+1)+i
    const dx=i===0?-1:i===n?1:0,dz=j===0?-1:j===m?1:0
    const u=uv.getX(index)*width,v=(1-uv.getY(index))*height
    const s=j===0?u:i===n?width+v:j===m?2*width+height-u:2*(width+height)-v
    return {index,dx,dz,s}
  })
  // Section rows are [outset, rise, light]. Rise is in metres for the
  // narrow selvage, and a fraction of the changing height for the valance.
  const section=bed?[
    [-.003,-.005,.52],[.001,-.004,.68],[.0018,-.001,.86],[.0005,.001,.96],[-.002,.0007,1]
  ]:[
    [.004,0,.62],[.006,.083,.91],[.002,.14,.48],[.003,.18,.62],[.006,.25,.98],
    [.004,.40,.88],[.005,.76,.98],[.007,.93,.93],[.004,1.01,1],[-.001,.995,.94]
  ]
  const b=clothBatch()
  b.grid(ring,section,({s},[out,rise,k])=>{
    const t=bed?rise:rise*.076
    return [[0,0,0],tint,k,s,t,bed?.002:min(t,.076-t),bed?2:1]
  })
  const mesh=new T.Mesh(b.geometry(),material)
  mesh.name=bed?'Woven perimeter binding':'Landing cover welt and zip'
  mesh.receiveShadow=true
  // Bound the whole stroke once. During the run-up the camera can
  // discard these independently of the moving surface.
  const center=bed?new T.Vector3(1.4,.46,0):new T.Vector3(0,-.05,0)
  mesh.geometry.boundingSphere=new T.Sphere(center,.5*hypot(width,height)+(bed?.38:.03))
  surface.add(mesh)
  const {position,normal}=mesh.geometry.attributes
  position.setUsage(T.DynamicDrawUsage)
  normal.setUsage(T.DynamicDrawUsage)
  const base=.211-surface.position.y
  let version=-1
  return ()=>{
    if(version===source.version)return
    version=source.version
    let k=0
    for(const [out,rise] of section)for(const {index,dx,dz} of ring){
      const y=source.getY(index)
      position.setXYZ(k++,source.getX(index)+out*dx,bed?y+rise:base+(y-base)*rise,source.getZ(index)+out*dz)
    }
    position.needsUpdate=true
    refreshNormals(mesh.geometry)
  }
}

function replace(mesh,geometry){
  mesh.geometry.dispose()
  mesh.geometry=geometry
  if(mesh.isInstancedMesh)mesh.boundingBox=mesh.boundingSphere=null
}

// Keep the original unit-cylinder transforms. Wind two open turns at
// either end, where the outline and the transition into the eye are
// visible. The closely spaced middle turns share a cylindrical envelope.
const turns=42
function coil(){
  const p=[],n=[],index=[]
  const pitch=.984/turns
  function wind(y0,y1,segments,rolled){
    const base=p.length/3
    for(let i=0;i<=segments;i++){
      const angle=i*PI/4,x=cos(angle),z=sin(angle)
      for(const side of sides){
        const r=rolled?.96:.91,ny=rolled?side*28:0
        const y=rolled?y0+pitch*i/8+side*.008:side<0?y0:y1
        const k=1/hypot(1,ny)
        p.push(r*x,y,r*z)
        n.push(k*x,k*ny,k*z)
      }
      if(i){
        const a=base+2*i-2
        index.push(a,a+1,a+2,a+1,a+3,a+2)
      }
    }
  }
  const shoulder=.492-1.6*pitch
  wind(-.492,0,16,true)
  wind(-shoulder,shoulder,8,false)
  wind(.492-2*pitch,0,16,true)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(n,3))
  g.setIndex(index)
  return g
}

// Follow the wire around the barrel without a discontinuity in the
// azimuth. Integrate to a duller finish before the turns start to beat.
const winding=/* glsl */`
  float turn=(dmtCoil.y+.492)*(${turns}./.984);
  vec2 radial=normalize(dmtCoil.xz);
  vec2 phase=vec2(cos(turn*6.283185),sin(turn*6.283185));
  float wire=dot(radial,phase);
  float tilt=dot(radial,vec2(-phase.y,phase.x));
  float barrel=1.-smoothstep(.439,.452,abs(dmtCoil.y));
  float fine=1.-smoothstep(.18,.57,fwidth(turn)+.16*length(fwidth(radial)));
  normal=normalize(normal+coilDirection*(1.24*barrel*fine*tilt));
  float groove=barrel*(.21-.21*wire*fine);
  roughnessFactor+=groove*.36;
`

function eyes(){
  // Build the wire at its unloaded aspect ratio before normalizing it.
  const length=railZ-.029-bedWidth/2
  const wire=(path,segments)=>{
    const curve=new T.CatmullRomCurve3(path.map(([x,t,z=0])=>new T.Vector3(x,(t-.5)*length,z)))
    return new T.TubeGeometry(curve,segments,.00255,4).scale(1/.0035,1/length,1/.0035)
  }
  const eye=wire([[.0136,.135],[.003,.113],[0,.077],[-.014,.026],[-.017,.004],
    [0,-.004],[.017,.004],[.014,.026],[0,.077]],10)
  const pin=wire([[.0136,.86],[.001,.89],[0,.968],[0,.994,.004],
    [0,1.005,-.005],[0,.986,-.014],[0,.963,-.010]],8)
  const joined=mergeGeometries([eye,pin])
  eye.dispose()
  pin.dispose()
  return joined
}

function metal(material,pad,coiled=false){
  material.customProgramCacheKey=()=>coiled?'film-dmt-coil':'film-dmt-zinc'
  material.onBeforeCompile=shader=>{
    shader.uniforms.dmtPad={value:pad}
    const varying='varying vec3 dmtStock;\n'+(coiled?'varying vec3 dmtCoil,coilDirection;\n':'')
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      dmtStock=position;
      ${coiled?`
        // The four heavier springs neck down over the common eye.
        float cornerWire=smoothstep(.016,.018,length(instanceMatrix[0].xyz));
        transformed.xz*=1.-.269*cornerWire*smoothstep(.47,.492,abs(position.y));
        dmtCoil=position;
        coilDirection=normalize(mat3(modelViewMatrix)*instanceMatrix[1].xyz);
      `:''}
      #ifdef USE_INSTANCING
        dmtStock=(instanceMatrix*vec4(transformed,1.)).xyz;
      #endif
    `)
    shader.fragmentShader=varying+'uniform vec3 dmtPad;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        float crystal=sin(dot(dmtStock,vec3(38.7,97.4,54.3))+sin(73.*dmtStock.y));
        roughnessFactor+=.029*crystal*(1.-smoothstep(.008,.024,length(fwidth(dmtStock))));
      `)
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+(coiled?winding:''))
      .replace('#include <opaque_fragment>',`
        float level=${flatHeight}+min(0.,dmtStock.x-${corner})*${(flatHeight-railLevel(0))/corner};
        float gap=max(0.,level+.02-dmtStock.y);
        #ifdef TRAMPED_HALL
          vec3 reflected=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          vec3 room=mix(hallLight(reflected,0.),hallLight(reflected,1.),smoothstep(.27,.52,roughnessFactor));
          // Rays from the inner leg and the springs meet the underside
          // of the covering before they can reach the high windows.
          vec2 hit=dmtStock.xz+reflected.xz*gap/max(.04,reflected.y);
          float blur=.022+.32*gap;
          float boundary=max(abs(hit.x-1.45)-1.75,abs(abs(hit.y)-.705)-.245);
          float shade=(1.-smoothstep(-blur,blur,boundary))*smoothstep(.0,.22,reflected.y);
          room=mix(room,.17*dmtPad+.021,.89*shade);
          outgoingLight+=room*EnvironmentBRDF(normal,geometryViewDir,material.specularColor,
            material.specularF90,mix(roughnessFactor,material.roughness,.45));
        #endif
        ${coiled?'outgoingLight*=1.-groove;':''}
        outgoingLight*=1.-.37*exp(-gap*8.);
        outgoingLight*=1.-vec3(.67,.62,.55)*exp(-max(0.,dmtStock.y)*13.);
        #include <opaque_fragment>
      `)
  }
  material.needsUpdate=true
}

// Recessed pivot caps, plate fasteners and cable ferrules. Append them to
// the two existing static runs of metalwork rather than drawing per bolt.
function fasteners(frame,zinc,steel){
  const bright=frame.children.find(o=>!o.isInstancedMesh&&o.material===zinc)
  const dark=frame.children.find(o=>!o.isInstancedMesh&&o.material===steel)
  const a=[bright.geometry],b=[dark.geometry]
  for(const side of sides){
    function disc(list,x,y,z,r,t,count=12){
      const cylinder=new T.CylinderGeometry(r,r,t,count).rotateX(PI/2).translate(x,y,side*z)
      if(count!==6){
        list.push(cylinder)
        return
      }
      // Adjacent faces of a hex nut need distinct normals at the same edge.
      const nut=cylinder.toNonIndexed()
      cylinder.dispose()
      nut.computeVertexNormals()
      list.push(indexed(nut))
    }
    for(const {pivotX:x} of feet){
      const y=railLevel(x)-.055
      disc(a,x,y,.9465,.0117,.0015)
      disc(b,x,y,.948,.0082,.003,6)
      disc(a,x,y,.9496,.0037,.0007)
    }
    for(const x of [corner+.02,corner+.117]){
      disc(a,x,.681,.942,.013,.003)
      disc(b,x,.681,.947,.0077,.006,6)
    }
    for(const [x,l] of [[1.683,.137],[1.998,.13],[2.274,.193]]){
      for(const s of sides){
        const u=x+s*(l/2-.009)
        disc(b,u,.647,railZ+.005,.007,.002)
        disc(a,u,.647,railZ+.008,.0048,.005,6)
      }
    }
    for(const x of [front+.023,rear-.059]){
      const y=railLevel(x)-.012
      disc(b,x,y,railZ-.031,.0185,.015)
      disc(a,x,y,railZ-.040,.0142,.005)
    }
  }
  for(const [mesh,parts] of [[bright,a],[dark,b]]){
    replace(mesh,mergeGeometries(parts))
    for(const g of parts.slice(1))g.dispose()
  }
}

function suspension(frame,pad){
  const springs=frame.getObjectByName('Galvanized springs')
  const hooks=frame.getObjectByName('Spring hooks')
  const cables=frame.getObjectByName('Elastic end cables')
  const zinc=springs.material,steel=hooks.material
  fasteners(frame,zinc,steel)
  zinc.color.set(0xbec3c5)
  zinc.roughness=.32
  zinc.metalness=.83
  steel.color.set(0x8d949b)
  steel.roughness=.39
  steel.metalness=.74
  springs.material=zinc.clone()
  springs.material.side=T.DoubleSide
  metal(springs.material,pad,true)
  metal(zinc,pad)
  metal(steel,pad)
  replace(springs,coil())
  replace(hooks,eyes())
  cables.material.color.set(0xd4ccbb)
  cables.material.roughness=.88
}

function labels(course,frame,material){
  const tag=frame.children.find(o=>o.material?.isMeshBasicMaterial)
  if(!tag?.material.map)return
  const map=tag.material.map
  material.map=map
  for(const mesh of [tag,...course.children.filter(o=>o.material?.map===map)]){
    mesh.removeFromParent()
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
}

// Install after apparatus() and before the venue registers the materials.
// Call the returned function immediately after the normal course update.
// Only the two edge strips need a copy, and only on a changed source frame.
export function dressDouble(group,entry){
  const course=group.getObjectByName('Double Mini course')
  const frame=course.getObjectByName('Double Mini Ultimate')
  const sheet=frame.getObjectByName('Continuous open-ended 6 mm webbing')
  const railsMesh=frame.children.find(o=>o.material?.userData.cover)
  const top=course.children.find(o=>o.material?.userData.cover)
  const pad=color(entry?.pad??0x154d9e),foam=color(entry?.mat??0x20559d)
  const landing=entry?.landing?color(entry.landing):pad
  const tape=pad.clone().multiplyScalar(.76),tab=pad.clone().multiplyScalar(.34)
  const material=railsMesh.material
  material.color.set(0xffffff)
  material.vertexColors=true
  material.bumpMap=emboss()
  material.roughness=.46
  finishCloth(material,'film-dmt-bound-covers',upholstery,true)
  webbing(sheet,material.bumpMap)
  landingSurface(top,landing,entry?.zoneB)
  suspension(frame,pad)
  labels(course,frame,material)

  // Only the old rigid cushion batches are retired. The runway shares
  // one of their materials. Leave it and both contact surfaces intact.
  const retired=new Set()
  for(const mesh of [...course.children]){
    if(!mesh.material?.isMeshStandardMaterial||mesh.material.userData.footContact||mesh.name)continue
    mesh.geometry.computeBoundingBox()
    if(mesh.geometry.boundingBox.min.x<mat-2.01)continue
    mesh.removeFromParent()
    mesh.geometry.dispose()
    retired.add(mesh.material)
  }
  for(const o of course.children)retired.delete(o.material)
  for(const m of retired)m.dispose()
  const wings=clothBatch(),mats=clothBatch()
  rails(wings,pad,tape)
  replace(railsMesh,wings.geometry())
  landingBase(mats,landing,foam,tape,tab)
  const base=new T.Mesh(mats.geometry(),material)
  base.name='Landing blocks and safety mats'
  base.castShadow=base.receiveShadow=true
  course.add(base)
  groundDouble(course)
  const selvage=binding(sheet,material,color(0xe3ded0),true)
  const valance=binding(top,material,landing,false)
  return ()=>{selvage();valance()}
}
