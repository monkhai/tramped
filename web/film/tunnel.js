import {Float32BufferAttribute} from 'three'
import {championship as room,chart,hallAtlas} from './format.js'

// competition.py omits seven chairs across the first eight rows.
// Row seven meets the underside of the lintel to within 7 mm.
const half=7*.54/2,going=.82,rise=.345,step=.62
const height=step+7*rise,throat=7*going
const jamb=half-.058-.18/2,reveal=8*going-.41-.42/2
const curtain=9.39,hem=-.72+2.32/2,back=11.14-.167/2

// Local x runs along the row, d runs into the stand. Project from the
// original bake eye (1.8,3.85,11), even when sourcing a different bay.
function bay(side,centre){
  const [u,v,w,h]=chart(hallAtlas,side<0?'left':side?'right':'front')
  const edge=side?room.half:room.rear,base=side?29.4:17.5
  const eye=side?side*1.8:-11
  function point(x,y,d){
    return side?[side*(base+d),y,centre+side*x]:[centre+x,y,-base-d]
  }
  function plate(x,y,d){
    const t=(edge-eye)/(base+d-eye)
    const along=side?11+(centre+side*x-11)*t:1.8+(centre+x-1.8)*t
    const s=side?(side<0?room.near-along:along+room.rear)/(room.near+room.rear):
      .5+along/(2*room.half)
    return [u+w*s,v+h*(3.85+(y-3.85)*t)/room.top]
  }
  return {side,centre,point,plate,start:edge-base}
}

// Cut the actual triangles, including the diagonals that cross a jamb.
// The opening stops on a whole mesh row so only the two sides need cuts.
function cut(geometry,bays,positions,uv,indices){
  const {position}=geometry.attributes,old=geometry.index.array
  function outside(a,b,c,axis,edge,sign){
    const polygon=[]
    let i=c
    for(const j of [a,b,c]){
      const p=positions[3*i+axis]-edge,q=positions[3*j+axis]-edge
      if(p*q<0){
        const t=p/(p-q)
        polygon.push(positions.length/3)
        for(const [data,n] of [[positions,3],[uv,2]]){
          for(let k=0;k<n;k++)data.push(data[n*i+k]*(1-t)+data[n*j+k]*t)
        }
      }
      if(sign*q>=0)polygon.push(j)
      i=j
    }
    for(let k=2;k<polygon.length;k++)indices.push(polygon[0],polygon[k-1],polygon[k])
  }
  triangles:for(let i=0;i<old.length;i+=3){
    const a=old[i],b=old[i+1],c=old[i+2]
    if(Math.max(position.getY(a),position.getY(b),position.getY(c))<=height+1e-5){
      for(const {side,centre} of bays){
        const axis=side?2:0,lo=centre-half,hi=centre+half
        const x=positions[3*a+axis],y=positions[3*b+axis],z=positions[3*c+axis]
        if(Math.max(x,y,z)<=lo||Math.min(x,y,z)>=hi)continue
        if(side?side*position.getX(a)<room.half:position.getZ(a)>-room.rear)continue
        outside(a,b,c,axis,lo,-1)
        outside(a,b,c,axis,hi,1)
        continue triangles
      }
    }
    indices.push(a,b,c)
  }
}

// The head-on left return shows the floor and masking hidden by the
// near jamb in the oblique plates. Each rear bay sees the opposite side
// lining clearly. Use those views to fill surfaces revealed by tracking.
function passage(b,[west,east,headOn],timber,vertex,indices){
  function face(...points){
    for(let i=2;i<points.length;i++)indices.push(points[0],points[i-1],points[i])
  }
  function floor(x,d){
    // Inset the samples from the steel posts and the foot of the curtain.
    const s=d>curtain?Math.max(hem+.1,x):x
    return vertex(b.point(x,0,d),headOn.plate(.96*s,0,Math.max(0,d-.12)))
  }
  function wall(x,y,d){
    // Leave the two lamp images out of the backing. They move separately.
    return vertex(b.point(x,y,d),headOn.plate(x,Math.max(.07,Math.min(2.76,y)),d))
  }
  for(const side of [-1,1]){
    const x=side*half,inner=side*jamb,source=side<0?west:east
    function lining(y,d){
      return vertex(b.point(x,y,d),source.plate(x,Math.max(.055,y),d))
    }
    function panel(...points){face(...(side<0?points:points.reverse()))}
    panel(lining(0,b.start),lining(0,0),lining(step/2,0))
    for(let j=0;j<7;j++){
      const d=j*going,y=step+j*rise
      panel(lining(0,d),lining(0,d+going),lining(y+rise,d+going),lining(y,d))
    }
    panel(wall(x,0,throat),wall(inner,0,reveal),wall(inner,height,reveal),wall(x,height,throat))
    panel(wall(inner,0,reveal),wall(inner,0,back),wall(inner,height,back),wall(inner,height,reveal))
  }
  // Short strips preserve the perspective of the carpet in the atlas.
  let last=b.start
  let width=half
  for(const d of [1,2,3,4,5,throat,reveal,7,8,curtain]){
    const next=d<reveal?half:jamb
    face(floor(-width,last),floor(width,last),floor(next,d),floor(-next,d))
    last=d
    width=next
  }
  face(floor(hem,curtain),floor(jamb,curtain),floor(jamb,back),floor(hem,back))
  face(wall(-jamb,0,curtain),wall(hem,0,curtain),wall(hem,height,curtain),wall(-jamb,height,curtain))
  face(wall(hem,0,curtain),wall(hem,0,back),wall(hem,height,back),wall(hem,height,curtain))
  face(wall(hem,0,back),wall(jamb,0,back),wall(jamb,height,back),wall(hem,height,back))
  face(wall(-half,height,throat),wall(-half,height,back),wall(half,height,back),wall(half,height,throat))

  // The two opal strips are at different depths under the bridge. Keep
  // the light in the same atlas and let the lintel occlude it naturally.
  if(!timber){
    const light=(x,y)=>vertex(b.point(x,y,6.24),headOn.plate(x,y,6.24))
    face(light(-1.65,2.87),light(-1.03,2.87),light(-1.03,3),light(-1.65,3))
  }
  const end=8.584-1.247/2,far=end+1.247,edge=1.63-.098/2
  const strip=(d,y)=>vertex(b.point(edge,y,d),east.plate(edge,y,d))
  face(strip(end,2.89),strip(end,2.96),strip(far,2.96),strip(far,2.89))
  const cap=(x,y)=>vertex(b.point(x,y,end),headOn.plate(x,y,end))
  face(cap(edge,2.89),cap(edge+.098,2.89),cap(edge+.098,2.96),cap(edge,2.96))
}

// Append to the indexed wall before upholstery colours are assigned.
// No extra draw, material, texture or camera-dependent update.
export function openTunnels(geometry,type){
  if(type!=='bowl'&&type!=='timber')return
  const timber=type==='timber'
  const bays=[bay(0,timber?-16.8:-8.4),bay(0,timber?8.4:16.8),bay(-1,11.9),bay(1,-4.9)]
  const positions=Array.from(geometry.attributes.position.array)
  const uv=Array.from(geometry.attributes.uv.array),indices=[]
  function vertex(point,texel){
    uv.push(...texel)
    return positions.push(...point)/3-1
  }
  cut(geometry,bays,positions,uv,indices)
  for(const b of bays)passage(b,bays,timber,vertex,indices)
  geometry.setIndex(indices)
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.deleteAttribute('normal')
  geometry.computeVertexNormals()
}
