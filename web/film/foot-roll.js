import {BufferGeometry,DynamicDrawUsage,MathUtils,Matrix3,Matrix4,Quaternion,Sphere,Vector3} from 'three'
import {refreshNormals} from '../../pose/normals.js'
import {poses} from '../flight.js'
import {feetBend,seatPose} from '../spring-flight.js'
import {triangleHeight} from '../visuals/contact.js'

const {clamp,smoothstep:ease}=MathUtils

// Measure separation on the *drawn triangles*, including both ends of the
// sock. A heel on the shoulder of a dip can land before the tip of the foot.
function separation(bed){
  const {width,height,widthSegments:nx,heightSegments:nz}=bed.geometry.parameters
  const dx=nx/width,dz=nz/height,row=nx+1
  return (sock,local,x,z)=>{
    const cloth=bed.geometry.attributes.position.array
    const p=sock.geometry.attributes.position.array,m=local.elements
    let gap=Infinity
    for(let k=0;k<p.length;k+=3){
      const a=p[k],b=p[k+1],c=p[k+2]
      const u=clamp((m[0]*a+m[4]*b+m[8]*c+m[12]+x)*dx+nx/2,0,nx)
      const v=clamp((m[2]*a+m[6]*b+m[10]*c+m[14]+z)*dz+nz/2,0,nz)
      const i=Math.min(nx-1,Math.floor(u)),j=Math.min(nz-1,Math.floor(v))
      const l=3*(j*row+i)+1,r=l+3*row
      const y=triangleHeight(cloth[l],cloth[l+3],cloth[r],cloth[r+3],u-i,v-j)
      gap=Math.min(gap,m[1]*a+m[5]*b+m[9]*c+m[13]-y)
    }
    return gap
  }
}

// Rotate the thigh and shin about their respective ends, preserving the
// lengths of both segments and the original knee bend plane. The two
// transforms agree at the kneecap. No joint or parent transform changes.
function jointRotation(from,to,pivot,shift){
  const rotation=new Quaternion().setFromUnitVectors(from.normalize(),to.normalize())
  const translation=pivot.clone().sub(pivot.clone().applyQuaternion(rotation))
  if(shift)translation.add(shift)
  return new Matrix4().makeRotationFromQuaternion(rotation).setPosition(translation)
}

function solveLeg(hip,knee,ankle,shift){
  const upper=knee.clone().sub(hip),lower=knee.clone().sub(ankle)
  const axis=ankle.clone().sub(hip),target=axis.clone().add(shift)
  const a=upper.lengthSq(),b=lower.lengthSq(),d=target.length()
  const along=(a-b+d*d)/(2*d)
  const rise=a-along*along
  if(!(rise>0))return
  axis.normalize()
  target.normalize()
  const pole=upper.clone().addScaledVector(axis,-upper.dot(axis))
  pole.applyQuaternion(new Quaternion().setFromUnitVectors(axis,target)).normalize()
  const next=hip.clone().addScaledVector(target,along).addScaledVector(pole,Math.sqrt(rise))
  return [
    jointRotation(upper,next.clone().sub(hip),hip),
    jointRotation(lower,next.sub(ankle).sub(shift),ankle,shift)
  ]
}

// Retain the same cloth charts, baked colours and material hooks. Positions
// and normals belong to the draw pass alone, even on a cached pose.
function drawCopy(g){
  const surface=new BufferGeometry().setIndex(g.index)
  Object.assign(surface.attributes,g.attributes)
  for(const name of ['position','normal'])
    surface.attributes[name]=g.attributes[name].clone().setUsage(DynamicDrawUsage)
  surface.userData=g.userData
  surface.boundingSphere=new Sphere()
  g.addEventListener('dispose',()=>surface.dispose())
  return surface
}

function refresh(surface,g,padding){
  surface.attributes.position.needsUpdate=true
  refreshNormals(surface)
  const {count,stride}=g.userData.rings,n=surface.attributes.normal.array
  for(let i=0;i<count;i+=stride){
    const l=3*i,r=l+3*(stride-1)
    const x=n[l]+n[r],y=n[l+1]+n[r+1],z=n[l+2]+n[r+2]
    const inv=1/(Math.sqrt(x*x+y*y+z*z)||1)
    n[l]=n[r]=x*inv
    n[l+1]=n[r+1]=y*inv
    n[l+2]=n[r+2]=z*inv
  }
  if(g.boundingSphere)surface.boundingSphere.copy(g.boundingSphere).radius+=padding
  else surface.computeBoundingSphere()
}

