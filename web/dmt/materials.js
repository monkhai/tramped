import * as T from 'three'
import {rigidBox} from '../visuals/box.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {bedWidth,penaltyStart,penaltyEnd,endBand} from './course.js'
import {fabricLength,hem,frameWidth} from './dimensions.js'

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
// All parts of a merged batch must be indexed. Extrusions and flat
// faces arrive with independent corners that must retain their normals.
export function indexed(g){
  if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i))
  return g
}
export function batch(root){
  // All rigid hardware is submitted once per material, including the
  // chain links. The moving sheet and foam cover stay independent.
  const batches=new Map()
  function add(g,m){
    const group=batches.get(m)??[]
    group.push(indexed(g))
    batches.set(m,group)
    return g
  }
  function box(x,y,z,w,h,d,m,r=0,a=0){
    const g=rigidBox(w,h,d,2,r)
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
  // One pixel per millimetre. Overlapping 6 mm nylon tapes leave real
  // openings between them. Dye only the strands inside the red markings.
  const map=paint(fabricLength*1000,bedWidth*1000,(c,w,h)=>{
    const pitch=20,tape=6
    c.fillStyle='#fffefb'
    for(let x=0;x<w;x+=pitch)c.fillRect(x+7,0,tape,h)
    for(let y=0;y<h;y+=pitch)c.fillRect(0,y+7,w,tape)
    for(let x=0;x<w;x+=pitch)for(let y=0;y<h;y+=pitch){
      c.fillStyle='#352c2a24'
      if((x+y)%(2*pitch))c.fillRect(x+7,y+5,tape,2)
      else c.fillRect(x+5,y+7,2,tape)
    }
    c.globalCompositeOperation='source-atop'
    c.fillStyle='#d64037'
    const edge=hem*1000
    for(const x of [edge,w-edge-endBand*1000])c.fillRect(x,0,endBand*1000,h)
    c.fillRect(edge+penaltyStart*1000,0,(penaltyEnd-penaltyStart)*1000,h)
    // The longitudinal stripes sit inboard of the white attachment strips.
    for(const y of [70,h-130])c.fillRect(edge,y,w-2*edge,60)
    c.globalCompositeOperation='source-over'
    c.fillStyle='#f7f5f2'
    for(const y of [0,h-15])c.fillRect(0,y,w,15)
    for(const x of [0,w-edge])c.fillRect(x,0,edge,h)
    c.strokeStyle='#b5b3b1'
    c.setLineDash([5,4])
    c.strokeRect(7,6,w-14,h-12)
  })
  return satin(0xffffff,{map,side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,roughness:.89})
}

// The steel legs have a narrow reflection of the windows above the
// horizon. Use the world ray so it stays put as the camera orbits.
export function galvanized(){
  const mat=satin(0xbfc5cc,{roughness:.34,metalness:.67})
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
      #ifdef TRAMPED_HALL
      outgoingLight+=hallSteel(ray,normal,geometryViewDir,material);
      #else
      vec3 room=mix(vec3(.49,.46,.42),vec3(.027,.038,.058),smoothstep(-.92,.04,ray.y));
      room+=.37*exp(-48.*pow(abs(ray.y+.48),2.));
      float pane=smoothstep(.065,.25,ray.y)*(1.-smoothstep(.43,.72,ray.y));
      room+=vec3(.59,.62,.66)*pane*(.64+.36*abs(ray.z));
      outgoingLight+=room+.16*smoothstep(.55,1.,ray.y);
      #endif
      #include <opaque_fragment>
    `)
  }
  return mat
}

// Tension at the bound edges leaves short folds in the blue vinyl.
// Sample in metres so the long flat cover and the incline match at the joint.
function padVinyl(bumpMap,color=0x034ba7){
  const mat=satin(color,{bumpMap,bumpScale:.003,roughness:.74})
  mat.userData.cover=true
  mat.onBeforeCompile=shader=>{
    const varying='varying vec3 panel;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npanel=position;')
    shader.fragmentShader=varying+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float z=abs(panel.z);
        float edge=min(z-${bedWidth/2},${frameWidth/2}-z);
        float wave=sin(123.*panel.x+sin(36.*z)+.63*sin(87.*panel.x+39.*z));
        float seam=1.-smoothstep(.0008,.0017+fwidth(edge),abs(edge-.013));
        #ifdef TRAMPED_HALL
        seam*=min(1.,.0025/max(.0001,fwidth(edge)));
        #endif
        float lip=exp(-max(0.,edge)*46.);
        float dye=sin(53.*panel.x+7.*z)*.014+sin(17.*z)*.016;
        if(panel.y>.3){
          diffuseColor.rgb*=1.+dye+.062*wave*lip-.22*seam;
        }
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        #ifdef TRAMPED_HALL
        float pull=sin(42.*panel.x+19.*z+1.3*sin(23.*panel.x));
        float highlight=.0031*pull*exp(-max(.0,edge)*15.)+.0016*wave*lip-.0009*seam;
        highlight+=.0012*cos(panel.x*11.+z*8.);
        normal=perturbNormalArb(-vViewPosition,normal,coverSlope(vViewPosition,highlight),faceDirection);
        #endif
      `)
      .replace('#include <opaque_fragment>',`
        float polish=exp(-pow(abs(edge-.019)*62.,2.));
        if(panel.y>.3)outgoingLight+=vec3(.009,.022,.039)*polish*(.7+.30*wave);
        outgoingLight*=vec3(.41,.92,1.);
        #include <opaque_fragment>
      `)
  }
  return mat
}

export function labelTexture(){
  return paint(512,112,(c,w,h)=>{
    c.fillStyle='#ffbb24'
    c.fillRect(0,0,w,h)
    c.fillStyle='#15295c'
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
export function materials(entry,shadow=shadowMap()){
  const bumpMap=vinyl()
  const cloth=(color,roughness=.54)=>satin(color,{bumpMap,bumpScale:.0031,roughness})
  return {
    webbing:weave(),pad:padVinyl(bumpMap,entry?.pad),piping:satin(0x123a79),cord:satin(0xf4ebe5),
    blue:cloth(entry?.pad??0x183c94),navy:cloth(0x0d2764),tape:cloth(0x214ca8),seam:satin(0x3159a9),
    rubber:satin(0x162342),aluminium:galvanized(),
    steel:satin(0x82919d,{roughness:.28,metalness:.57}),
    foam:cloth(entry?.mat??0x19428e,.74),label:labelTexture(),shadow,bumpMap
  }
}
