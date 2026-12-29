import * as T from 'three'
import {eventLights,gymLights} from './banks.js'
import {barHeight,bedWidth,corner,end,flatHeight,incline,mat,matHeight,matLength,matWidth,runway,trackHeight} from '../dmt/course.js'
import {feet,frameWidth,front,hem,padThickness,railLevel,railZ,rear} from '../dmt/dimensions.js'

// Both halls have an unlit floor. Keep all stationary contact in the
// course's one decal, independent of the small moving shadow camera.
const gym=[gymLights.key.cast,gymLights.rim.cast]
const championship=[eventLights.key.cast,eventLights.rim.cast]
const sides=[-1,1],lip=frameWidth/2,half=matWidth/2,tail=mat+matLength+2
const blocks=[
  [mat,mat+matLength,-half,half,matHeight],
  [mat+matLength,tail,-half,half,.2],
  [mat-2,mat,-lip-1,-lip,.2],
  [mat-2,mat,lip,lip+1,.2]
]
const x0=-1.2,x1=11.6,zMax=2.8,scale=110
const ink='#020919'

// The moving shadow camera picks up the key only. The second bank and
// indirect light under the wings stay visible on both raised safety mats
// and on the moving cover. Use the actual receiver height on compression.
function shelter(i){
  const rise=Math.tan(incline)
  return `{
    vec3 light=directionalLights[${i}].direction*mat3(viewMatrix);
    vec2 slope=light.xz/max(.05,light.y);
    // Follow the light back to the lower of the two rail planes. The
    // near end of a safety mat can still sit under the sloping wing.
    float onRamp=(${railLevel(0)+.021+padThickness}-y+${rise}*dmtPanel.x)/(1.-${rise}*slope.x);
    float height=min(${flatHeight+.021+padThickness}-y,onRamp);
    vec2 p=dmtPanel.xz+height*slope;
    float spread=.028+.36*height;
    float endCut=max(${front}-p.x,p.x-${rear});
    float frame=1.-smoothstep(-spread,spread,max(endCut,abs(p.y)-${lip}));
    float web=1.-smoothstep(-spread,spread,abs(p.y)-${bedWidth/2});
    dmtOcclusion+=frame*(1.-.54*web)*${i?.244:.105};
  }`
}
export const coverContact=/* glsl */`
  {
    float y=max(0.,dmtPanel.y);
    // The floor hides much of the room from the lowest rolled seams.
    // Attenuate the hall reflection as well as the diffuse component.
    gl_FragColor.rgb*=1.-vec3(.68,.65,.59)*exp(-y*24.);
    if(y<.34&&dmtPanel.x>${mat-2.03}&&dmtPanel.x<4.3){
      float dmtOcclusion=0.;
      #if NUM_DIR_LIGHTS > 1
        ${shelter(0)}
        ${shelter(1)}
      #endif
      float joint=exp(-23.*abs(dmtPanel.x-${mat}));
      float overlap=1.-smoothstep(1.45,1.62,abs(dmtPanel.z));
      dmtOcclusion+=.43*joint*overlap*(1.-smoothstep(.201,.269,y));
      gl_FragColor.rgb*=1.-dmtOcclusion;
    }
  }
`

