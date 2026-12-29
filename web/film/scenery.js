import {Color,Vector3} from 'three'

// Printed rectangles in the perimeter atlas. Coordinates start at the
// upper left of the image. Unprinted steel and foam share its white chip.
export const atlasW=2048,atlasH=1024
export const chip=[2038/atlasW,1-186/atlasH]
export const soffit=[1926,8,92,142],vinyl=[1926,162,92,112],gate=[1926,288,92,78]
export const backdrop=[12,396,1132,480],valance=[12,902,1132,108]
// St Petersburg wraps around the two wings. Keep all three prints
// inside the normal end screen, with gutters between the crops.
export const mural={centre:[12,396,752,480],left:[776,396,368,234],right:[776,642,368,234]}
export const resultsPanel=[1168,590,384,200]
export const reversePanel=[1168,586,576,116]
export const officials=[1168,400,864,174]
// One mirrored quarter, 108 by 54 pitches, with two pitches of bleed.
export const web=[1172,828,336,174],badge=[1520,833,132,39]
export const grip=[1520,891,132,40],pivotCap=[1520,951,56,56]
export const banner=n=>[1678+61*(n%6),828+32*Math.floor(n/6),54,27]

const tint=new Color(),up=new Vector3(0,1,0)
export const rgb=(hex,gain=1)=>tint.set(hex).multiplyScalar(gain).toArray()
export const shade=(c,f)=>[c[0]*f,c[1]*f,c[2]*f]