// In profile the original heel sticks out from the cuff and the taper
// turns back underneath the shin. Round the heel, carry the instep through
// the ball and give the tip a small forward reach. Keep the knit under the
// cuff, the distance down the shin and the space between feet unchanged.
function airborneSock(sock,ankle){
  const g=sock.geometry,{uv,position}=g.attributes
  const surface=drawCopy(g),offset=new Float32Array(position.count)
  for(let i=0;i<offset.length;i++){
    const t=uv.getY(i),sole=Math.cos(2*Math.PI*uv.getX(i))
    const heel=ease(t,-.022,.012)*(1-ease(t,.021,.074))
    const ball=ease(t,.074,.143)*(1-ease(t,.189,.209))
    offset[i]=.010*heel*Math.max(0,sole)**2+.036*ease(t,.020,.240)-.0035*ball*sole
  }
  let version,weight,angle
  return {
    apply(amount){
      if(version!==position.version||weight!==amount||angle!==ankle.rotation.z){
        // The sock's bind axes are turned a quarter turn from the ankle.
        // Express the shin's forward direction in those axes at this pose.
        const x=Math.sin(ankle.rotation.z)*amount,y=Math.cos(ankle.rotation.z)*amount
        const p=position.array,q=surface.attributes.position.array
        for(let i=0,j=0;i<offset.length;i++,j+=3){
          q[j]=p[j]+x*offset[i]
          q[j+1]=p[j+1]+y*offset[i]
          q[j+2]=p[j+2]
        }
        refresh(surface,g,.040)
        version=position.version;weight=amount;angle=ankle.rotation.z
      }
      sock.geometry=surface
    },
    restore(){if(sock.geometry===surface)sock.geometry=g}
  }
}

function skin(leg){
  const g=leg.geometry,{cutPoint,position,normal,study}=g.attributes
  const surface=drawCopy(g)
  const weights=new Float32Array(2*position.count)
  for(let i=0;i<position.count;i++){
    const d=cutPoint.getX(i)
    // Protect the welded centre seam of the suit and the waist. The cuff
    // follows the sock rigidly where the two surfaces overlap.
    const centre=(1-ease(Math.abs(study.getZ(i)),.001,.055))*(1-ease(d,.1,.19))
    weights[2*i]=ease(d,.008,.205)*(1-centre)
    weights[2*i+1]=ease(d,.746,.848)
  }
  return {
    apply([upper,lower],shift,knee,span){
      const a=upper.elements,b=lower.elements
      const p=position.array,q=surface.attributes.position.array
      // The cloth rows can bunch almost together behind a bent knee.
      // Blend by their actual position on the posed leg, so neighbouring
      // folds stay together when the shin changes its angle.
      const inv=1/span.length(),kx=span.x*inv,ky=span.y*inv,kz=span.z*inv
      const mid=kx*knee.x+ky*knee.y+kz*knee.z
      for(let i=0,j=0;i<p.length;i+=3,j+=2){
        const x=p[i],y=p[i+1],z=p[i+2]
        const shin=ease(kx*x+ky*y+kz*z-mid,-.09,.09),w=weights[j+1]
        const u=weights[j]*(1-shin),v=shin*(1-w),rest=1-u-v
        q[i]=rest*x+u*(a[0]*x+a[4]*y+a[8]*z+a[12])+v*(b[0]*x+b[4]*y+b[8]*z+b[12])+w*shift.x
        q[i+1]=rest*y+u*(a[1]*x+a[5]*y+a[9]*z+a[13])+v*(b[1]*x+b[5]*y+b[9]*z+b[13])+w*shift.y
        q[i+2]=rest*z+u*(a[2]*x+a[6]*y+a[10]*z+a[14])+v*(b[2]*x+b[6]*y+b[10]*z+b[14])+w*shift.z
      }
      refresh(surface,g,shift.length()+.1)
      // Keep the original welded normals across the two waist panels.
      const n=surface.attributes.normal.array,base=normal.array
      for(let i=0,j=0;i<n.length;i+=3,j+=2)if(!weights[j]){
        n[i]=base[i];n[i+1]=base[i+1];n[i+2]=base[i+2]
      }
      leg.geometry=surface
    },
    restore(){leg.geometry=g}
  }
}

