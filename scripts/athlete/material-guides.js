// Orthographic guides for the painted material studies. Isolate the
// right leg so the hands and the other knee cannot hide any skin.
import * as T from 'three'
import {displayRig} from '../../web/visuals/rig.js'

function neutral(mesh){
  const g=mesh.geometry.clone(),{uv,color,bindPoint:b}=g.attributes
  const navy=new T.Color(0x24477e),skin=new T.Color(0xcc8b63),white=new T.Color(0xf9f4fc)
  for(let i=0;i<color.count;i++){
    const h=b?b.getY(i):0
    const neck=b&&h>.541+.034*(b.getZ(i)/.074)**2
    const d=b?0:uv.getY(i)
    const c=b?(neck||h<.003?skin:navy):(d<.094?navy:d<.808?skin:white)
    color.setXYZ(i,c.r,c.g,c.b)
  }
  mesh.geometry=g
  mesh.material=new T.MeshStandardMaterial({roughness:.58,vertexColors:true})
}

window.renderStudy={
  draw(upper){
    const rig=displayRig('female')
    rig.applyPose(upper?{spread:9}:{})
    const scene=new T.Scene()
    scene.background=new T.Color(0xfcf3ea)
    const meshes=rig.root.getObjectsByProperty('isMesh',true)
    const leg=meshes.find(m=>m.material.userData.leotard)
    for(const m of meshes){
      m.visible=upper||m===leg
      if(m.name==='Featureless study head'||m.name==='Competition bun'){
        m.material=new T.MeshStandardMaterial({vertexColors:true})
      }
      if(m.visible&&(m.geometry.attributes.bindPoint||m.material.userData.leotard))neutral(m)
    }
    scene.add(rig.root,new T.HemisphereLight(0xfff6ed,0xf4e9df,1.99))
    const light=new T.DirectionalLight(0xfff5ee,2.4)
    scene.add(light)
    const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    const angles=upper?[90,0,-90]:[90,45,0,-90,180]
    const [w,h]=upper?[512,1024]:[360,1200]
    renderer.setSize(angles.length*w,h,false)
    const aim=upper?new T.Vector3(0,.34,0):new T.Vector3(.004,-.452,.068)
    const top=upper?.65:.42,right=top*w/h
    const camera=new T.OrthographicCamera(-right,right,top,-top,.1,10)
    renderer.setScissorTest(true)
    for(const [i,bearing] of angles.entries()){
      const a=bearing*Math.PI/180
      camera.position.set(4*Math.sin(a),0,4*Math.cos(a)).add(aim)
      camera.lookAt(aim)
      light.position.set(2*Math.sin(a-.91),1.14,2*Math.cos(a-.91))
      renderer.setViewport(i*w,0,w,h)
      renderer.setScissor(i*w,0,w,h)
      renderer.render(scene,camera)
    }
    const image=renderer.domElement.toDataURL().split(',')[1]
    renderer.dispose()
    return image
  }
}
