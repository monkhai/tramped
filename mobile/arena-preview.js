// Offline art only. The camera and airborne pose stay registered across
// every venue so a swipe can reveal the next room under a stationary athlete.
import * as T from 'three'
import {performanceAthlete,lighting} from '../web/visuals/athlete.js'
import {contactLight} from '../web/visuals/contact-light.js'
import {measure} from '../web/anatomy.js'
import {poses} from '../web/flight.js'
import {createGym,bayWidth} from '../web/gym.js'
import {gym,arenaById} from '../web/arenas/catalog.js'
import {championship,disposeRoom} from '../web/arenas/field.js'
import {fitLeotard} from '../web/arenas/fabric.js'
import {createTrampoline} from '../studies/trampoline/model.js'
import {setPadColor} from '../studies/trampoline/pads.js'
import {apparatus} from '../web/dmt/apparatus.js'
import {materials,shadowMap} from '../web/dmt/materials.js'
import {Pass} from '../web/dmt/pass.js'
import {apparatus as vaultApparatus} from '../web/vault/apparatus.js'
import {Vault} from '../web/vault/pass.js'

const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
const scene=new T.Scene()
const background=new T.Color(0xf3e8d9)
const light=lighting(scene,renderer,true)
const model=async name=>{
  const rig=await performanceAthlete(name)
  return {rig,dress:fitLeotard(rig)}
}
const original=model('male'),fitted=model('female')
const person=new T.Group()
scene.add(person)
const pass=new Pass()
const vault=new Vault()

function pose(rig,mini){
  person.clear()
  rig.root.position.set(0,0,0)
  rig.applyPose(mini?poses.tuck:poses.pike)
  rig.root.position.copy(measure(rig,'center').center).negate()
  person.add(rig.root)
  person.rotation.z=mini?1.15:.46
  person.position.set(mini?1.4:0,mini?3.46:2.42,0)
  person.updateMatrixWorld(true)
  light(person.position)
}

async function preview(id,sport){
  const mini=sport==='dmt',table=sport==='vault',lane=mini||table
  const entry=arenaById(id)
  const room=entry===gym?createGym({lane}):championship(entry,sport)
  if(lane&&entry===gym){
    room.position.y=1.15
    const extension=room.clone()
    extension.position.set(-bayWidth,0,0)
    room.add(extension)
  }
  scene.add(room)

  const {rig,dress}=await original
  pose(rig,lane)

  const equipment=new T.Group()
  if(table){
    vaultApparatus(equipment,vault.tableHeight,entry===gym?null:entry,shadowMap())(vault)
  }else if(mini){
    apparatus(equipment,materials(entry),pass.window,entry===gym?null:entry)({phase:'air'})
  }else{
    const trampoline=createTrampoline()
    setPadColor(trampoline.pads,entry.pad)
    trampoline.setDeflection(0)
    contactLight(trampoline,rig)()
    equipment.add(trampoline.root)
  }
  scene.add(equipment)

  function picture(width,height,span,quality){
    const target=new T.Vector3(table?2.15:mini?1.55:0,table?2.18:mini?2.76:1.9,0)
    const camera=new T.PerspectiveCamera(2*Math.atan(span/24)*180/Math.PI,width/height,.1,110)
    camera.position.set(2.75,2.65,11.68).add(target)
    camera.lookAt(target)
    renderer.setSize(width,height,false)
    renderer.render(scene,camera)
    return renderer.domElement.toDataURL('image/webp',quality).split(',')[1]
  }
  // The pose and camera centre are shared by every venue. One transparent
  // 3.6 m square covers 30% of the portrait or 50% of the landscape height.
  // See home.css and PreviewAthlete for the aspect-fill calculation.
  scene.background=background
  person.visible=false
  const portrait=picture(828,1792,12,.78)
  const landscape=picture(1664,832,7.2,.78)
  disposeRoom(equipment)
  disposeRoom(room)
  scene.background=null
  person.visible=true
  // Use the existing DMT tuck in second flight. Both layers are
  // registered to the same point relative to the camera target.
  if(table)return {portrait,landscape}
  dress(entry)
  const athlete=picture(512,512,3.6,.91)
  const woman=await fitted
  pose(woman.rig,mini)
  woman.dress(entry)
  const female=picture(512,512,3.6,.91)
  return {portrait,landscape,athlete,female}
}

window.renderStudy={preview}
