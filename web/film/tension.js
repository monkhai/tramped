import {BufferGeometry,DynamicDrawUsage,MathUtils,Matrix4,Sphere,Vector3} from 'three'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {contactLevel,triangleHeight} from '../visuals/contact.js'
import {seatImprint} from '../cast/support.js'

const {smoothstep:ease}=MathUtils

// Share the index, loom coordinates and steelwork. Only the two moving
// attributes of the bed and the spring transforms need another buffer.
function drawCopy(source){
  const draw=new BufferGeometry().setIndex(source.index)
  Object.assign(draw.attributes,source.attributes)
  draw.parameters=source.parameters
  source.addEventListener('dispose',()=>draw.dispose())
  return draw
}

// A hook sits 6 mm inside the binding, between vertices. Follow its own
// triangle, including the oblique corner springs and the short end rails.
function springFit(coils,bed){
  const source=coils.instanceMatrix,draw=source.clone().setUsage(DynamicDrawUsage)
  const a=source.array,b=draw.array
  const {width,height,widthSegments:nx,heightSegments:nz}=bed.parameters
  const row=3*(nx+1),hooks=[]
  let seatX=0,seatZ=0
  for(let k=0;k<a.length;k+=16){
    // The rail eyes are at local x = .2, inside the steel tubes.
    seatX=Math.max(seatX,Math.abs(a[k+12]+.2*a[k]))
    seatZ=Math.max(seatZ,Math.abs(a[k+14]+.2*a[k+2]))
    const x=a[k+12]*nx/width+nx/2,z=a[k+14]*nz/height+nz/2
    const i=Math.floor(x),j=Math.floor(z)
    const radius=Math.hypot(a[k+8],a[k+10])
    hooks.push({l:j*row+3*i+1,u:x-i,v:z-j,radius})
  }
  function fit(p){
    b.set(a)
    for(let k=0,h=0;k<a.length;k+=16,h++){
      const {l,u,v,radius}=hooks[h],r=l+row
      const y=triangleHeight(p[l],p[l+3],p[r],p[r+3],u,v)
      const z=triangleHeight(p[l+1],p[l+4],p[r+1],p[r+4],u,v)
      // The original local x interval [0, .2] still spans both eyes.
      // Keep the rail seat fixed, the winding count and corner gauges
      // intact, and rebuild an orthogonal basis for the steel normals.
      const dx=a[k],dy=a[k+1]+5*(a[k+13]-y),dz=a[k+2]+5*(a[k+14]-z)
      const horizontal=dx*dx+dz*dz
      const side=radius/Math.sqrt(horizontal),up=side/Math.sqrt(horizontal+dy*dy)
      b[k+1]=dy
      b[k+2]=dz
      b[k+4]=-dx*dy*up
      b[k+5]=horizontal*up
      b[k+6]=-dz*dy*up
      b[k+8]=-dz*side
      b[k+10]=dx*side
      b[k+13]=y
      b[k+14]=z
    }
    draw.needsUpdate=true
  }
  return {source,draw,fit,seatX,seatZ}
}

// Take up the extra length of each transverse tape from the protected
// centre outwards. For small slope s a fixed length loses s²/2 of its
// horizontal projection. Let the tape stretch at high load, retaining
// at least 40% of every row's spacing even on a sharp recoil.
function pullHalf(source,p,row,first,step,gain){
  let peak=0
  for(let j=0,start=first;j<gain.length;j++,start+=row){
    const scale=gain[j],end=start+Math.abs(row)
    for(let k=start;k<end;k+=3){
      const dy=(source[k-1]-source[k-row-1])*step
      const s=dy*dy,excess=s*(1+s)
      const pull=source[k-row]-p[k-row]+scale*excess/(1.2+excess)
      p[k]=source[k]-pull
      peak=Math.max(peak,Math.abs(pull))
    }
  }
  return peak
}

// Round the bottom of a taut tape, then ease its slope towards the rail.
// The binding sits partway along this curve. The spring spans the rest.
function roundedDistance(x,radius){
  return Math.sqrt(x*x+radius*radius)-radius
}

