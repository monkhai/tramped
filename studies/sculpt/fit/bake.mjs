import {Matrix3} from 'three'
import {displayRig} from '../../../web/visuals/rig.js'
import {stillPose} from '../../../web/visuals/stills.js'
import {shape} from '../../../scripts/athlete/project.mjs'
import {bones,anchors,precision} from '../field.js'
import {level} from '../motion.js'
import {extents} from '../framing.js'
import {comparison} from './outline.mjs'
import {sculpt} from './anatomy.mjs'

function rotate(xyz,radians){
  if(!radians)return
  const a=Math.cos(radians),b=Math.sin(radians)
  for(let i=0;i<xyz.length;i+=3){
    const x=xyz[i],y=xyz[i+1]
    xyz[i]=a*x-b*y
    xyz[i+1]=b*x+a*y
  }
}

// All outline fitting happens at build time. Store the correction in
// the unlevelled rig frame, in units of 1/32 mm. Score the quantized
// result, including reapplying the same orientation as the viewer.
export function bake(){
  const capture={legs:[]}
  const rig=displayRig('male',{capture})
  const report={},bounds={},fields=[],frames=[]
  for(const name of anchors){
    rig.applyPose(stillPose(name))
    const model=shape(rig.root),input=model.xyz.slice()
    const rotation=level(name)
    rotate(model.xyz,rotation)
    const {score,fit}=comparison(name,model)
    const before=score()
    model.xyz.set(input)
    sculpt(model,name,capture.hands)
    rotate(model.xyz,rotation)
    fit('axial')
    const axial=score()
    fit('all')
    rotate(model.xyz,-rotation)
    const field=Int16Array.from(model.xyz,(x,i)=>{
      const d=x-input[i]
      if(!Number.isFinite(d)||Math.abs(d)>.080)throw Error('Invalid displacement in '+name)
      return Math.round(d*precision)
    })
    for(let i=0;i<field.length;i++)model.xyz[i]=input[i]+field[i]/precision
    rotate(model.xyz,rotation)
    fields.push(field)
    frames.push(bones(rig).map(m=>new Matrix3().setFromMatrix4(m.matrixWorld).toArray()))
    bounds[name]=extents(model.xyz)
    report[name]={before,axial,after:score()}
  }
  return {fields,frames,bounds,report}
}
