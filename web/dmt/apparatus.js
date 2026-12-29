import * as T from 'three'
import {refreshNormals} from '../../pose/normals.js'
import {batch,geometry,satin,decal,V,paint} from './materials.js'
import {bed,clamp,fromBed,end,bedLength,bedWidth,mat,matLength,matHeight,matWidth,runway,trackHeight,smooth} from './course.js'
import {displacement} from './rebound.js'
import {createFrame} from './frame.js'
import {fabricLength,hem,front,rear,railZ,railLevel,frameWidth,feet} from './dimensions.js'

const cols=116,rows=36
// Fit the springs and the three passes of elastic at each open end to the
// deformed edges. An end cable can bow in the middle even when both of its
// outer eyes are unloaded. There are no rigid bars across these openings.
function hardware(root,m){
  const hooks=[]
  for(const side of [-1,1]){
    for(let i=0;i<49;i++){
      const s=bedLength*(i+.5)/49,x=fromBed(s)
      hooks.push({s,x,side,r:.0285/2,pin:new V(x,railLevel(x)-.013,side*(railZ-.029))})
    }
    for(const s of [0,bedLength]){
      const u=s?rear-.08:front+.08
      hooks.push({s,x:fromBed(s),side,r:.039/2,pin:new V(u,railLevel(u)-.013,side*(railZ-.029))})
    }
  }
  function group(name,material,count){
    const mesh=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,8),material,count)
    mesh.name=name
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.receiveShadow=true
    root.add(mesh)
    return mesh
  }
  const wire=group('Spring hooks',m.steel,hooks.length)
  const sleeve=group('Galvanized springs',m.aluminium,hooks.length)
  const cords=group('Elastic end cables',m.cord,2*3*(rows+2))
  const up=new V(0,1,0),dir=new V(),base=new V(),next=new V()
  const transform=new T.Object3D()
  function span(mesh,i,a,b,radius,start=0,stop=1){
    dir.subVectors(b,a)
    const length=dir.length()
    transform.position.copy(a).addScaledVector(dir,(start+stop)/2)
    transform.scale.set(radius,(stop-start)*length,radius)
    transform.quaternion.setFromUnitVectors(up,dir.normalize())
    transform.updateMatrix()
    mesh.setMatrixAt(i,transform.matrix)
  }
  return (g,p)=>{
    for(let i=0;i<hooks.length;i++){
      const {s,x,side,pin,r}=hooks[i]
      const z=side*bedWidth/2,dy=offsetAt(g,s,x,z)
      base.set(x,bed(x)+dy,drawIn(g,z,dy))
      span(wire,i,base,pin,.0035)
      span(sleeve,i,base,pin,r,.135,.86)
    }
    let index=0
    for(const column of [0,cols]){
      const u=column?rear-.059:front+.023,y=railLevel(u)-.012
      for(const strand of [-1,0,1]){
        base.set(u,y,-railZ+.032)
        for(let j=0;j<=rows;j++){
          next.fromBufferAttribute(p,column+(cols+1)*j)
          next.x+=strand*.011
          next.y-=.005+Math.abs(strand)*.002
          span(cords,index++,base,next,.0057)
          base.copy(next)
        }
        next.set(u,y,railZ-.032)
        span(cords,index++,base,next,.0057)
      }
    }
    // The approach starts well outside the bed's view. Let Three cull the
    // whole batch there and refresh its bounds on every deformation.
    for(const mesh of [wire,sleeve,cords]){
      mesh.instanceMatrix.needsUpdate=true
      mesh.boundingSphere=null
    }
  }
}

// Live ticks, fractional pictures and seeks have different layouts. Take
// just the inputs to the two hot loops (soles and sheet) in a common form.
// The height buffer stays read-only and is never copied per vertex.
export function bedProfile({surface,fall=null,ring=0,plant=0,depth=0,flatStroke=false}){
  const grid=surface&&{columns:surface.columns,rows:surface.rows,heights:surface.heights}
  return {surface:grid,fall,ring,plant,depth,flatStroke}
}

