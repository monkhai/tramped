import {createSkeleton,node} from './skeleton.js'
import {addBody} from './body.js'
import {addLeg} from './trousers.js'
import {bump,refine} from './rings.js'
import {stance} from './stance.js'
import * as THREE from 'three'
import {refreshNormals,refreshBounds} from './normals.js'

const tau = Math.PI * 2
const shade = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .83 })
const smooth = THREE.MathUtils.smoothstep

// All four swatches use the same yarn, with a different UV scale.
let yarn
function knit(){
  const size=64, data=new Uint8Array(size*size)
  for(let i=0;i<data.length;i++){
    const x=(i%size)*Math.PI/3.2, y=Math.floor(i/size)*Math.PI/4
    data[i]=128+29*Math.cos(x+.55*Math.cos(y))+39*Math.sin(y)*Math.sin(x)+13*Math.sin(i*23)
  }
  return data
}
function cloth(material, u, v) {
  const weave = new THREE.DataTexture(yarn??=knit(),64,64,THREE.RedFormat)
  weave.minFilter=THREE.LinearMipmapLinearFilter
  weave.magFilter=THREE.LinearFilter
  weave.generateMipmaps=true
  weave.wrapS=weave.wrapT=THREE.RepeatWrapping
  weave.repeat.set(u,v)
  weave.needsUpdate=true
  material.vertexColors=true
  material.bumpMap=weave
  material.bumpScale=.00072
  material.roughness=.65
  return material
}
function surface(parent, geometry, material = shade) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

