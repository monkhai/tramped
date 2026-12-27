import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {TRAMPOLINE} from './dimensions.js'

const tau=2*Math.PI
const blue=0x0c479a

// The vinyl is pebbled, with the finer grain running along its cut.
function vinyl(){
  const size=256,p=new Uint8Array(4*size*size)
  let seed=32951
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(x+y*size)
    const line=Math.sin(tau*(7*x+41*y)/size)
    const dent=Math.sin(tau*(24*x-19*y)/size+line)
    const h=118+7*line+8*dent+85*(rand()-.5)
    p[i]=p[i+1]=p[i+2]=h;p[i+3]=255
  }
  const grain=new T.DataTexture(p,size,size)
  grain.wrapS=grain.wrapT=T.RepeatWrapping
  grain.repeat.set(3.4,4.6)
  grain.minFilter=T.LinearMipmapLinearFilter
  grain.magFilter=T.LinearFilter
  grain.generateMipmaps=true
  grain.needsUpdate=true
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.79,bumpMap:grain,bumpScale:.00145})
  mat.name='Blue vinyl · twin needle seams'
  mat.customProgramCacheKey=()=> 'tramped-vinyl'
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec3 sew; varying vec3 casing; varying vec2 cutUV;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\ncasing=sew;cutUV=uv;')
    shader.fragmentShader=`
      varying vec3 casing;
      varying vec2 cutUV;
      float stroke(float p,float w){
        float a=max(.00004,.55*fwidth(p));
        float r=max(w,a);
        return w/r*(1.-smoothstep(r-a,r+a,abs(p)));
      }
      float dash(float d){
        float pixels=fwidth(d);
        return mix(.65,smoothstep(-.77,-.13,sin(720.*d)),1.-smoothstep(.0024,.006,pixels));
      }
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float d=max(0.,casing.x-abs(cutUV.x));
        float across=cutUV.y-casing.z;
        float border=min(across,casing.y-across);
        float lip=border-.012;
        float upper=smoothstep(.018,.045,casing.z);
        float groove=stroke(d,.0035)+.65*stroke(d-.008,.001);
        float piping=stroke(lip,.0016)*upper;
        float thread=stroke(d-.0125,.00085)*dash(cutUV.y)+stroke(lip-.0045,.00074)*dash(cutUV.x)*upper;
        thread+=stroke(d-.0195,.00063)*dash(cutUV.y);
        float wear=fract(52.982*fract(dot(floor(cutUV*863.),vec2(.06711,.005837))))-.5;
        float creasePhase=61.*cutUV.x+1.8*sin(21.*cutUV.y)+.6*cos(47.*cutUV.x);
        float wrinkles=(.51*sin(creasePhase)+.28*sin(1.87*creasePhase)+.21*cos(3.15*creasePhase));
        float fabricDust=sin(cutUV.x*39.+1.4*sin(51.*cutUV.y))*.021
                         +sin(cutUV.x*20.+cutUV.y*19.)*.017
                         +wear*.174*(1.-smoothstep(.001,.006,length(fwidth(cutUV))))
                         +wrinkles*(.026+.078*exp(-14.*d));
        float pull=exp(-max(0.,lip)*42.)*upper;
        float stretch=sin(123.*cutUV.x+sin(25.*cutUV.y)+.63*sin(86.*cutUV.x));
        float cushion=1.-.24*(1.-smoothstep(-.028,.054,casing.z));
        cushion+=pull*(.089*stretch-.054)+.028*sin(cutUV.x*12.+.07*sin(cutUV.y*52.));
        vec3 original=diffuseColor.rgb;
        diffuseColor.rgb*=cushion;
        float emboss=.21*stroke(d-.006,.0026)+.19*stroke(lip+.0026,.0016)*upper;
        diffuseColor.rgb*=1.-.64*groove-.37*piping+emboss+fabricDust;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.30,.55),min(1.,thread)*.66);
        if(casing.y==0.)diffuseColor.rgb=original;
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        #ifdef TRAMPED_HALL
        // Tension wrinkles change the direction of the reflected banks.
        // Leave the printed patch smooth and taper away subpixel folds.
        float ripple=.0011*sin(16.*cutUV.x+9.*cutUV.y)+.0027*pull*stretch;
        ripple+=.0026*wrinkles*exp(-7.*d)*(1.-smoothstep(.013,.034,fwidth(cutUV.x)));
        float relief=casing.y>0.?ripple-.0017*groove-.00074*piping:0.;
        normal=perturbNormalArb(-vViewPosition,normal,coverSlope(vViewPosition,relief),faceDirection);
        #endif
      `)
      .replace('#include <opaque_fragment>',`
        float grazing=1.-saturate(dot(normal,normalize(vViewPosition)));
        float polish=stroke(border-.005,.0025)*upper;
        vec3 reflected=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
        float windowGlint=exp(-pow(abs(reflected.y-.58)*5.8,2.));
        float roll=exp(-pow(abs(border-.032)*43.,2.))*upper;
        float pane=.53+.47*cos(13.*cutUV.x+.35*sin(56.*cutUV.y));
        outgoingLight+=vec3(.005,.021,.060)*grazing*grazing+polish*vec3(.052,.096,.177)
          +vec3(.006,.012,.024)*windowGlint+vec3(.021,.047,.093)*roll*pane;
        // Keep the dyed vinyl blue at grazing angles under the bright gym lights.
        if(casing.y>0.)outgoingLight*=vec3(.55,.92,1.);
        #include <opaque_fragment>
      `)
  }
  return mat
}