function bake(canvas,banks){
  canvas.width=Math.round((x1-x0)*scale)
  canvas.height=Math.round(2*zMax*scale)
  const c=canvas.getContext('2d')
  // Offset the source outside the image. Only its blurred projection
  // remains. Unite silhouettes before blurring so joins don't go black.
  c.shadowOffsetX=canvas.width
  c.scale(scale,scale)
  c.translate(-x0-canvas.width/scale,zMax)
  c.shadowColor=ink
  c.fillStyle=c.strokeStyle=ink
  c.lineCap=c.lineJoin='round'
  function layer(sigma,opacity,draw,width=0){
    c.shadowBlur=2*scale*sigma
    c.globalAlpha=opacity
    c.beginPath()
    draw()
    if(width){
      c.lineWidth=width
      c.stroke()
    }else c.fill()
  }
  function contour(points){
    c.moveTo(...points[0])
    for(let i=1;i<points.length;i++)c.lineTo(...points[i])
    c.closePath()
  }
  // Silhouette of the whole box, including its upright sides between
  // the foot and the offset top. The two throws occupy opposite quadrants.
  function box(a,b,u,v,h,bank){
    const x=h*bank.dx,z=h*bank.dz
    if(x<0)contour([[a+x,u+z],[b+x,u+z],[b,u],[b,v],[a,v],[a+x,v+z]])
    else contour([[a,u],[b,u],[b+x,u+z],[b+x,v+z],[a+x,v+z],[a,v]])
  }
  function foam(extra){
    for(const [a,b,u,v] of blocks)c.rect(a-extra,u-extra,b-a+2*extra,v-u+2*extra)
  }
  function shoes(extra){
    for(const {x,z,center} of feet)for(const side of sides){
      const w=(center?.105:.152)+2*extra,d=(center?.09:.075)+2*extra
      c.rect(x-w/2,side*z-d/2,w,d)
    }
  }
  function lowBars(extra){
    for(const {x,z,center} of feet){
      const reach=z+(center?0:.044)
      c.rect(x-.038-extra,-reach,.076+2*extra,2*reach)
    }
  }
  // Contact is very narrow under the pressed rubber and wider under
  // the returns of the fabric. Keep the floor visible through the gaps.
  layer(.155,.16,()=>foam(0))
  layer(.048,.32,()=>foam(0))
  layer(.012,.64,()=>foam(.004))
  layer(.065,.28,()=>lowBars(.018))
  layer(.019,.31,()=>lowBars(-.004))
  layer(.038,.37,()=>shoes(.005))
  layer(.006,.77,()=>shoes(.005))
  layer(.285,.16,()=>c.rect(front+.09,-lip+.06,rear-front-.18,2*lip-.12))

  for(const bank of banks){
    const {dx,dz,weight}=bank
    const project=(x,y,z)=>[x+dx*y,z+dz*y]
    layer(.075,weight,()=>{
      for(const block of blocks)box(...block,bank)
    })
    // Inclined wing and flat rail meet at the hinge. Keep the two
    // diagonal cutbacks and let about half the light through the webbing.
    layer(.149,weight,()=>{
      for(const side of sides){
        const rail=(x,z)=>project(x,railLevel(x)+.021+padThickness,z*side)
        contour([rail(front,lip),rail(corner,lip),rail(rear,lip),rail(rear,lip-.145),
          rail(rear-.176,bedWidth/2),rail(corner,bedWidth/2),rail(front+.155,bedWidth/2),rail(front,lip-.145)])
      }
    })
    layer(.171,.54*weight,()=>{
      const edge=(x,sign)=>project(x,railLevel(x),sign*bedWidth/2)
      contour([edge(-hem,-1),edge(corner,-1),edge(end+hem,-1),
        edge(end+hem,1),edge(corner,1),edge(-hem,1)])
    })
    layer(.024,weight,()=>{
      for(const {x,cover,center} of feet)box(x-.046,x+.046,-cover/2,cover/2,center?.086:barHeight,bank)
    })
    layer(.011,weight,()=>{
      for(const {x,z,center} of feet)if(!center){
        c.moveTo(...project(x,.035,-z-.045))
        c.lineTo(...project(x,.035,z+.045))
      }
    },.038)
    // The lower braces sit below the covered rails. Their two elbows
    // continue beyond the shelter of the rail under oblique lighting.
    layer(.084,weight,()=>{
      for(const side of sides){
        const z=side*railZ
        c.moveTo(...project(corner+.20,.599,z))
        c.lineTo(...project(2.67,.599,z))
        c.lineTo(...project(rear-.12,.677,z))
      }
    },.035)
    // Reconstruct the bends from the same pivots and tube radii as
    // dmt/frame.js. The projected line softens as it rises off the carpet.
    for(const [start,stop,sigma] of [[0,3,.019],[3,7,.042],[7,12,.095]]){
      layer(sigma,weight,()=>{
        for(const {x,z,pivotX,center} of feet)for(const side of sides){
          const y=center?.04:.078,turn=z-(center?.092:.162)
          const rise=railLevel(pivotX)-.055-y
          if(!start)c.moveTo(...project(x,y,0))
          for(let i=start;i<=stop;i++){
            const a=i*Math.PI/24,t=1-Math.cos(a)
            const p=project(x+(pivotX-x)*t,y+rise*t,side*(turn+(.859-turn)*Math.sin(a)))
            if(start&&i===start)c.moveTo(...p)
            else c.lineTo(...p)
          }
        }
      },.061)
    }
  }
  // One solid texel for the thin runway strips, inside the part of the
  // texture omitted under the main block. No second texture or material.
  c.setTransform(1,0,0,1,0,0)
  c.shadowColor='transparent'
  c.globalAlpha=1
  c.fillRect(canvas.width/2-8,canvas.height/2-8,16,16)
}