// The side springs extend as the webbing sinks. Move each hook with its
// actual seam vertex, including during the first oscillation after lift.
export function drawIn(g,z,offset){
  const edge=2*z/bedWidth
  const pull=g.flatStroke&&g.surface ? .10+.55*edge*edge : .10
  return z*(1-pull*Math.abs(offset))
}
export function offsetAt(g,s,x,z,patch){
  const edge=2*z/bedWidth
  const offset=g.fall?-g.fall.depth*g.fall.terrain.profile(x):
    g.surface?displacement(g.surface,s,z)*(g.ring?Math.min(1,g.ring/.1):1):0
  const taper=g.flatStroke&&g.surface ? .28 : .55
  const raw=offset*(1-taper*edge**4)
  if(!patch)return raw
  // The two socks press one strip of the bed. Blend smoothly back
  // to the independent material points before reaching the side springs.
  const cover=(1-smooth((Math.abs(x-g.plant)-.18)/.32))*(1-smooth((Math.abs(z)-.20)/.25))
  return raw+(patch.level-raw)*patch.strength*cover
}
function sheet(root,m,lighting){
  const updateHardware=hardware(root,m)
  const geom=new T.PlaneGeometry(fabricLength,bedWidth,cols,rows)
  const p=geom.attributes.position
  const colors=new T.Float32BufferAttribute(new Float32Array(p.count*3),3)
  geom.setAttribute('color',colors)
  colors.setUsage(T.DynamicDrawUsage)
  p.setUsage(T.DynamicDrawUsage)
  geom.attributes.normal.setUsage(T.DynamicDrawUsage)
  const cloth=m.webbing
  cloth.vertexColors=true
  cloth.userData.footContact=true
  const obj=geometry(root,geom,cloth,false)
  obj.name='Continuous open-ended 6 mm webbing'
  const n=p.count,S=new Float32Array(n),X=new Float32Array(n),Z=new Float32Array(n)
  for(let i=0;i<n;i++){
    // Keep the 114 scoring intervals and add a hem outside each end marker.
    const column=i%(cols+1)
    S[i]=column===0?-hem:column===cols?bedLength+hem:bedLength*(column-1)/(cols-2)
    geom.attributes.uv.setX(i,(S[i]+hem)/fabricLength)
    X[i]=fromBed(S[i])
    S[i]=clamp(S[i],0,bedLength)
    Z[i]=-p.getY(i)
  }
  let active=true
  return (g,patch)=>{
    const moving=g.phase==='bed'||g.ring>0||!!g.fall
    if(!active&&!moving)return
    active=moving
    const contact=g.phase==='bed',plant=g.fall?.x??g.plant
    const profile=bedProfile(g)
    const occlusion=lighting?0:contact?.29:g.fall?.15:0
    for(let i=0;i<n;i++){
      const s=S[i],z=Z[i],x=X[i]
      const offset=offsetAt(profile,s,clamp(x,0,end),z,patch)
      p.setXYZ(i,x,railLevel(x)+offset,drawIn(profile,z,offset))
      // Keep the trough shading. The live banks resolve the two socks
      // separately, so only the unlit preview needs a plantar spot.
      const shadow=occlusion?occlusion*Math.exp(-32*(x-plant)**2-27*z*z):0
      const light=1-.82*Math.max(0,-offset)-shadow
      colors.setXYZ(i,light,light,light)
    }
    updateHardware(profile,p)
    colors.needsUpdate=p.needsUpdate=true
    geom.boundingSphere=null
    refreshNormals(geom)
  }
}
function matCover(entry){
  return paint(2048,1024,(c,w,h,random)=>{
    c.fillStyle=entry?.pad??'#173d95'
    c.fillRect(0,0,w,h)
    function panel(start,len,width,col){
      const x=start*w/6,y=(3-width)*h/6
      const dx=len*w/6,dy=width*h/3
      c.fillStyle=col
      c.fillRect(x,y,dx,dy)
      c.strokeStyle='#131b3726'
      c.lineWidth=2
      c.strokeRect(x,y,dx,dy)
      c.setLineDash([4,3])
      c.lineWidth=1.8
      c.strokeStyle='#ffffff58'
      c.strokeRect(x+4,y+4,dx-8,dy-8)
      c.setLineDash([])
    }
    panel(0,4,2,'#f3b925')
    panel(.7,2.5,1,'#bd302e')
    for(let i=0;i<200;i++){
      const x=random()*w,y=i%2?h:0,sign=y?-1:1
      const len=10+random()*90
      const g=c.createLinearGradient(x,y,x,y+len*sign)
      g.addColorStop(0,'#00133219')
      g.addColorStop(1,'#00133200')
      c.strokeStyle=g
      c.lineWidth=1+random()*3
      c.beginPath();c.moveTo(x,y);c.lineTo(x+(random()-.5)*50,y+len*sign);c.stroke()
    }
  })
}
function cushions(root,m,entry){
  const {box,flush}=batch(root)
  const cx=mat+matLength/2
  // Leave room for the top cover to compress. A full-height solid
  // underneath it would poke through the printed target on impact.
  box(cx,.118,0,matLength,.236,matWidth,m.blue,.022)
  for(const side of [-1,1]){
    box(cx,.253,1.484*side,matLength,.084,.032,m.blue,.013)
    box(cx+2.984*side,.253,0,.032,.084,2.965,m.blue,.013)
  }
  const cover=new T.PlaneGeometry(5.988,2.988,160,80).rotateX(-Math.PI/2)
  const pos=cover.attributes.position
  const top=geometry(root,cover,satin(0xffffff,{map:matCover(entry),roughness:.61,bumpMap:m.bumpMap,bumpScale:.003}),false)
  top.material.userData.footContact=true
  top.material.userData.cover=true
  top.material.onBeforeCompile=shader=>{
    // Shallow diagonal folds pull away from the welded edges of the
    // cover and the joints of the three foam blocks. The height field
    // follows the UVs as the mat compresses beneath the gymnast.
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      #ifdef TRAMPED_HALL
        vec2 p=vMapUv*vec2(6.,3.);
        float joint=abs(fract(.5*p.x+.5)-.5)*2.;
        float hem=min(p.y,3.-p.y);
        float edge=min(hem,joint);
        float s=hem<joint?p.x:p.y;
        float angle=39.*s+2.1*sin(17.*s)+edge*18.+.9*sin(27.*edge+6.*s);
        float fine=1.-smoothstep(.36,2.8,fwidth(angle));
        float wrinkle=(sin(angle)+.42*sin(1.82*angle))*exp(-edge*6.)*fine;
        float fold=wrinkle*.0028-.005*exp(-joint*38.)+.0024*sin(7.*p.x+4.*p.y);
        fold+=.0017*sin(13.*p.y+3.*sin(3.*p.x)+.65*sin(21.*p.x));
        normal=perturbNormalArb(-vViewPosition,normal,coverSlope(vViewPosition,fold),faceDirection);
        diffuseColor.rgb*=1.-.14*exp(-edge*36.)+.044*wrinkle;
      #endif
    `)
  }
  top.position.set(cx,matHeight,0)
  // The two side mats on Eurotramp's competition plan extend 2 m
  // back from the landing mat, leaving the inclined wing clear.
  for(const side of [-1,1]){
    const z=side*(frameWidth/2+.5)
    box(mat-1,.1,z,2,.2,1,m.foam,.023)
    for(const dz of [-.48,.48]){
      box(mat-1,.193,z+dz,1.954,.012,.012,m.tape,.005)
      box(mat-1,.2,z+dz*.96,1.926,.002,.003,m.seam)
    }
    for(const x of [mat-.034,mat-1.966])box(x,.2,z,.004,.002,.93,m.seam)
    for(const x of [mat-1.64,mat-.36]){
      box(x,.1,z+.502*side,.19,.035,.018,m.navy,.006)
      box(x,.1,z+.506*side,.16,.018,.019,m.tape,.005)
    }
  }
  box(mat+7,.1,0,2,.2,3,m.foam,.028)
  for(const z of [-1.5,1.5]){
    box(cx,.256,z,5.96,.009,.009,m.tape,.004)
    box(cx,.041,z,5.97,.011,.011,m.navy,.004)
    for(const x of [mat+.28,mat+1.74,mat+2.26,mat+3.74,mat+4.26,mat+5.72]){
      box(x,.13,z,.198,.047,.026,m.navy,.006)
      box(x,.132,z,.175,.023,.031,m.tape,.005)
    }
  }
  for(const x of [mat+1.09,mat+4.96])decal(root,m.label,.315,.07,x,.148,1.502,0)
  flush()
  pos.setUsage(T.DynamicDrawUsage)
  cover.attributes.normal.setUsage(T.DynamicDrawUsage)
  let dented=true
  const base=new Float32Array(pos.count)
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i)
    const edge=Math.min(3-Math.abs(x),1.5-Math.abs(z))
    base[i]=.0018*Math.sin(x*9+z*3)*Math.sin(z*17+x*5)-.012*Math.exp(-edge*30)
  }
  return g=>{
    const active=g.matDent>0||!!g.fall&&g.fall.x>mat
    if(!active&&!dented)return
    dented=active
    const x=(g.fall?.x??g.matX)-cx
    const depression=g.fall?.028:g.matDent||0
    for(let i=0;i<pos.count;i++){
      const dx=pos.getX(i)-x,z=pos.getZ(i)
      pos.setY(i,base[i]-(active?depression*Math.exp(-15*(dx*dx+z*z)):0))
    }
    pos.needsUpdate=true
    cover.boundingSphere=null
    refreshNormals(cover)
  }
}
function track(root,m,window,entry,lighting){
  const lane=paint(4096,288,(c,w,h,r)=>{
    c.fillStyle=entry?.runway??'#235095'
    c.fillRect(0,0,w,h)
    const meter=w/runway
    const a=w+window.early*meter,b=w+window.late*meter
    c.fillStyle='#259485'
    c.fillRect(a,0,b-a,h)
    for(const x of [a,b]){
      c.fillStyle='#a9f9d6'
      c.fillRect(x-3,0,6,h)
    }
    for(const y of [12,h-17]){
      c.fillStyle='#f3f7fdab';c.fillRect(0,y,w,4)
    }
    for(let i=1;i<20;i++){
      const x=w-i*meter
      c.fillStyle=entry?'#103357a3':'#e0e8faad'
      c.fillRect(x,16,3,i%5?15:34)
      c.fillRect(x,h-(i%5?31:50),3,i%5?15:34)
      if(i%5===0){
        c.font='italic 800 43px Arial'
        c.fillText(i+' M',x+12,h-35)
      }
    }
    for(let j=0;j<45000;j++){
      c.fillStyle=r()>.5?'#00000016':'#ffffff19'
      c.fillRect(r()*w,r()*h,1+r()*2,1)
    }
  })
  const {box,flush}=batch(root)
  box(-runway/2,.012,0,runway,trackHeight-.001,1,m.navy,.01)
  flush()
  // The desktop renderer interpolates the runner's soft shadow across
  // this grid. The lane surface stays exactly at trackHeight.
  const strip=geometry(root,new T.PlaneGeometry(runway,.995,lighting?240:1,lighting?12:1).rotateX(-Math.PI/2)
    .translate(-runway/2,trackHeight,0),satin(0xffffff,{map:lane,roughness:.96}),false)
  strip.material.userData.footContact=true
}
// Bake the soft floor contact for the frame and mats into a single decal.
// The moving gymnast and the landing cover still use the live shadow map.
function floorShadow(root){
  const map=paint(1200,450,(c,w,h)=>{
    // Offset the shapes outside the canvas so only their soft shadows land on it.
    c.shadowOffsetX=w
    c.scale(100,100)
    c.translate(1-w/100,h/200)
    function block(x,z,length,width,blur,alpha){
      c.shadowBlur=blur
      c.shadowColor='#110d23'
      c.globalAlpha=alpha
      c.fillStyle='#110d23'
      c.fillRect(x-length/2,z-width/2,length,width)
    }
    block(1.39,0,2.78,1.39,51,.13)
    for(const {x,z} of feet){
      block(x,0,.18,2*z,15,.22)
      for(const s of [-1,1])block(x,s*z,.14,.082,4,.56)
    }
    for(const s of [-1,1])block(mat-1,s*(frameWidth/2+.5),2,1,14,.48)
    block(mat+matLength/2+1,0,matLength+2,matWidth,16,.4)
  })
  decal(root,map,12,4.5,5,.001,0).renderOrder=-1
}

export function doubleMini(scene,m,lighting){
  const root=new T.Group()
  root.name='Double Mini Ultimate'
  scene.add(root)
  createFrame(root,m)
  return sheet(root,m,lighting)
}

export function apparatus(scene,m,window,entry,lighting){
  const root=new T.Group()
  root.name='Double Mini course'
  scene.add(root)
  const updateWebbing=doubleMini(root,m,lighting)
  floorShadow(root)
  track(root,m,window,entry,lighting)
  const updateMat=cushions(root,m,entry)
  return (g,patch)=>{updateWebbing(g,patch);updateMat(g)}
}