function tensionSpan(bed,{seatX,seatZ},rows){
  const {height,widthSegments:nx,heightSegments:nz}=bed.parameters
  const source=bed.attributes.position.array,row=3*(nx+1)
  const along=new Float64Array(nx+1),radius=new Float64Array(nx+1),shift=new Float64Array(nx+1)
  const across=roundedDistance(seatZ,.12),half=height/2,free=rows*height/nz
  const support=half-free
  return (p,peak)=>{
    // Average the loaded centre line, weighting the low points most.
    // A minimum alone would jump between the two flat support columns.
    let depth=0,moment=0,mass=0
    for(let k=row*nz/2;k<row*(nz/2+1);k+=3){
      const d=Math.max(0,-source[k+1]),w=d*d*d
      depth=Math.max(depth,d)
      moment+=source[k]*w
      mass+=w
    }
    const load=ease(depth,.125,.28)
    if(!load)return false
    const centre=moment/mass
    const left=roundedDistance(seatX+centre,.22),right=roundedDistance(seatX-centre,.22)
    // Share the measured take-up across the loaded tapes. The transverse
    // ramp below has a maximum slope of 4/3, so cap it at 45% of the
    // free span to keep at least 40% of each row's original spacing.
    const pull=ease(depth,.20,.34),take=Math.min(.90*peak,.45*free)
    for(let i=0;i<=nx;i++){
      const x=source[3*i]-centre,u=roundedDistance(x,.22)/(x<0?left:right)
      along[i]=(1-u)/(1+.5*u)
      shift[i]=take/(1+(x/half)**2)**2
      radius[i]=x*x
    }
    for(let j=0,k=1;j<=nz;j++){
      // Round the transition around both soles. Past the 28 cm stance,
      // the tapes cross the short span in half the distance.
      const z=source[k+1],outside=(2*Math.max(0,Math.abs(z)-.14))**2
      const t=Math.max(0,1-Math.min(j,nz-j)/rows)
      const travel=Math.sign(z)*t*t*(2-t)
      for(let i=0;i<=nx;i++,k+=3){
        const h=along[i],blend=load*ease(Math.sqrt(radius[i]+outside),support,.95)
        if(!blend)continue
        p[k+1]+=pull*(z-travel*shift[i]-p[k+1])
        const v=roundedDistance(p[k+1],.12)/across
        p[k]+=blend*(-depth*h*(1-v)/(1+.5*v)-p[k])
      }
    }
    return true
  }
}

// The fitted sock can rotate onto the toe or the side of the ball. Keep
// eight points around every fifth knitting course, plus the very tip.
// The indices survive the temporary buffer swaps during the foot roll.
function sole({ankle}){
  let mesh
  ankle.traverse(m=>{if(m.isMesh&&m.material.name==='Rib knit socks')mesh=m})
  const rings=mesh?.geometry.userData.rings
  if(!rings)return
  const {count,stride}=rings,last=count/stride-1
  const indices=new Uint32Array(8*(1+Math.ceil(last/5)))
  for(let i=0;i<indices.length;i++){
    const course=Math.min(last,5*Math.floor(i/8))
    indices[i]=3*(course*stride+Math.round((i%8)*(stride-1)/8))
  }
  return {mesh,indices}
}

