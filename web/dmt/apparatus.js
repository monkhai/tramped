import * as T from 'three'
import {batch,geometry,satin,decal,V,weave,paint} from './materials.js'
import {barHeight,bed,corner,clamp,fromBed,bedLength,bedWidth,flatHeight,incline,mat,matLength,matHeight,matWidth,runway,trackHeight,smooth} from './course.js'
import {displacement} from './rebound.js'

function frame(root,m){
  const {box,rod,tube,add,flush}=batch(root)
  const left=corner-1.46,right=left+3.5
  const level=x=>flatHeight+Math.min(0,x-corner)*Math.tan(incline)
  const beams=[[left,corner,incline],[corner,right,0]]
  const feet=[.08,1.19,2.58]
  for(const side of [-1,1]){
    const z=.919*side
    for(const [a,b,angle] of beams){
      const len=(b-a)/Math.cos(angle)
      const x=(a+b)*.5,y=level(x)
      // There is NO raised crossbar on either end. Only the rails carry
      // the side pads, with a narrow lapped cap at the folding joint.
      rod(new V(a,level(a)-.031,z),new V(b,level(b)-.031,z),.027,m.aluminium,16)
      rod(new V(a+.01,level(a)-.035,.68*side),new V(b-.01,level(b)-.035,.68*side),.017,m.steel)
      box(x,y+.026,.704*side,len+.012,.054,.5,m.blue,.017,angle)
      for(const edge of [.465,.946]){
        box(x,y+.033,side*edge,len-.015,.006,.009,m.tape,.002,angle)
        box(x,y+.005,side*edge,len-.01,.009,.009,m.navy,.002,angle)
      }
      for(const end of [-1,1]){
        const u=x+end*(b-a)*.47
        box(u,level(u)+.054,.704*side,.005,.002,.46,m.tape,0,angle)
      }
    }
    box(corner,.719,.704*side,.2,.078,.504,m.tape,.012,.10)
    box(corner,.744,.704*side,.14,.025,.507,m.blue,.011,.10)
    box(corner,.65,z,.22,.05,.06,m.steel,.012)
    for(const x of [corner-.071,corner+.071]){
      rod(new V(x,.651,z),new V(x,.651,side*.977),.015,m.aluminium)
    }
    const badge=decal(root,m.label,.31,.066,2.34,.754,.68*side)
    if(side===-1)badge.rotation.y=Math.PI
    for(let i=0;i<feet.length;i++){
      const x=feet[i],s=i===2?-1:1,pivot=x+.29*s
      const y=level(pivot)-.071
      const v=(dx,h,d)=>new V(x+dx*s,h,d*side)
      // Continuous bent galvanised legs with a pivot sleeve and fixing pin.
      tube([v(.29,y,.88),v(.166,y-.128,.855),v(.025,.137,.778),
        v(0,.086,.692),v(0,.067,.53),v(0,.067,.016)],.028,m.aluminium,25,12)
      rod(v(.29,y,.73),v(.29,y,.946),.034,m.steel)
      rod(v(.29,y,.93),v(.29,y,.961),.024,m.aluminium)
      rod(v(.29,y,.96),v(.29,y,.968),.012,m.rubber,6)
      box(pivot,y+.019,z,.093,.061,.025,m.steel,.008)
      box(x,.018,.692*side,.21,.03,.12,m.rubber,.009)
      box(x,.034,.692*side,.175,.015,.112,m.aluminium,.005)
      for(const e of [-1,1])rod(v(e*.064,.041,.69),v(e*.064,.05,.69),.012,m.steel,6)
      const start=v(.045,.155,.777)
      const stop=v(i===2?-.46:.76,level(x+(i===2?.46:.76))-.064,.862)
      rod(start,stop,.004,m.steel,6)
      const d=stop.clone().sub(start)
      const tilt=Math.atan2(d.y,d.x)
      const count=Math.round(d.length()/.038)
      for(let k=1;k<count;k++){
        const p=start.clone().lerp(stop,k/count)
        const link=new T.TorusGeometry(.011,.0024,4,10).scale(1.95,1,1)
        add(link.rotateX(k%2?1.23:0).rotateZ(tilt).translate(p.x,p.y,p.z),m.aluminium)
      }
    }
  }
  for(const x of feet){
    box(x,barHeight-.0555,0,.114,.111,1.1,m.blue,.017)
    box(x-.05,.082,0,.018,.095,1.115,m.tape,.008)
    decal(root,m.shadow,1.05,1.93,x,.002,0,-Math.PI/2,.54)
  }
  decal(root,m.shadow,5.1,2.9,1.36,.001,0,-Math.PI/2,.59)
  flush()
}
// Sleeved steel springs and diagonal end cords. The inner hooks follow
// the same edge vertices as the cloth, including while the bed recoils.
function hardware(root,m){
  const hooks=[]
  for(const side of [-1,1]){
    for(let i=0;i<49;i++){
      const s=bedLength*(i+.5)/49
      const x=fromBed(s)
      hooks.push({s,x,side,pin:new V(x,bed(x)-.038,side*.905)})
    }
    for(const s of [0,bedLength]){
      const x=fromBed(s)
      hooks.push({s,x,side,pin:new V(x+(s?.26:-.32),bed(x)-(s?.046:.112),side*.89)})
    }
  }
  function group(r,material){
    const mesh=new T.InstancedMesh(new T.CylinderGeometry(r,r,1,8),material,hooks.length)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled=false
    mesh.receiveShadow=true
    root.add(mesh)
    return mesh
  }
  const wire=group(.007,m.steel),sleeve=group(.014,m.aluminium)
  const up=new V(0,1,0),dir=new V(),base=new V()
  const transform=new T.Object3D()
  function span(mesh,i,a,b,length){
    transform.position.copy(base).addScaledVector(dir,length*(a+b)/2)
    transform.scale.y=(b-a)*length
    transform.updateMatrix()
    mesh.setMatrixAt(i,transform.matrix)
  }
  return g=>{
    for(let i=0;i<hooks.length;i++){
      const {s,x,side,pin}=hooks[i]
      const z=side*bedWidth/2,dy=offsetAt(g,s,x,z)
      base.set(x,bed(x)+dy-.008,drawIn(g,z,dy))
      dir.subVectors(pin,base)
      const length=dir.length()
      dir.normalize()
      transform.quaternion.setFromUnitVectors(up,dir)
      span(wire,i,0,1,length)
      span(sleeve,i,.17,.86,length)
    }
    wire.instanceMatrix.needsUpdate=sleeve.instanceMatrix.needsUpdate=true
  }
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
function sheet(root,m){
  const updateHardware=hardware(root,m)
  const cols=114,rows=36
  const geom=new T.PlaneGeometry(bedLength,bedWidth,cols,rows)
  const p=geom.attributes.position
  const colors=new T.Float32BufferAttribute(new Float32Array(p.count*3),3)
  geom.setAttribute('color',colors)
  colors.setUsage(T.DynamicDrawUsage)
  p.setUsage(T.DynamicDrawUsage)
  const cloth=weave()
  cloth.vertexColors=true
  const obj=geometry(root,geom,cloth,false)
  obj.name='Continuous open-ended 6 mm webbing'
  obj.frustumCulled=false
  const n=p.count,S=new Float32Array(n),Z=new Float32Array(n)
  for(let i=0;i<n;i++){
    S[i]=clamp(p.getX(i)+bedLength/2,0,bedLength)
    Z[i]=-p.getY(i)
  }
  let active=true
  return (g,patch)=>{
    const moving=g.phase==='bed'||g.ring>0||!!g.fall
    if(!active&&!moving)return
    active=moving
    updateHardware(g)
    const contact=g.phase==='bed',plant=g.fall?.x??g.plant
    const occlusion=contact?.29:g.fall?.15:0
    for(let i=0;i<n;i++){
      const s=S[i],z=Z[i],x=fromBed(s)
      const offset=offsetAt(g,s,x,z,patch)
      p.setXYZ(i,x,bed(x)+offset,drawIn(g,z,offset))
      // Indirect light falls off inside the trough and directly under
      // the socks. Attenuate the woven fibres, leaving the holes clear.
      const shadow=occlusion?occlusion*Math.exp(-32*(x-plant)**2-27*z*z):0
      const light=1-.82*Math.max(0,-offset)-shadow
      colors.setXYZ(i,light,light,light)
    }
    colors.needsUpdate=p.needsUpdate=true
    geom.computeVertexNormals()
  }
}
function matCover(){
  return paint(2048,1024,(c,w,h,random)=>{
    c.fillStyle='#173d95'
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
function cushions(root,m){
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
  const top=geometry(root,cover,satin(0xffffff,{map:matCover(),roughness:.61,bumpMap:m.bumpMap,bumpScale:.003}),false)
  top.position.set(cx,matHeight,0)
  // Safety blocks to the sides and beyond the landing area.
  for(const side of [-1,1]){
    const z=side*1.935
    box(mat-1.75,.1,z,3.49,.2,1.96,m.foam,.027)
    // Bound foam edges, an overlapping join, and small fabric handles.
    for(const dz of [-.954,.954])box(mat-1.75,.191,z+dz,3.446,.014,.014,m.tape,.005)
    for(const x of [mat-.031,mat-3.47,mat-1.756]){
      box(x,.199,z,.008,.005,1.91,m.tape,.002)
      box(x-.01,.1985,z,.007,.005,1.91,m.navy,.001)
    }
    for(const dz of [-.932,.932])box(mat-1.75,.199,z+dz,3.42,.003,.004,m.seam)
    for(const x of [mat-3.436,mat-.064]){
      box(x,.199,z,.004,.003,1.86,m.seam)
    }
    for(const x of [mat-2.98,mat-.73]){
      box(x,.09,z+.985*side,.19,.035,.018,m.navy,.006)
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
    cover.computeVertexNormals()
  }
}
function track(root,m,window){
  const lane=paint(4096,288,(c,w,h,r)=>{
    c.fillStyle='#235095'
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
      c.fillStyle='#e0e8faad'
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
  box(-runway/2,.012,0,runway,.024,1.28,m.navy,.01)
  flush()
  geometry(root,new T.PlaneGeometry(runway,1.275).rotateX(-Math.PI/2)
    .translate(-runway/2,trackHeight,0),satin(0xffffff,{map:lane,roughness:.96}),false)
}
export function apparatus(scene,m,window){
  const root=new T.Group()
  root.name='Double mini • 2.85 × 0.92 m'
  scene.add(root)
  frame(root,m)
  track(root,m,window)
  const updateWebbing=sheet(root,m),updateMat=cushions(root,m)
  return (g,patch)=>{updateWebbing(g,patch);updateMat(g)}
}
