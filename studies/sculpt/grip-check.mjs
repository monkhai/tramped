import {Triangle,Vector3} from 'three'

// A narrow-phase measurement in world metres. Index the calf by
// triangle centre, then measure the surface itself, not the distance
// between two vertices on unrelated grids. Only near contacts count.
const key=(x,y,z)=>x+512*(y+512*z)
const cell=v=>key(Math.round(v.x*60),Math.round(v.y*60),Math.round(v.z*60))
const offsets=[]
for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)offsets.push(key(x,y,z))

function calf(mesh){
  const {attributes:{position,cutPoint},index}=mesh.geometry
  const points=Array.from({length:position.count},(_,i)=>cutPoint.getX(i)<.32?null:
    new Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld))
  const cells=new Map(),point=new Vector3(),normal=new Vector3()
  for(let i=0;i<index.count;i+=3){
    const a=points[index.getX(i)],b=points[index.getX(i+1)],c=points[index.getX(i+2)]
    if(!a||!b||!c)continue
    const tri=new Triangle(a,b,c)
    const id=cell(tri.getMidpoint(point))
    if(!cells.has(id))cells.set(id,[])
    cells.get(id).push(tri)
  }
  return v=>{
    const id=cell(v)
    let sq=Infinity,side=1
    for(const offset of offsets){
      const tris=cells.get(id+offset)
      if(!tris)continue
      for(const tri of tris){
        tri.closestPointToPoint(v,point)
        const d=point.distanceToSquared(v)
        if(d>=sq)continue
        sq=d
        tri.getNormal(normal)
        side=v.dot(normal)>=point.dot(normal)?1:-1
      }
    }
    return sq<.016**2?1000*Math.sqrt(sq)*side:Infinity
  }
}

export function handCheck(rig){
  const meshes=rig.root.getObjectsByProperty('isMesh',true)
  const upper=meshes.find(m=>m.geometry.attributes.bindPoint)
  const panels=meshes.filter(m=>m.geometry.attributes.cutPoint)
  const {position,bindPoint:b}=upper.geometry.attributes
  const point=new Vector3()
  const center=indices=>{
    const v=new Vector3()
    for(const i of indices)v.add(point.fromBufferAttribute(position,i))
    return v.divideScalar(indices.length).applyMatrix4(upper.matrixWorld)
  }
  return rig.sides.map(({s,elbow},index)=>{
    const pad=[],wrist=[],shaft=[]
    for(let i=0;i<b.count;i++){
      if(b.getW(i)<.9||s*b.getZ(i)<.08)continue
      const h=b.getY(i)
      if(h<-.035)pad.push(i)
      if(Math.abs(h+.017)<.010)wrist.push(i)
      if(Math.abs(h-.111)<.014)shaft.push(i)
    }
    function arm(){
      const joint=new Vector3().setFromMatrixPosition(elbow.matrixWorld)
      const hand=center(wrist)
      return {
        wrist:hand,
        radius:hand.distanceTo(joint),
        deviation:hand.clone().lerp(joint,.5).distanceTo(center(shaft))
      }
    }
    function gap(){
      const mm=calf(panels[index])
      let min=Infinity,palm=0,fingers=0,thumb=Infinity
      for(const i of pad){
        const distance=mm(point.fromBufferAttribute(position,i).applyMatrix4(upper.matrixWorld))
        min=Math.min(min,distance)
        if(distance<1.8){
          if(b.getY(i)<-.166)fingers++
          else palm++
        }
        if(b.getX(i)>.035&&s*b.getZ(i)<.165&&b.getY(i)<-.143)thumb=Math.min(thumb,distance)
      }
      return {min,palm,fingers,thumb}
    }
    return {arm,gap}
  })
}
