import {Color,MathUtils,MeshLambertMaterial} from 'three'
import {homeKit} from '../pose/leotard.js'
import {displayRig} from '../web/visuals/rig.js'
import {lighting as lightScene} from '../web/visuals/lighting.js'

const {smoothstep}=MathUtils

// Paint a simplified home kit onto the skinned mesh in its bind pose.
// The same colors then follow the original rig without its fabric shader.
function paintKit({bindPoint:bind,color}){
  const skin=new Color().setRGB(.631,.304,.15)
  const jersey=new Color(homeKit.body),accent=new Color(homeKit.accent)
  const tint=new Color()
  for(let i=0;i<bind.count;i++){
    const x=bind.getX(i),h=bind.getY(i),z=Math.abs(bind.getZ(i)),limb=bind.getW(i)
    const front=smoothstep(x,-.026,.023)
    const neckline=.542-.05*front+(.041+.027*front)*(z/.088)**2.28
    const armhole=.149-.028*smoothstep(h,.358,.482)+.009*smoothstep(h,.48,.57)-z
    const cut=Math.min(neckline-h,armhole,.352-h+Math.abs(x)*2.4+.4*smoothstep(h,.37,.49),(.36-limb)*.18)
    const stripe=.105+.027*smoothstep(h,.19,.4)-z
    tint.copy(jersey).lerp(accent,Math.max(1-smoothstep(stripe,-.003,.004),1-smoothstep(cut,.004,.01)))
    tint.lerp(skin,1-smoothstep(cut,-.003,.003)).multiplyScalar(color.getX(i))
    color.setXYZ(i,tint.r,tint.g,tint.b)
  }
}

export function performanceAthlete(){
  const rig=displayRig()
  const material=new MeshLambertMaterial({vertexColors:true})
  const socks=material.clone()
  socks.name='Rib knit socks'
  rig.root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const {attributes}=mesh.geometry
    if(attributes.bindPoint)paintKit(attributes)
    mesh.material=mesh.material.name===socks.name?socks:material
  })
  return rig
}

export const lighting=(scene,renderer)=>lightScene(scene,renderer,false,false)
