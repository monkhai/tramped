import * as T from 'three'

const {sin, cos, PI} = Math
const {smoothstep, lerp} = T.MathUtils
const vec = () => new T.Vector3()

// The cut is defined in the neck's own space, with +X toward the nose.
// Leave the short temple hair and the lowest part of the fade on the scalp.
export function hairline({x,y,z}) {
  const nape = smoothstep(x,-.043,-.021)
  const temple = smoothstep(x,.017,.038)
  const front = smoothstep(x,.042,.085)
  const edge = .087 + nape*.115 - temple*.014 + front*.046
  return y - edge + .0019*sin(z*155+1.6) + .0016*sin(x*263+z*87)
}
function cut(p) {
  const {x,y}=p, gap=hairline(p)
  const nape=smoothstep(x,-.043,-.021), front=smoothstep(x,.042,.085)
  if(gap<0)return 0
  const top = smoothstep(y,.175,.244)
  const fade = smoothstep(gap,0,.054)*(1-nape*.43)
  return .32 + .68*Math.max(top,fade,front*.86)
}

// Sample the real triangles instead of fitting a second ellipsoid. Use a
// smaller spacing for short hairs. The front row gets priority so there are
// always some curls framing the forehead.
function scalp(geometry, random, spacing) {
  const {position,normal} = geometry.attributes
  const index = geometry.index.array
  const candidates=[]
  const get = (attr,i) => vec().fromBufferAttribute(attr,i)
  for(let i=0;i<index.length;i+=3) {
    const a=index[i], b=index[i+1], c=index[i+2]
    if(Math.max(position.getY(a),position.getY(b),position.getY(c))<.077)continue
    const origin=get(position,a), u=get(position,b).sub(origin), v=get(position,c).sub(origin)
    const count = vec().crossVectors(u,v).length()*55000 + random()
    for(let j=1; j<=count;j++) {
      const r=Math.sqrt(random()), t=r*random(), s=r-t
      const p=origin.clone().addScaledVector(u,s).addScaledVector(v,t)
      const size=cut(p)
      if(!size)continue
      const n=get(normal,a).multiplyScalar(1-r).addScaledVector(get(normal,b),s)
        .addScaledVector(get(normal,c),t).normalize()
      const fringe = p.x>.073 && p.y<.23 && Math.abs(p.z)<.058
      candidates.push({p,n,size,order:random()-(fringe?1:0)})
    }
  }
  const roots=[]
  candidates.sort((a,b)=>a.order-b.order)
  for(const next of candidates) {
    const blocked = roots.some(({p,size})=>
      next.p.distanceToSquared(p)<(spacing*(.005+.0042*(size+next.size)))**2)
    if(!blocked)roots.push(next)
  }
  return roots
}

// Thin bands follow the curve of each lock. A little wandering of the fibers
// removes the straight lines that a tiled cylindrical texture would produce.
function fibers(random) {
  const width=128, height=64
  const data = new Uint8Array(width*height*4)
  const shades=Array.from({length:width},()=>random())
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const t=2*PI*y/height
    const u=x+2*sin(t+x*.035)+.65*cos(2*t+x*.1)
    const j=Math.floor(u), a=(j+width)%width
    const strand=lerp(shades[a],shades[(a+1)%width],u-j)
    const value=146+74*strand+15*sin(u*PI/8)+18*random()
    const i=4*(x+width*y)
    data[i]=data[i+1]=data[i+2]=value
    data[i+3]=255
  }
  const map=new T.DataTexture(data,width,height)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

// Each lock grows out from the root, arcs across the head, then gathers
// toward its own center. The bend axis and flattening vary from lock to lock.
function curl({p,n,size}, random, {xyz,normals,rgb,uv,indices},body,volume) {
  const angle=2*PI*random()
  const a=vec().set(cos(angle),.42+random()*.38,sin(angle))
  const across=vec().crossVectors(a,n).normalize()
  const along=vec().crossVectors(n,across)
  const sign=random()<.5?-1:1
  const radius=(.008+.005*random())*size*(1+(body-1)*smoothstep(p.y,.16,.231))
  const width=radius*(.55+random()*.23+.34*volume)
  const lift=radius*(.55+random()*.39+.26*volume)
  const pitch=.4+.67*random()
  const arc=sign*PI*(1.51+random()*.94-.76*volume)
  const steps = size>.69?17:12, sides=size>.69?8:6
  const tint = new T.Color(0x493229).multiplyScalar(.72+random()*.52)
  const offset=random()
  const centers=[]
  for(let i=0;i<=steps;i++) {
    const t=i/steps, theta=arc*t
    const r=radius*(1.32-.94*t)*(.94+.11*sin(3*theta+angle))*(1-.31*volume)
    const depth=lift*(1.23*sin(PI*t*.85)-.23)+.3*r*sin(theta+.56)
    centers.push(p.clone().addScaledVector(along,r*cos(theta))
      .addScaledVector(across,r*sin(theta)*pitch).addScaledVector(n,depth))
  }
  const tangent=vec(), side=vec(), up=vec(), dir=vec(), point=vec()
  for(let i=0;i<=steps;i++) {
    const t=i/steps
    tangent.subVectors(centers[Math.min(steps,i+1)],centers[Math.max(i-1,0)]).normalize()
    side.crossVectors(tangent,n).normalize()
    up.crossVectors(side,tangent)
    const w=width*(.045+.955*smoothstep(t,0,.24))*(1-.97*smoothstep(t,.61+.08*volume,1))
    const value=.48+.52*sin(t*PI)
    for(let j=0;j<=sides;j++) {
      const k=xyz.length/3, theta=j*2*PI/sides
      dir.copy(up).multiplyScalar(cos(theta)).addScaledVector(side,sin(theta))
      const thickness=w*(1+.09*cos(3*theta+t*3+angle))
      point.copy(centers[i]).addScaledVector(dir,thickness)
      xyz.push(point.x,point.y,point.z)
      normals.push(dir.x,dir.y,dir.z)
      const occ=value*(.72+.28*dir.dot(n))
      rgb.push(tint.r*occ,tint.g*occ,tint.b*occ)
      uv.push(j/sides+offset+t*.17,t)
      if(i&&j)indices.push(k-sides-2,k-sides-1,k-1,k-sides-1,k,k-1)
    }
  }
}

export function addHair(neck,geometry,{spacing=1,body=1,volume=0}={}) {
  let seed=1729
  function random() {
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/4294967296
  }
  const buffers={xyz:[],normals:[],rgb:[],uv:[],indices:[]}
  const roots=scalp(geometry,random,spacing)
  for(const root of roots)curl(root,random,buffers,body,volume)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(buffers.xyz,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(buffers.normals,3))
  g.setAttribute('color',new T.Float32BufferAttribute(buffers.rgb,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(buffers.uv,2))
  g.setIndex(buffers.indices)
  const map=fibers(random)
  const hair=new T.Mesh(g,new T.MeshStandardMaterial({
    vertexColors:true, map, roughness:.55,bumpMap:map,bumpScale:.00028,
  }))
  hair.name='Curls'
  hair.castShadow=hair.receiveShadow=true
  neck.add(hair)
  return hair
}
