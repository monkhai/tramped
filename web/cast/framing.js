import {Box3,Vector3} from 'three'

// Poster and still cameras need the projected silhouette. Three's generic
// bounds include hidden measurement proxies and see only the rest mesh
// when joints are evaluated in the vertex shader. Use this at setup, never
// as part of the game draw.
export function visibleBounds(root,bounds=new Box3(),rim){
  const p=new Vector3()
  bounds.makeEmpty()
  root.updateWorldMatrix(true,true)
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh)return
    const {geometry,userData,matrixWorld}=mesh
    const positions=geometry.attributes.position
    for(let i=0;i<positions.count;i++){
      if(userData.cast)userData.cast.point(geometry,i,p)
      else p.fromBufferAttribute(positions,i)
      p.applyMatrix4(matrixWorld)
      bounds.expandByPoint(p)
      if(rim)rim.push(p.x,p.z)
    }
  })
  return bounds
}