// The end pieces are single slabs with a straight inner edge and two
// radiused outer corners. Only the long pads fold at the centre.
function endPad(){
  const {length,width,endJoint,endPadTop,padBase}=TRAMPOLINE
  const outer=length/2,extent=width/2-.026,r=.46,bevel=.006
  const shape=new T.Shape()
  shape.moveTo(endJoint+bevel,-extent+bevel)
  shape.lineTo(outer-r,-extent+bevel)
  shape.absarc(outer-r,-extent+r,r-bevel,-Math.PI/2,0)
  shape.lineTo(outer-bevel,extent-r)
  shape.absarc(outer-r,extent-r,r-bevel,0,Math.PI/2)
  shape.lineTo(endJoint+bevel,extent-bevel)
  shape.closePath()
  return new T.ExtrudeGeometry(shape,{
    depth:endPadTop-padBase-2*bevel,bevelSize:bevel,bevelThickness:bevel,bevelSegments:4,curveSegments:16
  }).rotateX(-Math.PI/2).translate(0,padBase+bevel,0)
}

// Section through the 80 mm outside shoulder, tapering to a 30 mm lip
// above the springs. The lower vinyl skirt wraps the outside frame tube.
const cover=.003
const shoulder=TRAMPOLINE.width/2-cover-.125
function sidePad(sleeve){
  const {width,endJoint,sideLip,padBase}=TRAMPOLINE
  const outer=width/2-cover,bevel=.004
  const shape=new T.Shape()
  shape.moveTo(sideLip+bevel,padBase+bevel)
  shape.lineTo(sideLip+bevel,padBase+.030-bevel)
  shape.lineTo(shoulder,padBase+.080-bevel)
  shape.lineTo(outer-.024,padBase+.080-bevel)
  shape.quadraticCurveTo(outer-bevel,padBase+.080-bevel,outer-bevel,padBase+.060)
  shape.lineTo(outer-bevel,-.027)
  shape.lineTo(outer-.012,-.027)
  shape.lineTo(outer-.012,padBase+bevel)
  shape.closePath()
  const half=sleeve?.30:endJoint-.002
  const geometry=new T.ExtrudeGeometry(shape,{
    depth:2*(half-bevel),bevelSize:bevel,bevelThickness:bevel,bevelSegments:4,curveSegments:6
  }).rotateY(-Math.PI/2).translate(half,0,0)
  if(sleeve){
    // A lapped trapezoidal cover bridges the two halves of the pad.
    const p=geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const t=(p.getZ(i)-sideLip)/(outer-sideLip)
      p.setXYZ(i,p.getX(i)*(.60+.40*t),p.getY(i)+cover,p.getZ(i)+cover*(2*t-1))
    }
    geometry.computeVertexNormals()
  }
  return geometry
}