function receivers(banks){
  const position=[],uv=[],color=[],index=[]
  function grid(xs,zs,y,alpha,run=false){
    const start=position.length/3
    for(const z of zs)for(const x of xs){
      position.push(x,y,z)
      color.push(1,1,1,run?laneShadow(x,z):alpha)
      if(run)uv.push(.5,.5)
      else uv.push((x-x0)/(x1-x0),.5-z/(2*zMax))
    }
    for(let j=1;j<zs.length;j++)for(let i=1;i<xs.length;i++){
      if(run&&xs[i-1]>=-runway&&xs[i]<=0&&zs[j-1]<0&&zs[j]>0)continue
      const a=start+(j-1)*xs.length+i-1,b=a+1,c=a+xs.length,d=c+1
      index.push(a,c,b,b,c,d)
    }
  }
  // Carry the field over the last metre of the raised approach. Leave
  // out the hidden floor underneath the runway and landing blocks.
  for(const [a,b] of [[-zMax,-.49],[.49,zMax]])grid([x0,0],[a,b],.001,1)
  grid([x0,0],[-.497,.497],trackHeight+.0008,.69)
  grid([0,mat+.045],[-zMax,zMax],.001,1)
  for(const [a,b] of [[-zMax,-half+.045],[half-.045,zMax]]){
    grid([mat+.045,tail-.045],[a,b],.001,1)
  }
  grid([tail-.045,x1],[-zMax,zMax],.001,1)

  // A 25 mm lip needs much finer sampling than a map of a 20 m lane.
  // Sample the contact and the two little cast shadows across its width.
  function laneShadow(x,z){
    const gap=(u,v)=>Math.hypot(Math.max(0,-runway-u,u),Math.max(0,Math.abs(v)-.5))
    const d=gap(x,z)
    let alpha=.38*Math.exp(-94*d)+.15*Math.exp(-34*d)
    for(const {dx,dz,weight} of banks){
      const r=gap(x-trackHeight*dx,z-trackHeight*dz)
      alpha+=weight*.78*Math.exp(-r*r/.00021)
    }
    return Math.min(.78,alpha)
  }
  const edge=[-.01,0,.006,.014,.022,.03,.045,.066,.11,.16]
  const ends=edge.slice(1)
  grid([...ends.map(d=>-runway-d).reverse(),-runway+.085,-.085,...ends],
    [...edge.map(d=>-.5-d).reverse(),...edge.map(d=>.5+d)],.0012,1,true)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,4))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(index)
  return g
}

// Keep the original launch markings and contact shader on the sprung
// strip. Give its bright cut edge a short bevel and a stitched channel.
function bindRunway(course){
  const lane=course.children.find(o=>o.material?.userData.footContact&&!o.material.userData.cover)
  if(!lane)return
  const m=lane.material
  m.color.multiplyScalar(.86)
  m.customProgramCacheKey=()=>'film-dmt-runway'
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      {
        float edge=.995*(.5-abs(vMapUv.y-.5));
        float width=max(.0001,fwidth(edge));
        float channel=clamp(.5+(.0014-abs(edge-.014))/width,0.,min(1.,.0028/width));
        float roll=1.-smoothstep(.0,.012,edge);
        diffuseColor.rgb*=1.-.26*roll-.22*channel;
      }
    `)
  }
  m.needsUpdate=true
}

export function groundDouble(course,entry=course.parent?.getObjectByName('Championship felt')){
  bindRunway(course)
  // Bake before the lights are mounted. The floor is already in the
  // group at this point. Cutout posters have no floor and use gym light.
  const banks=entry?championship:gym
  const shadow=course.children.find(o=>o.renderOrder===-1&&o.material?.isMeshBasicMaterial&&o.material.map?.isCanvasTexture)
  if(!shadow)return
  const m=shadow.material
  bake(m.map.image,banks)
  m.map.needsUpdate=true
  m.vertexColors=true
  m.fog=m.toneMapped=false
  m.needsUpdate=true
  shadow.position.set(0,0,0)
  shadow.geometry.dispose()
  shadow.geometry=receivers(banks)
  shadow.name='Double Mini floor contact'
}
