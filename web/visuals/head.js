import * as T from 'three'
import {attachFace,blankHead} from '../../pose/face.js'
import {hairline} from '../../pose/hair.js'
import {competitionBun,sweptHairline} from './bun.js'
const {smoothstep:s,lerp}=T.MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// Sections of the blank head, in millimetres relative to the neck pivot.
// The front of the first rings turns under the chin while their sides
// run up to the angle of the jaw. All four contours have shared tangents.
const contours=[
  [12,-14,15,12],[22,-30,32,29],[32,-43,42,38],
  [41,-49,53,43],[48,-52,68,46],[55,-53,85,49],
  [62,-54,97,51],[69,-54,104,54],[78,-55,110,58],
  [90,-58,115,62],[104,-64,118,67],[121,-72,120.5,72],
  [141,-82,122,76],[164,-89,122,78],[185,-92,120,79],
  [205,-92,118,78],[222,-88,115,76],[237,-81,109,72],
  [251,-70,101,65],[262,-55,91,55],[271,-36,73,42],
  [277,-9,46,23],[279,16,16,.01]
]
const curve=keys=>new T.CatmullRomCurve3(
  contours.map(row=>new T.Vector3(...keys.map(k=>row[k]))),false,'catmullrom')
function refine(g,female=false){
  const {position:p,color:c}=g.attributes
  const profile=curve([0,1,2]),width=curve([0,3,2])
  const scalp=new T.Color(female?0x68452d:0x34221a),tone=new T.Color(),point=new T.Vector3()
  const around=96,rows=p.count/around-1
  for(let r=0;r<=rows;r++){
    const {x:h,y:back,z:front}=profile.getPoint(r/rows),breadth=width.getPoint(r/rows).y
    const flatten=.189*s(h,46,127)*(1-s(h,177,244))
    for(let j=0;j<around;j++){
      const a=2*Math.PI*j/around,f=Math.cos(a),side=Math.sin(a)
      const w=f*(1+flatten*side*side*s(f,-.11,.54))
      const chin=bell(h-68,25)*s(f,.12,.99)
      const cheek=bell(h-143,34)*s(f,.22,.85)
      const below=bell(h-66,39)
      const x=lerp(back,front,.5+.5*w)+.65*cheek
      const y=h-9*chin+12*below*side*side
      const z=breadth*side*(1+.035*cheek+.051*below*side*side)
      point.set(x*.001,y*.001,z*.001)
      if(female){
        const jaw=bell(h-80,49)
        point.x*=.972-.043*jaw
        point.z*=.953-.107*jaw
        point.y+=.004*chin
      }
      const light=1-.212*bell(h-36,27)-.082*bell(h-203,23)+
        .058*cheek-.075*below*(1-s(f,.17,.81))-.17*bell(h-146,26)*bell(x-10,21)
      tone.setRGB(.705,.342,.17).multiplyScalar(light)
      tone.lerp(scalp,female?s(r/rows-sweptHairline(a),-.01,.005):s(hairline(point),-.004,.006))
      const i=r*around+j
      p.setXYZ(i,point.x,point.y,point.z)
      c.setXYZ(i,tone.r,tone.g,tone.b)
    }
  }
  g.computeVertexNormals()
  g.computeBoundingSphere()
}

// A tilted helix, branching antihelix, concha and lobe. The rear edge
// stands away from the head. The leading edge is buried in the temple.
function ear(sign){
  const points=[],colors=[],indices=[],n=48,rings=27
  for(let i=0;i<=rings;i++)for(let j=0;j<n;j++){
    const r=Math.max(.001,i/rings),a=j*2*Math.PI/n
    const u=Math.cos(a)*r,h=Math.sin(a)*r
    const rim=bell(r-.812,.113)*(1-.79*s(u,.1,.9))*(.34+.66*s(h,-.92,-.27))
    const inner=bell(u+.41-.68*(h+.11)**2,.142)*bell(h-.05,.64)
    const branch=bell(h-.285+.32*u,.089)*bell(u-.1,.39)
    const concha=bell(u-.038,.39)*bell(h+.132,.317)
    const tragus=bell(u-.438,.185)*bell(h+.095,.235)
    const lobe=bell(h+.707,.35)*bell(u,.69)
    const edge=s(r,.83,1)
    const x=.017+.0201*u*(1+.19*h)-.0062*h
    const y=.145+.0327*h
    const z=.081-.021*edge+.0054*rim+.0058*inner+.0044*branch-.0062*concha-
      .0051*u+.0038*lobe+.0044*tragus-.001*bell(h+.41,.15)
    points.push(x,y,z*sign)
    const light=.73+.32*rim+.225*inner+.147*branch-.446*concha+.24*tragus-.215*edge+.153*lobe
    colors.push(.683*light,.288*light,.128*light)
    if(i>0){
      const k=i*n+j,l=i*n+(j+1)%n
      if(sign>0)indices.push(k-n,k,l,l,l-n,k-n)
      else indices.push(k-n,l,k,l,k-n,l-n)
    }
  }
  const g=new T.BufferGeometry()
  g.setIndex(indices)
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.59}))
  m.name='Ear'
  m.castShadow=m.receiveShadow=true
  return m
}