function foot(side,bed,gap){
  let sock
  side.ankle.traverse(m=>{if(m.isMesh&&m.material.name==='Rib knit socks')sock=m})
  const leg=side.thigh.parent.children.find(m=>{
    const g=m.geometry
    return g?.attributes.cutPoint&&g.attributes.study.getZ(g.userData.rings.count-1)*side.s>0
  })
  if(!sock)return
  // The single skinned mesh consumes the same two corrections directly
  // from the palette. Only the study rig owns a separate trouser mesh.
  const pelvis=side.thigh.parent
  const cloth=leg?skin(leg):null,air=airborneSock(sock,side.ankle)
  // Use one material point near the toe tip. Following the
  // minimum-Y vertex would jump between rows as the foot rolls.
  const {uv}=sock.geometry.attributes
  let tip=0
  for(let i=0;i<uv.count;i++)if(uv.getX(i)===0&&
      Math.abs(uv.getY(i)-.204)<Math.abs(uv.getY(tip)-.204))tip=i
  const home=new Vector3(),point=new Vector3(),shift=new Vector3(),delta=new Vector3()
  const local=new Matrix4(),inv=new Matrix4(),direction=new Matrix3()
  const hip=new Vector3(),knee=new Vector3(),ankle=new Vector3(),span=new Vector3()
  let active=false,before,slack,rotations
  return {
    point:air.apply,
    get rotations(){return active?rotations:null},
    measure(toBed,center,axis){
      local.multiplyMatrices(toBed,sock.matrixWorld)
      point.fromBufferAttribute(sock.geometry.attributes.position,tip).applyMatrix4(local)
      before=gap(sock,local,0,0)
      inv.copy(pelvis.matrixWorld).invert()
      hip.setFromMatrixPosition(side.thigh.matrixWorld).applyMatrix4(inv)
      knee.setFromMatrixPosition(side.knee.matrixWorld).applyMatrix4(inv)
      ankle.setFromMatrixPosition(side.ankle.matrixWorld).applyMatrix4(inv)
      direction.setFromMatrix4(inv.multiply(bed.matrixWorld))
      span.subVectors(ankle,hip)
      const max=hip.distanceTo(knee)+knee.distanceTo(ankle)
      slack=Math.max(0,max*max-span.lengthSq())
      return point.sub(center).dot(axis)
    },
    get gap(){return before},
    limit(forward,travel){
      shift.copy(forward).multiplyScalar(-travel)
      // On a tilted landing the heel can cross the shoulder of the dip.
      // Follow the new triangle vertically, keeping each sole's gap.
      // Limiting travel by the height change makes the toes slide as
      // the slope steepens, even when the legs can easily reach.
      shift.y=before-gap(sock,local,shift.x,shift.z)
      delta.copy(shift).applyMatrix3(direction)
      // Reserve knee flexion using the entire hip-to-ankle displacement.
      const stretch=2*span.dot(delta)+delta.lengthSq()
      return stretch>0?Math.min(1,.65*slack/stretch):1
    },
    solve(){
      rotations=solveLeg(hip,knee,ankle,delta)
      return !!rotations
    },
    apply(){
      cloth?.apply(rotations,delta,knee,span)
      home.copy(sock.position)
      direction.setFromMatrix4(inv.copy(sock.parent.matrixWorld).invert().multiply(bed.matrixWorld))
      sock.position.add(shift.applyMatrix3(direction))
      sock.updateMatrixWorld(true)
      active=true
    },
    restore(){
      air.restore()
      if(!active)return
      cloth?.restore()
      sock.position.copy(home)
      sock.updateMatrixWorld(true)
      active=false
    }
  }
}