// The two central rows of the measured bed form a broad level shelf.
// Only lift the loose cloth beyond the fitted soles. The source triangles
// are still the ones used by placement, toe roll and the contact readout.
function cavity(bed,rig,raise){
  const feet=rig?.sides?.map(sole)
  if(!feet?.[0]||!feet[1])return
  const {width,height,widthSegments:nx,heightSegments:nz}=bed.geometry.parameters
  const dx=width/nx,dz=height/nz,row=3*(nx+1)
  const p=bed.geometry.attributes.position.array
  const inverse=new Matrix4(),local=new Matrix4()
  const slope=new Float64Array(nx+1),radius=new Float64Array(nx+1)
  let left,right,side,depth,weight,centre,revision=0

  // Sample after the toe correction. A replay can have two different
  // foot placements at exactly the same spring heights. Cache by the
  // resulting footprint, independently of the bed's buffer revision.
  function measure(frame){
    if(!frame?.surface||frame.phase!=='bed'||frame.support!=='feet'||frame.fall||
       frame.planted||frame.finishing||frame.outBounce?.pose||frame.seatWeight||frame.pose?.sit)return 0
    const d=-contactLevel(frame.hullY)
    const upright=ease(Math.cos(frame.angle??0),.946,.994)
    const edge=1-ease(Math.abs(frame.x),.85,1.05)
    // Ease out through the rise, avoiding a second downward stroke as
    // the heel releases. Do not depend on a previous frame or a clock.
    const load=ease(d,.125,.80)*upright*edge*(1-.32*ease(frame.v??0,1.25,7.65))
    if(!load)return 0
    inverse.copy(bed.matrixWorld).invert()
    let lo=Infinity,hi=-Infinity,wide=-Infinity,gap=Infinity,extent=0
    for(let h=0;h<2;h++){
      const {mesh,indices}=feet[h],a=mesh.geometry.attributes.position.array
      const m=local.multiplyMatrices(inverse,mesh.matrixWorld).elements
      for(let i=0;i<indices.length;i++){
        const k=indices[i],u=a[k],v=a[k+1],w=a[k+2]
        const x=m[0]*u+m[4]*v+m[8]*w+m[12]
        const y=m[1]*u+m[5]*v+m[9]*w+m[13]
        const z=m[2]*u+m[6]*v+m[10]*w+m[14]
        extent=Math.max(extent,Math.abs(z))
        if(extent>.38||Math.abs(x)>1.47)return 0
        const s=x/dx+nx/2,t=z/dz+nz/2,col=Math.floor(s),r=Math.floor(t)
        const q=r*row+3*col+1,b=q+row
        const clearance=y-triangleHeight(p[q],p[q+3],p[b],p[b+3],s-col,t-r)
        // Keep a 3 mm contact band. Higher parts of the knit can give
        // back space gradually, less across the steeper transverse span.
        const slack=Math.max(0,clearance-.003)*Math.min(1,.85/d)
        lo=Math.min(lo,x+1.63*slack)
        hi=Math.max(hi,x-1.63*slack)
        wide=Math.max(wide,Math.abs(z)-.65*slack)
        gap=Math.min(gap,clearance)
      }
    }
    const amount=load*(1-ease(gap,.002,.023))*(1-ease(extent,.31,.38))
    if(!amount)return 0
    // Guard all three corners of the supporting triangles, with another
    // 7–8 mm for the spacing between sampled courses.
    lo-=.041;hi+=.041;wide+=.040
    if(lo!==left||hi!==right||wide!==side||d!==depth||amount!==weight||frame.x!==centre){
      left=lo;right=hi;side=wide;depth=d;weight=amount;centre=frame.x
      revision++
    }
    return revision
  }

  // A rounded transition to the taut span, steeper across the short
  // tapes. Only take up sag below that profile. Use the drawn Z for the
  // slope and the material Z for a symmetric fade before the binding.
  function lift(points){
    const span=1.075,reach=1.02,rows=Math.min(nz/2-2,Math.floor(reach/dz))
    const first=Math.max(2,Math.ceil(nx/2+(centre-span)/dx))
    const last=Math.min(nx-2,Math.floor(nx/2+(centre+span)/dx))
    for(let i=first;i<=last;i++){
      const x=(i-nx/2)*dx
      slope[i]=(.54*Math.max(0,left-x,x-right))**2
      radius[i]=((x-centre)/span)**2
    }
    if(raise)return raise(points,slope,radius,first,last,rows,reach,side,depth,weight)
    for(let j=nz/2-rows;j<=nz/2+rows;j++){
      const across=((j-nz/2)*dz/reach)**2
      for(let i=first,k=j*row+3*i+1;i<=last;i++,k+=3){
        const r=radius[i]+across
        if(r>=1)continue
        const u=1.17*Math.max(0,Math.abs(points[k+1])-side)
        const rise=depth*(Math.sqrt(slope[i]+u*u+.025**2)-.025)
        const room=Math.min(rise,rise-depth-points[k],-points[k])
        if(room<=0)continue
        const take=room<.008?room*room/.016:room-.004
        points[k]+=weight*take*(1-ease(r,.43,1))
      }
    }
  }
  return {measure,lift}
}

