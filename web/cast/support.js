import {Matrix4,Vector3} from 'three'
import {triangleHeight} from '../visuals/contact.js'

// The measured hull has no fingers or trouser folds. On a seat landing,
// fit the existing display copy of the web to the dressed surface. Work in
// the central strip, where the material coordinates stay fixed under load.
export function seatImprint(bed,subject,bindContact){
  if(!subject?.userData.cast)return
  const mesh=subject.geometry,{position,castIndex,cut}=mesh.attributes
  const {width,height,widthSegments:nx,heightSegments:nz}=bed.geometry.parameters
  const dx=width/nx,dz=height/nz,row=nx+1
  const radius=5*dx
  const local=new Matrix4(),p=new Vector3(),give=new Float32Array(row*(nz+1))
  const samples=[],stamp=new Float32Array(give.length),active=new Uint16Array(give.length)
  const kernel=[]
  for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
    const d=(i*i+j*j)/16
    if(d<1)kernel.push([j*row+i,(1-d)**2])
  }
  // The grip solver and the fabric cutter retain the same bind indices.
  // Restrict the fit to palms, the back of the hips and legs, and heels.
  for(let i=0;i<position.count;i++){
    const id=castIndex.getX(i)
    if(id===7||id===13||id>=17){
      if(i%16===0)samples.push(i)
    }else if(id===0&&position.getY(i)<.085&&position.getX(i)<-.052){
      if(i%4===0)samples.push(i)
    }else if(id===9||id===15){
      if(position.getX(i)<-.020&&i%4===0)samples.push(i)
    }else if((position.getY(i)<.115&&position.getX(i)<.046||cut.getY(i)>0)&&i%12===0){
      samples.push(i)
    }
  }
  const palette=subject.userData.cast
  const contact=bindContact?.(mesh,samples,palette,radius)
  function lower(a){
    let count=0
    stamp.fill(0)
    local.copy(bed.matrixWorld).invert().multiply(subject.matrixWorld)
    // Native play can project the same samples and compact the ones
    // touching the bed. Both paths stamp the identical cells below.
    const hits=contact?.(local,a)
    const n=hits?hits.length/3:samples.length
    for(let t=0;t<n;t++){
      let x,z,i,j,depth
      if(hits){
        x=hits[3*t];z=hits[3*t+1];depth=hits[3*t+2]
        i=Math.floor(x);j=Math.floor(z)
      }else{
        palette.point(mesh,samples[t],p).applyMatrix4(local)
        if(Math.abs(p.x)>width*.5-radius||Math.abs(p.z)>.39)continue
        x=p.x/dx+nx/2;z=p.z/dz+nz/2
        i=Math.floor(x);j=Math.floor(z)
        const u=3*(j*row+i)+1,v=u+3*row
        const level=triangleHeight(a[u],a[u+3],a[v],a[v+3],x-i,z-j)
        depth=Math.min(.055,level-p.y+.001)
        if(depth<=0)continue
      }
      // All four corners follow the deepest sample over their cell.
      // Feather the next ring continuously as the point crosses a row.
      const fx=x-i,fz=z-j
      for(let r=-1;r<=2;r++){
        const t=r===-1?fz:r===2?1-fz:0
        const d=depth*(1-t*t*(3-2*t))
        for(let c=-1,k=(j+r)*row+i-1;c<=2;c++,k++){
          const w=c===-1?fx:c===2?1-fx:0
          const delta=d*(1-w*w*(3-2*w))
          if(delta<=stamp[k])continue
          if(!stamp[k])active[count++]=k
          stamp[k]=delta
        }
      }
    }
    if(!count)return false
    // Spread each loaded knot into its neighbours only once, regardless
    // of how many individual fingers or stitches it supports.
    give.fill(0)
    for(let j=0;j<count;j++){
      const k=active[j],h=stamp[k]
      for(let i=0;i<kernel.length;i++){
        const dest=k+kernel[i][0]
        give[dest]=Math.max(give[dest],h*kernel[i][1])
      }
    }
    for(let k=0;k<give.length;k++)if(give[k])a[3*k+1]-=give[k]
    return true
  }
  return {lower}
}