// Call restore before any pose/support work. After the final person matrix
// update, apply to the interpolated display frame before sampling shadows.
export function createFootRoll(rig,{bed}){
  const gap=separation(bed)
  const [right,left]=rig.sides.map(side=>foot(side,bed,gap))
  const {width,height}=bed.geometry.parameters
  const toBed=new Matrix4(),body=new Matrix4()
  const axis=new Vector3(),forward=new Vector3(),center=new Vector3()
  function restore(){
    right?.restore()
    left?.restore()
  }
  function apply(frame,pose=frame.pose){
    restore()
    if(!right||!left||!rig.root.parent||!pose||!frame.surface||frame.fall||
       frame.support!=='feet'||frame.planted||frame.outBounce?.pose||frame.seatWeight||pose.sit)return false
    // The scored finish arrives flat with arms wide. It has no roll.
    if(frame.finishing??(pose.ankle<=0&&pose.spread>=12))return false
    const pointed=poses.straight.ankle
    if(frame.phase==='air'||frame.phase==='ready'){
      // The dressed surface has its own corrective. Leave its hidden
      // measuring socks alone in flight.
      if(rig.castDriver)return false
      // A practice run starts suspended. Use the same height fade on the
      // first drop and every rebound. Leave folded grips and landings alone.
      const open=1-ease(Math.max(Math.abs(pose.hip),Math.abs(pose.knee)),20,74)
      const amount=open*ease(pose.ankle,45,pointed)*ease(frame.clearance??0,.055,.86)
      if(!amount)return false
      right.point(amount)
      left.point(amount)
      return true
    }
    if(frame.phase!=='bed')return false
    // A fold still opening on impact already moves the toes back toward
    // the body. Use the entry pose for the whole stroke so that crossing
    // a knee threshold during compression cannot switch the fit on.
    const touch=frame.touchPose??frame.stroke?.touch
    // Match feetPose's recovery of a retained seat scoring pose. A new
    // fold after a seat drop still needs the same entry test as any tuck.
    const fromSeat=frame.liftoffSupport==='seat'&&touch?.hip>0&&touch.lumbar===0&&
      Math.abs(touch.knee*seatPose.hip-touch.hip*seatPose.knee)<.001
    const entry=touch&&!fromSeat?1-ease(Math.max(Math.abs(touch.hip),Math.abs(touch.knee)),2,18):1
    if(!entry)return false
    const roll=clamp(Math.min((pointed-pose.ankle)/(pointed-feetBend.ankle),pose.knee/feetBend.knee),0,1)
    if(!roll)return false
    toBed.copy(bed.matrixWorld).invert()
    body.multiplyMatrices(toBed,rig.root.matrixWorld)
    center.setFromMatrixPosition(rig.root.parent.matrixWorld).applyMatrix4(toBed)
    // Reserve room for the pointed reach on a lean and the full heel
    // sweep. Near an end pad keep the original edge contact intact.
    const edge=Math.min(width/2-Math.abs(center.x)-1.2*Math.abs(body.elements[4]),
      height/2-Math.abs(center.z)-1.2*Math.abs(body.elements[6]))
    const weight=entry*ease(body.elements[5],.92,.997)*ease(edge,.45,.67)
    if(!weight)return false
    axis.setFromMatrixColumn(body,0).normalize()
    forward.copy(axis).setY(0).normalize()
    // A late tuck can already have the toes well ahead of the centre
    // before the ankle starts to unpoint. Correct only the projected
    // travel of the knit during the part of the roll completed so far.
    const reach=(right.measure(toBed,center,axis)+left.measure(toBed,center,axis))/2
    const load=1-ease(Math.min(right.gap,left.gap),.001,.035)
    let travel=clamp(reach,0,.205*Math.sin(Math.PI/2*roll))*weight*load
    // Share the horizontal correction even when a quarter turn leaves one
    // foot higher. Recheck the triangle under each sole after shortening.
    for(let i=0;i<3;i++){
      if(travel<.00001)return false
      const scale=Math.min(right.limit(forward,travel),left.limit(forward,travel))
      if(scale>=1||i===2)break
      travel*=scale
    }
    if(!right.solve()||!left.solve())return false
    right.apply()
    left.apply()
    return true
  }
  // Borrow the applied [upper,lower] matrices in pelvis space, read-only.
  // An airborne sock adjustment alone has no joint correction.
  return {
    apply,restore,
    get right(){return right?.rotations??null},
    get left(){return left?.rotations??null}
  }
}