// A row is [distance along bone, depth radius, width radius, front offset, side offset].
// Cross-sections at a hinge fan out over the outside of the bend. They keep the
// same radius as the limb folds, so a bent knee doesn't pinch into a thin line.
export function loft(parent, rows, tint, {down=false, steps=24, hinges=[], material=shade, sectionZ, shift, centerZ, sculpt, rise, spacing, finish, extension=0} = {}) {
  if(spacing) rows=refine(rows,spacing)
  const axis = down ? -1 : 1
  const bends = hinges.map(([pivot,joint,transition])=>{
    const fans=rows.filter(r=>r[0]===pivot && r[5]!=null)
    return [pivot,joint,rows.map(([d,,,,,fan])=>{
      if(d===pivot && fan!=null)return fan
      if(!fans.length)return smooth(d,pivot-transition,pivot+transition)
      return d<pivot ? fans[0][5]*smooth(d,pivot-transition,pivot)
        : 1-(1-fans.at(-1)[5])*smooth(-d,-pivot-transition,-pivot)
    })]
  })
  const g = new THREE.BufferGeometry()
  const stride = steps+1, count = rows.length*stride
  // The fitted pelvis shares the thigh ring. Its remaining vertices use
  // the same buffers, outside the regular rows and their UV wrap seam.
  g.userData.rings={stride,count}
  const coords = new THREE.BufferAttribute(new Float32Array(3*(count+extension)),3)
  const colors = new THREE.BufferAttribute(new Float32Array(3*(count+extension)),3)
  const uv = new THREE.BufferAttribute(new Float32Array(2*(count+extension)),2)
  const profileX = new Float32Array(count), profileZ = new Float32Array(count)
  const Index=count>65535?Uint32Array:Uint16Array
  const indices = new Index((rows.length-1)*steps*6)
  let at=0
  const sin = Array.from({length:stride},(_,i)=>Math.sin(tau*i/steps))
  const cos = Array.from({length:stride},(_,i)=>Math.cos(tau*i/steps))
  const c = new THREE.Color()
  rows.forEach(([d,depth,width,x=0,z=0],i) => {
    c.set(typeof tint==='function' ? tint(d) : tint)
    for (let j=0;j<=steps;j++) {
      const k=i*stride+j
      // A prepared panel supplies the finished profile on the first bend.
      // Bare legs replace both the profile and its colour in fitLegs.
      if(finish?.light){
        const light=finish.light[k]
        colors.setXYZ(k,c.r*light,c.g*light,c.b*light)
      }else if(!finish?.bare){
        const [offset,light=1]=sculpt ? sculpt(d,cos[j],sin[j]) : [0]
        profileX[k]=x+(depth+offset)*cos[j]
        profileZ[k]=sectionZ ? sectionZ(d,width+offset,sin[j]) : z+sin[j]*(width+offset)
        colors.setXYZ(k,c.r*light,c.g*light,c.b*light)
      }
      uv.setXY(k,j/steps,d)
      if (i && j) {
        const a=k-stride-1,b=k-1,h=k-stride
        indices[at++]=a
        indices[at++]=down?h:b
        indices[at++]=down?b:h
        indices[at++]=h
        indices[at++]=down?k:b
        indices[at++]=down?b:k
      }
    }
  })
  g.setAttribute('position',coords)
  g.setAttribute('color',colors)
  g.setAttribute('uv',uv)
  g.setIndex(new THREE.BufferAttribute(indices,1))
  surface(parent,g,material)
  const lateral=t=>centerZ ? centerZ(t) : 0
  const shape=finish?.(g,rows,stride,material,profileX,profileZ,{rows,stride,bends,rise,cos,lateral})
  // The ring center follows the full bone transform. Its cross-section
  // interpolates across the joint. Keeping these separate preserves limb
  // lengths even at sharp bends, and permits twist at the same time.
  const center=new THREE.Vector3(), pivotPoint=new THREE.Vector3()
  const orientation=new THREE.Quaternion(), relative=new THREE.Quaternion(), pivotRotation=new THREE.Quaternion()
  const euler=new THREE.Euler(), basis=new THREE.Matrix4()
  const bendRows=()=>{
    rows.forEach(([t,,,,,fan],i) => {
      const z=lateral(t)
      center.set(0,axis*t,z)
      let spread=0
      orientation.identity()
      for(let h=bends.length-1; h>=0; h--) {
        const [pivot,joint,weights]=bends[h]
        // Open the extra pleat rings during deep bends. In a straight leg
        // distribute the rotation over the cloth instead of a sharp ridge.
        const crease=1-smooth(Math.abs(joint.quaternion.w),.935,.995)
        const relaxed=smooth(t,pivot-.071,pivot+.071)
        const w=THREE.MathUtils.lerp(relaxed,weights[i],crease)
        if(fan!=null && t===pivot)spread=crease
        if(!w)continue
        const r=joint.rotation
        relative.setFromEuler(euler.set(r.x*w,r.y*w,r.z*w,r.order))
        const follow=THREE.MathUtils.lerp(relaxed,Number(t>pivot),crease)
        if(follow){
          pivotPoint.set(0,axis*pivot,lateral(pivot))
          const q=follow===1?joint.quaternion:follow===w?relative:
            pivotRotation.setFromEuler(euler.set(r.x*follow,r.y*follow,r.z*follow,r.order))
          center.sub(pivotPoint).applyQuaternion(q).add(pivotPoint)
        }
        orientation.premultiply(relative)
      }
      const m=basis.makeRotationFromQuaternion(orientation).elements
      if(fan!=null)center.addScaledVector(pivotPoint.set(m[4],m[5],m[6]),axis*(fan-.5)*(.00004+.00496*spread))
      const side=(shift ? shift(t) : 0)-z
      for(let j=0;j<=steps;j++) {
        const k=i*stride+j, x=profileX[k], lateral=profileZ[k]+side
        const dy=rise?rise(t,cos[j]):0
        coords.setXYZ(k,center.x+m[0]*x+m[4]*dy+m[8]*lateral,
          center.y+m[1]*x+m[5]*dy+m[9]*lateral,center.z+m[2]*x+m[6]*dy+m[10]*lateral)
      }
    })
    shape?.()
  }
  const bend = () => {
    if(shape?.beforeBend?.()===false)return
    if(shape?.bend)shape.bend()
    else bendRows()
    coords.needsUpdate = true
    refreshNormals(g)
    const n=g.getAttribute('normal')
    // The two ends of the UV strip occupy the same line.
    for(let i=0;i<count;i+=stride){
      const k=i+steps
      const x=n.getX(i)+n.getX(k), y=n.getY(i)+n.getY(k), z=n.getZ(i)+n.getZ(k)
      const l=Math.hypot(x,y,z) || 1
      n.setXYZ(i,x/l,y/l,z/l)
      n.setXYZ(k,x/l,y/l,z/l)
    }
    shape?.finishNormals?.(n)
    refreshBounds(g)
  }
  // The sock needs only its positions for the sole press. Its normals
  // follow that press. The legs run bend() with the first actual pose.
  if(!hinges.length)bendRows()
  return bend
}

// Optional render-only finishers act on the mesh before normals are
// calculated. A measuring rig can use exactly the original surfaces.
export function createAthlete(finish) {
  const rig=createSkeleton(finish,addBody,(base,thigh,knee,ankle,s)=>
    addLeg(base,thigh,knee,ankle,s,{loft,bump,smooth,node,cloth,finish}))
  const {root,applyPose}=rig
  // Record the garment and skin coordinates once with the arms at rest.
  // They follow the same vertices through bends and twists in the editor.
  // The live renderer captures its own fitted study in shadeAthlete.
  if(finish?.deferStudy)return rig
  if(!finish?.contactsOnly){
    applyPose(stance)
    root.traverse(mesh=>{
      if(!mesh.isMesh || !mesh.material.userData.studySurface)return
      const g=mesh.geometry
      g.setAttribute('study',g.attributes.position.clone().applyMatrix4(mesh.matrixWorld))
      g.setAttribute('studyNormal',g.attributes.normal.clone().transformDirection(mesh.matrixWorld))
    })
  }
  applyPose()
  return rig
}