function tint(geometry,hex){
  const color=new T.Color(hex)
  const rgb=new T.BufferAttribute(new Float32Array(geometry.attributes.position.count*3),3)
  for(let i=0;i<rgb.count;i++)rgb.setXYZ(i,color.r,color.g,color.b)
  return geometry.setAttribute('color',rgb)
}

// The yellow Tramped badge faces the bed. Outlines keep the print in
// the same draw call on the web and on Metal without loading a font.
function sleeveLabel(){
  const glyphs=[
    ['0,10 8,10 8,8 5,8 5,0 3,0 3,8 0,8'],
    ['0,0 0,10 6,10 8,8 8,5 6,4 8,0 5.5,0 3.5,4 2,4 2,0','2,6 5.5,6 5.5,8 2,8'],
    ['0,0 2.5,10 5.5,10 8,0 5.6,0 5,2 3,2 2.4,0','3,4 5,4 4,8'],
    ['0,0 0,10 2,10 4,6 6,10 8,10 8,0 6,0 6,6 4,2 2,6 2,0'],
    ['0,0 0,10 6,10 8,8 8,5 6,3 2,3 2,0','2,5 5.5,5 5.5,8 2,8'],
    ['0,0 0,10 8,10 8,8 2,8 2,6 7,6 7,4 2,4 2,2 8,2 8,0'],
    ['0,0 0,10 5.5,10 8,7.5 8,2.5 5.5,0','2,2 5,2 6,3 6,7 5,8 2,8']
  ]
  const letters=glyphs.map(([outline,hole],index)=>{
    const points=path=>path.split(' ').map(pair=>{
      const [x,y]=pair.split(',').map(Number)
      return new T.Vector2((index*9+x+.18*y-32)*.005,(y-5)*.005)
    })
    const shape=new T.Shape(points(outline))
    if(hole)shape.holes.push(new T.Path(points(hole)))
    return shape
  })
  const patch=new T.PlaneGeometry(.36,.093).toNonIndexed()
  const ink=new T.ShapeGeometry(letters).toNonIndexed().translate(0,0,.0006)
  const label=mergeGeometries([tint(patch,0xffbc27),tint(ink,0x0b1935)])
  const positions=label.attributes.position
  label.rotateZ(Math.PI).rotateX(-Math.PI/2)
  const slope=.050/(shoulder-TRAMPOLINE.sideLip)
  for(let i=0;i<positions.count;i++){
    const z=positions.getZ(i)+1.329
    const y=TRAMPOLINE.padTop+.001-slope*(shoulder-z)
    positions.setXYZ(i,positions.getX(i),positions.getY(i)+y,z)
  }
  label.computeVertexNormals()
  label.setAttribute('sew',new T.BufferAttribute(new Float32Array(positions.count*3),3))
  return label
}

// A venue change recolours the vinyl in place. The sleeve label shares
// the draw call, but only stitched panels have a nonzero span.
export function setPadColor(pads,shade=blue){
  const {color,sew}=pads.geometry.attributes
  const ink=new T.Color(shade)
  for(let i=0;i<color.count;i++){
    if(sew.getY(i)>0)color.setXYZ(i,ink.r,ink.g,ink.b)
  }
  color.needsUpdate=true
}

export function createPads(){
  const {width,length,endJoint,sideLip}=TRAMPOLINE
  const parts=[]
  function panel(piece,edge,span,end=false){
    const {position:p,uv}=piece.attributes
    const sew=new T.BufferAttribute(new Float32Array(p.count*3),3)
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      const u=end?z:x,v=end?x-endJoint:z-sideLip
      uv.setXY(i,u,v+y)
      sew.setXYZ(i,edge(v),span,y)
    }
    tint(piece,blue)
    piece.setAttribute('sew',sew)
    parts.push(piece,piece.clone().rotateY(Math.PI))
  }
  const span=width/2-sideLip
  panel(endPad(),()=>width/2-.026,length/2-endJoint,true)
  panel(sidePad(false),()=>endJoint,span)
  panel(sidePad(true),v=>.18+.12*v/span,span)
  const label=sleeveLabel()
  parts.push(label,label.clone().rotateY(Math.PI))
  const pads=new T.Mesh(mergeGeometries(parts),vinyl())
  pads.name='Competition frame pads'
  pads.receiveShadow=pads.castShadow=true
  return pads
}
