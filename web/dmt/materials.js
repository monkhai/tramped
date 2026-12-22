import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {bedLength,penaltyStart,penaltyEnd,endBand} from './course.js'

export const V=T.Vector3
export const up=new V(0,1,0)
export const satin=(color,opts={})=>new T.MeshStandardMaterial({color,roughness:.66,...opts})
export function geometry(root,shape,mat,shadow=true){
  const object=new T.Mesh(shape,mat)
  object.castShadow=shadow
  object.receiveShadow=true
  root.add(object)
  return object
}
export function batch(root){
  // All rigid hardware is submitted once per material, including the
  // chain links. The moving sheet and foam cover stay independent.
  const batches=new Map()
  function add(g,m){
    const group=batches.get(m)??[]
    group.push(g.index?g.toNonIndexed():g)
    batches.set(m,group)
    return g
  }
  function box(x,y,z,w,h,d,m,r=0,a=0){
    const g=r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d)
    return add(g.rotateZ(a).translate(x,y,z),m)
  }
  function tube(path,r,mat,segments=16,sides=10){
    const curve=new T.CatmullRomCurve3(path)
    return add(new T.TubeGeometry(curve,segments,r,sides,false),mat)
  }
  function rod(a,b,r,m,n=10){
    const diff=b.clone().sub(a),mid=a.clone().lerp(b,.5)
    const g=new T.CylinderGeometry(r,r,diff.length(),n)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,diff.normalize()))
    return add(g.translate(mid.x,mid.y,mid.z),m)
  }
  function flush(){
    for(const [m,parts] of batches){
      geometry(root,mergeGeometries(parts),m)
      for(const g of parts)g.dispose()
    }
    batches.clear()
  }
  return {add,box,tube,rod,flush}
}
function randoms(){
  let seed=386527
  return ()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
}
export function paint(w,h,fn,color=true){
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  fn(canvas.getContext('2d'),w,h,randoms())
  const map=new T.CanvasTexture(canvas)
  if(color)map.colorSpace=T.SRGBColorSpace
  map.anisotropy=8
  return map
}
export function vinyl(){
  const map=paint(512,512,(c,w,h,r)=>{
    c.fillStyle='#848484'
    c.fillRect(0,0,w,h)
    for(let i=0;i<44;i++){
      const x=r()*w,y=r()*h,l=12+r()*130
      const grad=c.createLinearGradient(x,y,x+l,y+12)
      grad.addColorStop(0,'#81818100')
      grad.addColorStop(.5,'#49494966')
      grad.addColorStop(1,'#81818100')
      c.strokeStyle=grad
      c.lineWidth=.6+r()*2
      c.beginPath()
      c.moveTo(x,y)
      c.quadraticCurveTo(x+l*.3,y+r()*21,x+l,y+12)
      c.stroke()
    }
    const pixels=c.getImageData(0,0,w,h)
    const a=pixels.data
    for(let i=0;i<a.length;i+=4)a[i]=a[i+1]=a[i+2]=a[i]+r()*24-12
    c.putImageData(pixels,0,0)
  },false)
  map.wrapS=map.wrapT=T.RepeatWrapping
  return map
}
export function weave(){
  // 6 mm light nylon straps, with the red dye across the entire warp and
  // weft. Mipmaps average the open space between strands in the side view.
  const unit=12
  const cols=195,rows=63
  const map=paint(cols*unit,rows*unit,(c,w,h)=>{
    c.fillStyle='#98918b40'
    c.fillRect(0,0,w,h)
    for(let i=0;i<cols;i++){
      const s=bedLength*(i+.5)/cols
      const dyed=s<=endBand||s>=bedLength-endBand||(s>=penaltyStart&&s<=penaltyEnd)
      c.fillStyle=dyed?'#de392d':'#fffcf3'
      c.fillRect(i*unit,0,5.1,h)
      for(let j=0;j<rows;j++){
        c.fillStyle=dyed?'#d44338':'#f8f5ee'
        c.fillRect(i*unit,j*unit,unit,5.1)
        c.fillStyle=(i+j)%2?'#392a2819':'#ffffff18'
        c.fillRect(i*unit,j*unit,5,5)
      }
    }
    for(const sign of [-1,1]){
      const y=sign<0?0:h-14
      c.fillStyle='#f5f1e7'
      c.fillRect(0,y,w,14)
      c.fillStyle='#bbafa3'
      c.fillRect(0,y+5,w,1.3)
    }
    for(const x of [0,w-17]){
      c.fillStyle='#fffaf1'
      c.fillRect(x,0,17,h)
    }
  })
  return satin(0xffffff,{map,side:T.DoubleSide,transparent:true,depthWrite:false,roughness:.89})
}
export function labelTexture(entry){
  return paint(512,112,(c,w,h)=>{
    c.fillStyle=entry?.pad??'#ffd063'
    c.fillRect(0,0,w,h)
    c.fillStyle=entry?'#f5faff':'#15295c'
    c.font='italic 950 81px Arial'
    c.textAlign='center'
    c.fillText('TRAMPED',w/2,85)
    c.fillRect(17,21,7,h-42)
    c.fillRect(w-24,21,7,h-42)
  })
}
export function shadowMap(){
  return paint(256,256,c=>{
    const g=c.createRadialGradient(128,128,0,128,128,128)
    g.addColorStop(0,'#100b20e0')
    g.addColorStop(.45,'#140c1d80')
    g.addColorStop(1,'#100f2000')
    c.fillStyle=g
    c.fillRect(0,0,256,256)
  })
}
export function decal(root,map,w,d,x,y,z,angle=-Math.PI/2,opacity=1){
  const mat=new T.MeshBasicMaterial({map,transparent:true,opacity,depthWrite:false})
  const obj=geometry(root,new T.PlaneGeometry(w,d).rotateX(angle),mat,false)
  obj.position.set(x,y,z)
  return obj
}
export function materials(entry){
  const bumpMap=vinyl()
  const cloth=(color,roughness=.54)=>satin(color,{bumpMap,bumpScale:.0031,roughness})
  return {
    blue:cloth(entry?.pad??0x183c94),navy:cloth(0x0d2764),tape:cloth(0x214ca8),seam:satin(0x3159a9),
    rubber:satin(0x162342),aluminium:satin(0xc4cdd0,{roughness:.35,metalness:.39}),
    steel:satin(0x82919d,{roughness:.28,metalness:.57}),
    foam:cloth(entry?.mat??0x19428e,.74),label:labelTexture(entry),shadow:shadowMap(),bumpMap
  }
}
