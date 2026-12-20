import * as T from 'three'
import {addHair,hairline} from './hair.js'

// The breadth, jaw and crown are sampled from the fitted HM08 head (mm).
// Omit the eye sockets, mouth, ears and nose altogether for silhouette review.
// Rows are height, back, front and half-width relative to the neck joint.
const sections=[
  [12,-17,21,15],[19,-38,34,38],[30,-46,43,45],
  [38,-50,58,47],[44,-51,74,50],[50,-52,89,54],[62,-54,108,62],
  [74,-56,117,67],[86,-59,119,70],[115,-68,120,76],[146,-84,120,78],
  [175,-91,119,79],[203,-92,117,78],[225,-86,112,76],
  [245,-73,104,67],[261,-52,91,53],[272,-20,59,30],[275,16,16,0]
]

export function blankHead(){
  const curve=cols=>new T.CatmullRomCurve3(sections.map(row=>new T.Vector3(...cols.map(i=>row[i]))),false,'catmullrom')
  const outline=curve([0,1,2]), breadth=curve([0,3,2])
  const pos=[],rgb=[],idx=[],around=96,rows=96
  const skin=new T.Color(.61,.291,.147),scalp=new T.Color(0x302019)
  const p=new T.Vector3(),c=new T.Color()
  for(let i=0;i<=rows;i++){
    const {x:h,y:back,z:front}=outline.getPoint(i/rows)
    const width=breadth.getPoint(i/rows).y
    for(let j=0;j<around;j++){
      const a=j*2*Math.PI/around,co=Math.cos(a),sn=Math.sin(a)
      // A broad, unbroken plane curves softly into the temples and jaw.
      const flat=.41*T.MathUtils.smoothstep(h,35,73)*(1-T.MathUtils.smoothstep(h,185,231))
      const profile=co>0?co*(1+flat*sn*sn):co
      p.set((front+back+(front-back)*profile)/2000,h/1000,width*sn/1000)
      const tint=T.MathUtils.smoothstep(hairline(p),.002,.012)
      c.copy(skin).multiplyScalar(.89+.11*T.MathUtils.smoothstep(h,35,69)).lerp(scalp,tint)
      pos.push(p.x,p.y,p.z)
      rgb.push(c.r,c.g,c.b)
      if(i){
        const a=(i-1)*around+j,b=(i-1)*around+(j+1)%around
        idx.push(a,a+around,b)
        if(i!==rows)idx.push(b,a+around,b+around)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export function attachFace(neck,finish,hairStyle){
  const g=blankHead()
  finish?.(g)
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.81}))
  mesh.castShadow=mesh.receiveShadow=true
  mesh.name='Featureless study head'
  neck.add(mesh)
  addHair(neck,g,hairStyle)
}