function polishFace(m){
  const {material}=m
  material.roughness=.59
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 headLocal,faceAxis;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n headLocal=position;faceAxis=normal;')
    shader.fragmentShader='varying vec3 headLocal,faceAxis;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        vec3 cells=fract(floor(headLocal*912.)*vec3(.113,.105,.097));
        cells+=dot(cells,cells.yzx+35.21);
        float surface=fract((cells.x+cells.y)*cells.z)-.5;
        float edge=1.-clamp(dot(geometryViewDir,normal),0.,1.);
        float light=pow(max(0.,dot(normal,normalize(vec3(-.52,.54,.69)))),7.);
        #ifdef TRAMPED_HALL
        // The registered portrait already contains the features. The
        // full-body study has a different ear position and hairline.
        float skin=0.;
        surface*=1.-smoothstep(.0008,.0028,length(fwidth(headLocal)));
        #else
        float skin=skinSample(headLocal+vec3(0.,.59,0.),normalize(faceAxis),1.);
        #endif
        outgoingLight*=vec3(1.075,1.049,1.017)*(1.+surface*.026)*exp(clamp(.64*skin,-.08,.08));
        outgoingLight+=vec3(1.,.835,.69)*(.127*edge*edge+.112*light)*vColor.r;
        #include <opaque_fragment>
      `)
  }
}

export function fitHead(neck,female){
  if(female){
    const g=blankHead()
    refine(g,true)
    const face=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true}))
    face.name='Featureless study head'
    face.castShadow=face.receiveShadow=true
    polishFace(face)
    const ears=[ear(1),ear(-1)]
    for(const m of ears)m.geometry.scale(.92,.94,.931).translate(0,.009,0)
    neck.add(face,competitionBun(g),...ears)
    return
  }
  attachFace(neck,refine,{spacing:1.0,body:1.115,volume:.87})
  const hair=neck.children.find(m=>m.name==='Curls')
  hair.material.roughness=.61
  hair.material.bumpScale=.00033
  hair.material.color.setRGB(.76,.69,.61)
  hair.material.onBeforeCompile=shader=>{
    shader.uniforms.portrait={value:hair.material.userData.portrait}
    shader.vertexShader='varying vec3 crown,localCurl;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
        localCurl=position;
        crown=normalMatrix*((position-vec3(.012,.176,0.))*vec3(.83,.715,1.21));`)
    shader.fragmentShader='varying vec3 crown,localCurl; uniform sampler2D portrait;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 H=normalize(vec3(-.49,.64,.69)),root=normalize(crown);
      float key=.5+.5*dot(root,H);
      float u=vMapUv.x,v=vMapUv.y;
      // Several scales of wavy fibres. Integrate the fine streaks away
      // as the gymnast moves away from the camera.
      float a=6.2831853*u+.18*sin(6.2831853*u+5.*v)+.064*sin(31.41593*u-9.*v);
      float span=fwidth(a);
      float broad=sin(a*6.+2.2*sin(a*3.+2.*v))*(1.-smoothstep(.24,.83,span));
      float fine=cos(a*25.+4.*sin(a*3.-v))*(1.-smoothstep(.073,.24,span));
      float spark=cos(a*53.-1.9*sin(a*8.-7.*v))*(1.-smoothstep(.033,.108,span));
      float grain=(texture2D(map,vMapUv).r-.895)*2.4;
      float wave=.27*broad+.257*fine+.191*spark+.75*grain;
      // The narrow glint runs across each lock. The soft reflection
      // responds to the dome of the head and falls off at the temples.
      vec3 dir=dFdx(vViewPosition)*dFdy(u)-dFdy(vViewPosition)*dFdx(u);
      float parallel=dot(dir,H)*inversesqrt(max(1.e-20,dot(dir,dir)));
      float sheen=pow(max(0.,dot(normal,H)),3.5);
      float streak=exp(-parallel*parallel*10.)*smoothstep(.26,.89,normal.z);
      float cover=smoothstep(-.14,.7,dot(normal,root));
      float gloss=(.137*sheen+.041*streak+.092*sheen*streak)*(.22+.78*key);
      #ifdef TRAMPED_HALL
      // Integrate the curved fibres across each pixel and diffuse
      // specular streaks across the individual brown strands.
      // Project a small sample of the portrait curls onto the clumps.
      // Mirror it across tile boundaries in the head's own coordinates.
      vec2 card=vec2(localCurl.x+.72*localCurl.z,localCurl.y-.41*localCurl.z);
      vec2 patchUV=abs(fract(5.8*card+.17)*2.-1.);
      vec2 at=(vec2(1118.,103.)+patchUV*242.)/vec2(1774.,887.);
      float sampleLight=texture2D(portrait,at).r;
      float detail=clamp(sqrt(sampleLight)*5.9,.29,1.9);
      wave=.13*broad+.195*fine+.099*spark+.66*grain;
      gloss*=.31*detail;
      outgoingLight*=vec3(.81,.70,.65)*detail;
      #endif
      outgoingLight*=vec3(.753,.637,.579)*(.49+.53*key+.247*cover)*max(.28,1.+wave);
      outgoingLight+=vec3(1.,.82,.67)*(.009*key*key*cover+gloss*max(.0,.91+1.49*wave));
      #include <opaque_fragment>
    `)
  }
  const face=neck.children.find(m=>m.name==='Featureless study head')
  polishFace(face)
  neck.add(ear(1),ear(-1))
}