// A court contains a few thousand short straight edges and small padded
// volumes. Bake broad light, edge roll and contact into their vertices at
// assembly. No per-object meshes, poses, shadow maps or update functions.
export function scenery(solid,contact){
  function face(a,b,c,d,dye,rect,light=[.73,.73,1,1],portrait=0){
    const points=[a,b,c,d]
    const crown=rect===vinyl&&a[1]>.32
    let first
    for(let i=0;i<4;i++){
      const uv=rect?[(rect[0]+(i===1||i===2?rect[2]:0))/atlasW,
        1-(rect[1]+(i<2?rect[3]:0))/atlasH]:chip
      const n=solid.point(points[i],shade(dye,light[i]),uv,i===1||i===2?portrait:-portrait,
        crown?up:null,.047)
      if(!i)first=n
    }
    solid.quad(first,first+1,first+2,first+3)
  }
  // Keep the fabric at its true height so rails and floor markings
  // remain visible through it as the shot moves along the apparatus.
  function gauze(x,y,z,w,d,colour){
    const [u,v,width,height]=web
    for(const sx of [-1,1])for(const sz of [-1,1]){
      let first
      for(const [i,j] of [[0,0],[1,0],[1,1],[0,1]]){
        const uv=[(u+6+i*(width-12))/atlasW,1-(v+6+j*(height-12))/atlasH]
        const n=contact.point([x+sx*i*w/2,y,z+sz*j*d/2],colour,uv)
        first??=n
      }
      if(sx===sz)contact.quad(first,first+3,first+2,first+1)
      else contact.quad(first,first+1,first+2,first+3)
    }
  }
  function front(x,y,z,w,h,dye,rect,light){
    const l=x-w/2,r=x+w/2
    face([l,y,z],[r,y,z],[r,y+h,z],[l,y+h,z],dye,rect,light)
  }
  function top(x,y,z,w,d,dye,rect,light=[1,1,.91,.91]){
    const l=x-w/2,r=x+w/2,a=z+d/2,b=z-d/2
    face([l,y,a],[r,y,a],[r,y,b],[l,y,b],dye,rect,light)
  }
  function box(x,y,z,w,h,d,dye){
    const l=x-w/2,r=x+w/2,a=z+d/2,b=z-d/2,t=y+h
    const base=[[l,y,a],[r,y,a],[r,y,b],[l,y,b]]
    const upper=[[l,t,a],[r,t,a],[r,t,b],[l,t,b]]
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      face(base[i],base[j],upper[j],upper[i],shade(dye,[.78,.66,.52,.67][i]))
    }
    face(...upper,dye,null,[1.08,1,.95,1.02])
    if(y>.05)face(base[3],base[2],base[1],base[0],shade(dye,.35))
  }
  // The small highlight is part of the metal tube's section. Leave
  // a dark cool return below it, even on legs the camera sees edge-on.
  function rod(start,end,r,dye,sides=6,polished=false){
    const axis=new Vector3().subVectors(new Vector3(...end),new Vector3(...start)).normalize()
    const u=new Vector3().crossVectors(axis,Math.abs(axis.y)>.95?new Vector3(0,0,1):new Vector3(0,1,0)).normalize()
    const v=new Vector3().crossVectors(axis,u)
    const radial=new Vector3()
    let first
    for(let i=0;i<sides;i++){
      const a=2*Math.PI*i/sides
      radial.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v,Math.sin(a))
      // A pair of narrow white reflections separated by the dark
      // horizon keeps the folding legs readable at a few pixels wide.
      const light=polished?
        .16+.98*Math.max(0,.81*radial.y+.56*radial.z-.16*radial.x)**6+
          .54*Math.max(0,-.93*radial.y-.34*radial.x)**6:
        .46+.30*radial.y+.83*Math.max(0,radial.z*.72-radial.x*.33+.58*radial.y)**8
      function add(p,s){
        return solid.point([p[0]+radial.x*r,p[1]+radial.y*r,p[2]+radial.z*r],
          shade(dye,light*s),chip,0,polished?radial:null,.63)
      }
      const n=add(start,.89)
      add(end,1)
      if(!i)first=n
      const next=i===sides-1?first:n+2
      solid.quad(n,next,next+1,n+1)
    }
  }
  // Two short steps at the bound edge and a broad highlight across the
  // crown read as sewn vinyl even when the cap is only five pixels high.
  function pad(x,y,z,w,h,d,dye,edge=dye,slope=0){
    const ring=(inset,level,col,k)=>{
      const l=x-w/2+inset,r=x+w/2-inset,a=z+d/2-inset,b=z-d/2+inset
      const left=y+level+slope*(l-x),right=y+level+slope*(r-x)
      const start=solid.point([l,left,a],shade(col,k))
      solid.point([r,right,a],shade(col,k*.96))
      solid.point([r,right,b],shade(col,k*.92))
      solid.point([l,left,b],shade(col,k*.98))
      return start
    }
    function join(i,j){
      for(let k=0;k<4;k++)solid.quad(i+k,i+(k+1)%4,j+(k+1)%4,j+k)
    }
    // Neighbouring floor blocks meet with a narrow stitched seam.
    // Only the raised crash decks have a broad rolled highlight.
    const floor=y===0
    const roll=Math.min(floor ? .012 : .024,h*.19)
    const bottom=ring(.008,0,edge,.27)
    const side=ring(0,h-roll*1.3,edge,.82)
    const binding=ring(.003,h-roll,dye,floor ? .49 : .58)
    const lip=ring(roll,h,dye,floor ? .74 : 1.23)
    const cap=ring(roll*2,h,dye,floor ? .72 : .85)
    join(bottom,side);join(side,binding);join(binding,lip);join(lip,cap)
    const dx=w/2-roll*2,dz=d/2-roll*2,tilt=dx*slope
    // Keep the grain at mat scale along the 25 m tumbling track.
    // Flush panels share a single skirt with no breaks in the padding.
    const panels=Math.ceil(w/6)
    const capPoint=(i,side)=>{
      const t=2*i/panels-1
      return [x+t*dx,y+h+t*tilt,z+side*dz]
    }
    for(let i=0;i<panels;i++){
      const light=.99+.057*Math.cos(1.93*x+.79*z+2.5*i)
      face(capPoint(i,1),capPoint(i+1,1),capPoint(i+1,-1),capPoint(i,-1),
        shade(dye,light),vinyl,[.99,1.02,.96,.86])
    }
    if(y>.3)solid.quad(bottom+3,bottom+2,bottom+1,bottom)
  }
  // A tapered pool at carpet height, or on top of the foam.
  function shadow(x,y,z,w,d,strength=.45,penumbra=.23){
    const r=Math.min(w,d)*.19
    function rim(m,opacity){
      const a=w/2+m,b=d/2+m,s=r+m*.55
      let start
      for(const [u,v] of [[-a+s,b],[a-s,b],[a,b-s],[a,-b+s],[a-s,-b],[-a+s,-b],[-a,-b+s],[-a,b-s]]){
        const n=contact.point([x+u,y+.003,z+v],[.004,.009,.028,opacity])
        start??=n
      }
      return start
    }
    const inner=rim(0,strength),outer=rim(penumbra,0)
    for(let i=0;i<8;i++){
      const j=(i+1)%8
      contact.quad(outer+i,outer+j,inner+j,inner+i)
    }
    for(let i=1;i<=5;i+=2)contact.quad(inner,inner+i,inner+i+1,inner+i+2)
  }
  const tube=(a,b,r,dye,sides=6)=>rod(a,b,r,dye,sides,true)
  return {face,front,top,box,rod,tube,pad,shadow,gauze}
}
