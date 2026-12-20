import * as T from 'three'
import {attachFace} from '../../../pose/face.js'
const {smoothstep:s}=T.MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// Retain a blank facial plane. Round the mandibular angle and soften
// the point where the jaw and nape meet the upper end of the neck.
function refine(g){
  const {position:p,color:c}=g.attributes
  for(let i=0;i<p.count;i++){
    let x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    const side=Math.abs(z),front=s(x,.025,.112)
    const chin=bell(y-.062,.032)*front
    const jaw=bell(y-.077,.044)*s(side,.024,.064)
    const hair=s(y,.18,.244)
    const nape=(1-s(x,-.055,.016))*(1-s(y,.071,.153))
    const crown=bell(y-.195,.064)
    const throat=1-s(y,.041,.115)
    x+=.003*chin-.004*jaw+.002*crown*front-.006*nape
    y+=.0068*jaw-.005*chin+.004*hair
    z*=1-.098*chin-.056*jaw+.033*crown+.07*nape
    const warmth=(1-.13*throat-.08*s(side,.051,.077)*front
      -.075*bell(y-.205,.023)+.06*bell(y-.151,.059)*front)
    c.setXYZ(i,c.getX(i)*warmth*1.07,c.getY(i)*warmth*1.054,c.getZ(i)*warmth*1.02)
    p.setXYZ(i,x,y,z)
  }
  g.computeVertexNormals()
  g.computeBoundingSphere()
}

function ear(sign){
  const points=[],colors=[],indices=[],n=42,rings=18
  for(let i=0;i<=rings;i++)for(let j=0;j<n;j++){
    const r=Math.max(.001,i/rings),a=j*2*Math.PI/n
    const u=Math.cos(a)*r,h=Math.sin(a)*r
    const rim=bell(r-.78,.142)*(1-.42*s(u,.16,.98))
    const inner=bell(r-.437,.136)*s(h,-.68,.05)
    const concha=bell(u-.13,.381)*bell(h+.12,.408)
    const lobe=bell(h+.58,.38)
    const edge=s(r,.81,.999)
    const x=.016+.019*u*(1+.18*h)-.006*h
    const y=.148+.032*h
    const z=.082-.021*edge+.006*rim+.004*inner-.006*concha-.005*u+.002*lobe
    points.push(x,y,z*sign)
    const light=.81+.19*rim+.17*inner-.33*concha-.22*edge+.063*lobe
    colors.push(.63*light,.27*light,.124*light)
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
  const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.72}))
  m.name='Ear'
  m.castShadow=m.receiveShadow=true
  return m
}

export function fitHead(neck){
  attachFace(neck,refine)
  const hair=neck.children.find(m=>m.name==='Curls')
  hair.material.roughness=.43
  hair.material.bumpScale=.00042
  hair.material.color.setRGB(.84,.76,.70)
  const face=neck.children.find(m=>m.name==='Featureless study head')
  face.material.roughness=.62
  neck.add(ear(1),ear(-1))
}