// Z now varies along X as well. Cross both drawn tangents, including a
// row on the fixed side of the seam and one-sided differences at the hem.
function normals(p,n,nx,nz,first,last){
  const row=3*(nx+1)
  for(let j=first,k=j*row;j<=last;j++){
    const back=j?row:0,front=j<nz?row:0
    for(let i=0;i<=nx;i++,k+=3){
      const l=i?k-3:k,r=i<nx?k+3:k
      const dx=p[r]-p[l],dy=p[k+front+1]-p[k-back+1],dz=p[k+front+2]-p[k-back+2]
      const x=dy*(p[r+2]-p[l+2])-dz*(p[r+1]-p[l+1]),y=dz*dx,z=-dy*dx
      const inv=1/Math.sqrt(x*x+y*y+z*z)
      n[k]=x*inv
      n[k+1]=y*inv
      n[k+2]=z*inv
    }
  }
}

export function createTension({bed,suspension},rig,backend={}){
  const coils=suspension.children.find(m=>m.isInstancedMesh)
  const source=bed.geometry,wire=coils.geometry
  const cloth=drawCopy(source),steel=drawCopy(wire)
  const springs=springFit(coils,source)
  const patch=cavity(bed,rig,backend.lift),imprint=seatImprint(bed,rig?.castSurface,backend.contact)
  // The mesh owns its measured instance buffer at disposal. Give the
  // temporary buffer an owner too, including on WebGL context loss.
  steel.setAttribute('instanceMatrix',springs.draw)
  const {position,normal}=source.attributes
  const moved=position.clone().setUsage(DynamicDrawUsage)
  const lit=normal.clone().setUsage(DynamicDrawUsage)
  cloth.setAttribute('position',moved).setAttribute('normal',lit)
  const {height,width,widthSegments:nx,heightSegments:nz}=source.parameters
  const {railX,railZ,height:floor}=TRAMPOLINE
  cloth.boundingSphere=new Sphere(new Vector3(),Math.hypot(width/2,height/2,floor))
  const bounds=new Sphere(new Vector3(),Math.hypot(railX,railZ,floor))
  // Keep the whole contact patch and a margin for both rolled soles.
  // Ease the pull in over three rows outside that fixed strip.
  const pitch=height/nz,row=3*(nx+1),rows=nz/2-Math.ceil(.43/pitch)
  const span=tensionSpan(source,springs,rows)
  const near=new Float64Array(rows),far=new Float64Array(rows)
  for(let j=0;j<rows;j++){
    const t=Math.min(1,(j+.5)/3)
    near[j]=.60*pitch*t*t*(3-2*t)
    far[j]=-near[j]
  }
  const pull=backend.pull??((source,p)=>{
    p.set(source)
    const a=pullHalf(source,p,-row,(rows-1)*row+2,1/pitch,far)
    const b=pullHalf(source,p,row,(nz-rows+1)*row+2,1/pitch,near)
    return Math.max(a,b)
  })
  const light=backend.light??((p,n,limit)=>{
    normals(p,n,nx,nz,0,limit)
    if(limit<nz)normals(p,n,nx,nz,nz-limit,nz)
  })
  let version=-1,footprint=0,moving=false,active=false,sphere,box
  function restore(){
    if(!active)return
    bed.geometry=source
    coils.geometry=wire
    coils.instanceMatrix=springs.source
    coils.boundingSphere=sphere
    coils.boundingBox=box
    active=false
  }
  function apply(state){
    restore()
    const fit=patch?.measure(state)??0
    const sitting=imprint&&state?.surface&&!state.fall&&state.seatWeight>0&&state.clearance<.10
    if(sitting||version!==position.version||fit!==footprint){
      const p=moved.array
      // Pull the hem from the original mesh before lifting the centre.
      // Changing toe clearance cannot change any spring attachment.
      const peak=pull(position.array,p,rows)
      if(fit)patch.lift(p)
      const loaded=span(p,peak)
      // Fit hands and clothing against the final surface on seat drops.
      const pressed=sitting&&imprint.lower(p)
      moving=loaded||pressed||peak>.00001
      if(moving){
        const full=loaded||fit||pressed
        if(!full)lit.array.set(normal.array)
        light(p,lit.array,full?nz:rows)
        if(version!==position.version)springs.fit(p)
        moved.needsUpdate=lit.needsUpdate=true
      }
      version=position.version
      footprint=pressed?-1:fit
    }
    if(!moving)return false
    sphere=coils.boundingSphere
    box=coils.boundingBox
    bed.geometry=cloth
    coils.geometry=steel
    coils.instanceMatrix=springs.draw
    coils.boundingSphere=bounds
    coils.boundingBox=null
    active=true
    return true
  }
  return {apply,restore}
}
